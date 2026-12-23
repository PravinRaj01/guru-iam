"""Bodies for /push. A subscription arrives as the browser's
`PushSubscription.toJSON()`: `{endpoint, keys: {p256dh, auth}}`; a phone sends
its Expo push token."""

import binascii
from typing import Literal

from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import BaseModel, Field, field_validator

from app.services.expo_push import valid_token
from app.services.push import allowed_endpoint, b64url_decode


class PushKeys(BaseModel):
    p256dh: str = Field(max_length=128)
    auth: str = Field(max_length=64)

    @field_validator("p256dh")
    @classmethod
    def _a_p256_point(cls, value: str) -> str:
        try:
            ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), b64url_decode(value))
        except (ValueError, binascii.Error):
            raise ValueError("p256dh must be the browser's P-256 public key") from None
        return value

    @field_validator("auth")
    @classmethod
    def _sixteen_bytes(cls, value: str) -> str:
        try:
            raw = b64url_decode(value)
        except (ValueError, binascii.Error):
            raw = b""
        if len(raw) != 16:
            raise ValueError("auth must be the browser's 16-byte secret")
        return value


class SubscriptionIn(BaseModel):
    endpoint: str = Field(max_length=2048)
    keys: PushKeys

    @field_validator("endpoint")
    @classmethod
    def _a_push_service(cls, value: str) -> str:
        if not allowed_endpoint(value):
            raise ValueError("endpoint must be a browser push service's https address")
        return value


class DeviceIn(BaseModel):
    token: str = Field(max_length=200)
    platform: Literal["android", "ios"]

    @field_validator("token")
    @classmethod
    def _an_expo_token(cls, value: str) -> str:
        if not valid_token(value):
            raise ValueError("token must be an Expo push token")
        return value


class VapidKey(BaseModel):
    vapidPublicKey: str  # noqa: N815 (the name get-vapid-key returned)


class TestPush(BaseModel):
    # "In 30 s" lets someone switch away from the app and see it arrive.
    # Longer waits don't fit in Vercel's 60 s request limit.
    delay_seconds: Literal[0, 30] = 0


class PushSent(BaseModel):
    success: bool
    message: str
