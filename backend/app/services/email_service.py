"""Email service stub – logs reset/invite links when SMTP is not configured (FR-UM-06, FR-UM-10).

Production: set SMTP_HOST in .env to send real email via SMTP.
Stub mode: logs the link at INFO level so the Super Admin can pass it on.
NOTE: tokens and links are NEVER written to log output (NFR-SEC-11 redaction is applied by
the JSON formatter, but we also never pass them to the logger to be safe).
"""

import smtplib
from email.mime.text import MIMEText

from app.core.config import Settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class EmailService:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def _send(self, *, to: str, subject: str, body: str) -> None:
        """Send email via SMTP or fall back to stub logging."""
        if not self._settings.is_email_configured:
            logger.info(
                "Email stub: would send email (SMTP not configured)",
                extra={"extra_data": {"to": to, "subject": subject}},
            )
            return
        msg = MIMEText(body, "html")
        msg["Subject"] = subject
        msg["From"] = self._settings.smtp_from_email
        msg["To"] = to
        try:
            if self._settings.smtp_use_tls:
                with smtplib.SMTP(self._settings.smtp_host, self._settings.smtp_port) as smtp:
                    smtp.ehlo()
                    smtp.starttls()
                    if self._settings.smtp_user:
                        smtp.login(self._settings.smtp_user, self._settings.smtp_password or "")
                    smtp.sendmail(self._settings.smtp_from_email, [to], msg.as_string())
            else:
                with smtplib.SMTP(self._settings.smtp_host, self._settings.smtp_port) as smtp:
                    if self._settings.smtp_user:
                        smtp.login(self._settings.smtp_user, self._settings.smtp_password or "")
                    smtp.sendmail(self._settings.smtp_from_email, [to], msg.as_string())
        except Exception:
            logger.exception(
                "SMTP send failed", extra={"extra_data": {"to": to, "subject": subject}}
            )

    def send_password_reset(self, *, to: str, link: str) -> None:
        """FR-UM-06: send password reset link to user (token is in the link, not logged)."""
        body = (
            f"<p>You requested a password reset for your OMIS account.</p>"
            f"<p><a href='{link}'>Click here to reset your password</a></p>"
            f"<p>This link expires in {self._settings.password_reset_minutes} minutes.</p>"
            f"<p>If you did not request this, ignore this email.</p>"
        )
        self._send(to=to, subject="OMIS – Reset your password", body=body)

    def send_invitation(self, *, to: str, name: str, org_name: str, link: str) -> None:
        """FR-UM-10: send account setup link to a new user."""
        body = (
            f"<p>Hi {name},</p>"
            f"<p>You have been invited to join <b>{org_name}</b> on OMIS.</p>"
            f"<p><a href='{link}'>Click here to set up your password and activate your account</a></p>"
            f"<p>This link expires in {self._settings.invitation_token_days} days.</p>"
        )
        self._send(to=to, subject=f"You're invited to {org_name} on OMIS", body=body)

    def send_notification(self, *, to: str, message: str) -> None:
        """FR-NT-03: a task assigned or a meeting invitation. Generic text only, never
        meeting content (FR-NT-04); the user opens OMIS to see the details."""
        body = f"<p>{message}</p><p>Sign in to OMIS to see it.</p>"
        self._send(to=to, subject=f"OMIS – {message.rstrip('.')}", body=body)
