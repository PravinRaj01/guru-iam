"""Settings → AI model (AI_PLAN.md §6a): point all of a user's AI at their own
OpenAI-compatible endpoint, or back at the shared models. Ported from
Synapsed's `workspace_models.py`, per user instead of per workspace.

The key is stored encrypted and never sent back: the browser sees its last four
characters. Testing and saving both run the connection test, at most
TEST_LIMIT times an hour per user, because each test makes up to five calls to
an address the user chose. Each test writes one log row with `own:<model>`,
never the address or the key.
"""

import time
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert

from app.api.deps import CurrentUser, DbSession
from app.models.ai import UserAIModel
from app.schemas.ai import OwnModelIn, OwnModelSettings, OwnModelTest
from app.services.ai import observability, own_model, own_model_setup
from app.services.ai.own_model import OwnModelError
from app.services.ai.own_model_setup import Check
from app.services.llm_gateway import OwnModel

router = APIRouter(prefix="/ai/model", tags=["ai"])

TEST_FUNCTION = "own-model-test"
TEST_LIMIT = 10
TEST_LIMITS = (observability.Limit(TEST_LIMIT, timedelta(hours=1)),)
TEST_LIMITED = f"That's {TEST_LIMIT} tests this hour. Try again later."


def _settings(row: UserAIModel | None) -> dict[str, Any]:
    if row is None:
        return {"mode": "shared", "available": own_model.available()}
    return {
        "mode": "own",
        "available": own_model.available(),
        "base_url": row.base_url,
        "key_hint": row.key_hint or None,
        "chat_model": row.chat_model,
        "transcribe_model": row.transcribe_model,
        "checked_at": row.checked_at,
        "test_report": row.test_report,
    }


def _candidate(body: OwnModelIn, stored: UserAIModel | None) -> OwnModel:
    """The settings to test, with the stored key when none was typed. A key is
    only reused for the address it was saved for: sending it to a new address
    would hand it to whoever runs that address."""
    url = own_model.normalize_url(body.base_url)
    key = (body.api_key or "").strip()
    if not key:
        if stored is None or stored.base_url != url:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Enter the API key for this address.",
            )
        key = own_model.decrypt(stored.api_key_encrypted)
    return OwnModel(
        base_url=url,
        api_key=key,
        chat_model=body.chat_model.strip(),
        transcribe_model=(body.transcribe_model or "").strip() or None,
    )


async def _test(
    db: DbSession, user: CurrentUser, body: OwnModelIn
) -> tuple[OwnModel, list[Check], bool]:
    """Runs the connection test and logs it (the caller commits)."""
    if not own_model.available():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=own_model.NOT_AVAILABLE)
    await observability.enforce_limits(db, user.id, (TEST_FUNCTION,), TEST_LIMITS, TEST_LIMITED)
    stored = await db.get(UserAIModel, user.id)
    try:
        candidate = _candidate(body, stored)
    except OwnModelError as exc:
        raise HTTPException(exc.status, detail=exc.message) from None
    started = time.monotonic()
    model, checks = await own_model_setup.run_checks(candidate)
    ok = own_model_setup.passed(checks)
    failed = [c.key for c in checks if not c.ok]
    log = observability.record(
        db,
        user_id=user.id,
        function_name=TEST_FUNCTION,
        started=started,
        response_summary="passed" if ok else "failed: " + ", ".join(failed),
    )
    log.model_used = candidate.label
    return model, checks, ok


@router.get("", response_model=OwnModelSettings, response_model_exclude_none=True)
async def get_model(current_user: CurrentUser, db: DbSession) -> dict[str, Any]:
    """Which models the user's AI runs on."""
    return _settings(await db.get(UserAIModel, current_user.id))


@router.post("/test", response_model=OwnModelTest)
async def test_model(
    payload: OwnModelIn, current_user: CurrentUser, db: DbSession
) -> dict[str, Any]:
    """Tries the endpoint with a few small calls. Saves nothing but the log row."""
    _, checks, ok = await _test(db, current_user, payload)
    await db.commit()
    return {"passed": ok, "checks": [c.as_dict() for c in checks]}


@router.put("", response_model=OwnModelSettings, response_model_exclude_none=True)
async def use_own(payload: OwnModelIn, current_user: CurrentUser, db: DbSession) -> dict[str, Any]:
    """Tests the endpoint again (the browser's word isn't enough), then sends
    all of the user's AI there."""
    model, checks, ok = await _test(db, current_user, payload)
    if not ok:
        await db.commit()  # keep the log row
        failed = "; ".join(f"{c.label}: {c.detail}" for c in checks if not c.ok)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Your model didn't pass the test. {failed}",
        )
    values = {
        "base_url": model.base_url,
        "api_key_encrypted": own_model.encrypt(model.api_key),
        "key_hint": own_model.key_hint(model.api_key),
        "chat_model": model.chat_model,
        "transcribe_model": model.transcribe_model,
        "json_mode": model.json_mode,
        "test_report": [c.as_dict() for c in checks],
        "checked_at": datetime.now(UTC),
    }
    # One statement, so two saves at once can't collide on the primary key.
    await db.execute(
        insert(UserAIModel)
        .values(user_id=current_user.id, **values)
        .on_conflict_do_update(
            index_elements=[UserAIModel.user_id],
            set_={**values, "updated_at": datetime.now(UTC)},
        )
    )
    await db.commit()
    row = await db.get(UserAIModel, current_user.id, populate_existing=True)
    return _settings(row)


@router.delete("", response_model=OwnModelSettings, response_model_exclude_none=True)
async def use_shared(current_user: CurrentUser, db: DbSession) -> dict[str, Any]:
    """Back to the shared models. The stored key is deleted with the rest."""
    await db.execute(delete(UserAIModel).where(UserAIModel.user_id == current_user.id))
    await db.commit()
    return _settings(None)
