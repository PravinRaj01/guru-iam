"""Confirmation and password-reset links (#145): issuing them, checking
them, and the email that carries them, in the member's language."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.users import EmailToken, User
from app.services import mailer

CONFIRM = "confirm"
RESET = "reset"
LIFETIME = {CONFIRM: timedelta(hours=48), RESET: timedelta(hours=1)}
PAGE = {CONFIRM: "/confirm-email", RESET: "/reset-password"}
# Links of one kind a member can ask for in RESEND_WINDOW.
RESEND_LIMIT = 3
RESEND_WINDOW = timedelta(minutes=15)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def recent_count(db: AsyncSession, user: User, purpose: str, now: datetime) -> int:
    return (
        await db.scalar(
            select(func.count())
            .select_from(EmailToken)
            .where(
                EmailToken.user_id == user.id,
                EmailToken.purpose == purpose,
                EmailToken.created_at > now - RESEND_WINDOW,
            )
        )
        or 0
    )


def issue(db: AsyncSession, user: User, purpose: str, now: datetime | None = None) -> str:
    """Adds a token row and returns the link to send. The caller commits
    before sending, so the link works the moment it arrives."""
    now = now or datetime.now(UTC)
    token = secrets.token_urlsafe(32)
    db.add(
        EmailToken(
            user_id=user.id,
            purpose=purpose,
            token_hash=_hash(token),
            email=user.email,
            expires_at=now + LIFETIME[purpose],
        )
    )
    return f"{settings.app_url.rstrip('/')}{PAGE[purpose]}?token={token}"


async def use(db: AsyncSession, token: str, purpose: str) -> User | None:
    """The account a link belongs to, marking the link used; None if it's
    unknown, used, expired, of the other kind, or the account's email
    changed since it was sent. The caller commits."""
    now = datetime.now(UTC)
    row = await db.scalar(
        select(EmailToken).where(EmailToken.token_hash == _hash(token)).with_for_update()
    )
    if row is None or row.purpose != purpose or row.used_at is not None or row.expires_at <= now:
        return None
    user = await db.get(User, row.user_id)
    if user is None or not user.is_active or user.email.lower() != row.email.lower():
        return None
    row.used_at = now
    # One reset ends every other reset link still waiting.
    if purpose == RESET:
        await db.execute(
            update(EmailToken)
            .where(
                EmailToken.user_id == user.id,
                EmailToken.purpose == RESET,
                EmailToken.used_at.is_(None),
            )
            .values(used_at=now)
        )
    return user


_TEXT = {
    "en": {
        CONFIRM: (
            "Confirm your email for Guru",
            "Confirm this is your email address so you can post in the Guru community:\n\n"
            "{link}\n\nThe link works once and expires in 48 hours. If you didn't create a "
            "Guru account, you can ignore this email.",
        ),
        RESET: (
            "Reset your Guru password",
            "Someone asked to reset the password for this email address on Guru. To choose a "
            "new one, open:\n\n{link}\n\nThe link works once and expires in 1 hour. If it "
            "wasn't you, ignore this email; your password stays the same.",
        ),
    },
    "ms": {
        CONFIRM: (
            "Sahkan e-mel anda untuk Guru",
            "Sahkan bahawa ini alamat e-mel anda supaya anda boleh menyiarkan dalam komuniti "
            "Guru:\n\n{link}\n\nPautan ini hanya boleh digunakan sekali dan tamat tempoh dalam "
            "48 jam. Jika anda tidak membuat akaun Guru, abaikan e-mel ini.",
        ),
        RESET: (
            "Tetapkan semula kata laluan Guru anda",
            "Seseorang meminta untuk menetapkan semula kata laluan bagi alamat e-mel ini di "
            "Guru. Untuk memilih kata laluan baharu, buka:\n\n{link}\n\nPautan ini hanya boleh "
            "digunakan sekali dan tamat tempoh dalam 1 jam. Jika bukan anda, abaikan e-mel ini; "
            "kata laluan anda kekal sama.",
        ),
    },
    "ta": {
        CONFIRM: (
            "Guru-க்கான உங்கள் மின்னஞ்சலை உறுதிப்படுத்துங்கள்",
            "Guru சமூகத்தில் பதிவிட, இது உங்கள் மின்னஞ்சல் முகவரி என்பதை "
            "உறுதிப்படுத்துங்கள்:\n\n{link}\n\nஇந்த இணைப்பு ஒருமுறை மட்டுமே வேலை செய்யும், "
            "48 மணி நேரத்தில் காலாவதியாகும். நீங்கள் Guru கணக்கை உருவாக்கவில்லை என்றால், இந்த "
            "மின்னஞ்சலைப் புறக்கணியுங்கள்.",
        ),
        RESET: (
            "உங்கள் Guru கடவுச்சொல்லை மீட்டமைக்கவும்",
            "இந்த மின்னஞ்சல் முகவரிக்கான Guru கடவுச்சொல்லை மீட்டமைக்க யாரோ கேட்டுள்ளனர். "
            "புதிய கடவுச்சொல்லைத் தேர்ந்தெடுக்க, திறக்கவும்:\n\n{link}\n\nஇந்த இணைப்பு "
            "ஒருமுறை மட்டுமே வேலை செய்யும், 1 மணி நேரத்தில் காலாவதியாகும். அது நீங்கள் "
            "இல்லையென்றால், இந்த மின்னஞ்சலைப் புறக்கணியுங்கள்; உங்கள் கடவுச்சொல் மாறாது.",
        ),
    },
}


async def send(to: str, purpose: str, link: str, language: str | None) -> bool:
    subject, body = _TEXT.get(language or "en", _TEXT["en"])[purpose]
    return await mailer.send(to, subject, body.format(link=link))


# Notices with no link to follow (#260): they say what changed and where to go
# if it wasn't the member.
PASSWORD_CHANGED = "password_changed"
PASSWORD_ADDED = "password_added"

_NOTICE = {
    "en": {
        PASSWORD_CHANGED: (
            "Your Guru password was changed",
            "The password for your Guru account was just changed, and every other device "
            "was signed out.\n\nIf this wasn't you, reset your password straight away: open "
            "{url}, choose Sign in, then Forgot password?",
        ),
        PASSWORD_ADDED: (
            "A password was added to your Guru account",
            "A password was just added to your Guru account, so you can now sign in with your "
            "email as well as with Google. Every other device was signed out.\n\nIf this "
            "wasn't you, reset your password straight away: open {url}, choose Sign in, then "
            "Forgot password?",
        ),
    },
    "ms": {
        PASSWORD_CHANGED: (
            "Kata laluan Guru anda telah ditukar",
            "Kata laluan akaun Guru anda baru sahaja ditukar, dan semua peranti lain telah "
            "dilog keluar.\n\nJika bukan anda, tetapkan semula kata laluan anda dengan segera: "
            "buka {url}, pilih Log masuk, kemudian Lupa kata laluan?",
        ),
        PASSWORD_ADDED: (
            "Kata laluan telah ditambah pada akaun Guru anda",
            "Kata laluan baru sahaja ditambah pada akaun Guru anda, jadi anda kini boleh log "
            "masuk dengan e-mel anda dan juga dengan Google. Semua peranti lain telah dilog "
            "keluar.\n\nJika bukan anda, tetapkan semula kata laluan anda dengan segera: buka "
            "{url}, pilih Log masuk, kemudian Lupa kata laluan?",
        ),
    },
    "ta": {
        PASSWORD_CHANGED: (
            "உங்கள் Guru கடவுச்சொல் மாற்றப்பட்டது",
            "உங்கள் Guru கணக்கின் கடவுச்சொல் இப்போது மாற்றப்பட்டது, மற்ற எல்லா "
            "சாதனங்களிலிருந்தும் வெளியேற்றப்பட்டது.\n\nஇது நீங்கள் இல்லையென்றால், உடனே "
            "உங்கள் கடவுச்சொல்லை மீட்டமையுங்கள்: {url} ஐத் திறந்து, உள்நுழை என்பதைத் "
            "தேர்ந்தெடுத்து, பிறகு கடவுச்சொல் மறந்துவிட்டதா? என்பதைத் தட்டுங்கள்.",
        ),
        PASSWORD_ADDED: (
            "உங்கள் Guru கணக்கில் கடவுச்சொல் சேர்க்கப்பட்டது",
            "உங்கள் Guru கணக்கில் இப்போது கடவுச்சொல் சேர்க்கப்பட்டது, எனவே Google உடன் "
            "மட்டுமல்லாமல் உங்கள் மின்னஞ்சலாலும் உள்நுழையலாம். மற்ற எல்லா சாதனங்களிலிருந்தும் "
            "வெளியேற்றப்பட்டது.\n\nஇது நீங்கள் இல்லையென்றால், உடனே உங்கள் கடவுச்சொல்லை "
            "மீட்டமையுங்கள்: {url} ஐத் திறந்து, உள்நுழை என்பதைத் தேர்ந்தெடுத்து, பிறகு "
            "கடவுச்சொல் மறந்துவிட்டதா? என்பதைத் தட்டுங்கள்.",
        ),
    },
}


async def notify(to: str, notice: str, language: str | None) -> bool:
    """Sends a notice in the member's language, pointing at the sign-in page."""
    subject, body = _NOTICE.get(language or "en", _NOTICE["en"])[notice]
    url = f"{settings.app_url.rstrip('/')}/auth"
    return await mailer.send(to, subject, body.format(url=url))
