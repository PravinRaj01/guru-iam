"""Sends email over SMTP (#145).

Python's own smtplib, run in a worker thread so the event loop isn't held
up. Volumes are a handful of links a day, so a connection per message is
fine. Tests replace `_deliver` and never open a connection.
"""

import asyncio
import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.core.config import settings

logger = logging.getLogger(__name__)
TIMEOUT_SECONDS = 15


def configured() -> bool:
    return settings.email_configured


def _deliver(message: EmailMessage) -> None:
    context = ssl.create_default_context()
    if settings.smtp_security == "ssl":
        server: smtplib.SMTP = smtplib.SMTP_SSL(
            settings.smtp_host, settings.smtp_port, timeout=TIMEOUT_SECONDS, context=context
        )
    else:
        server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=TIMEOUT_SECONDS)
    with server:
        if settings.smtp_security == "starttls":
            server.starttls(context=context)
        if settings.smtp_username:
            server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(message)


async def send(to: str, subject: str, text: str) -> bool:
    """True when the SMTP server took the message. Never raises: a link that
    didn't go out can be sent again, and the request that asked for it
    shouldn't fail over it. The log names neither the address nor the link."""
    if not configured():
        return False
    message = EmailMessage()
    message["From"] = settings.smtp_from
    message["To"] = to
    message["Subject"] = subject
    message.set_content(text)
    try:
        await asyncio.to_thread(_deliver, message)
    except (OSError, smtplib.SMTPException) as exc:
        logger.warning("email not sent: %s", type(exc).__name__)
        return False
    return True
