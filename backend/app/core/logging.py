"""Structured JSON logging with secret/token/transcript redaction (NFR-SEC-11)."""

import json
import logging
import re
from datetime import UTC, datetime
from typing import Any

SENSITIVE_KEYS = frozenset(
    {
        "password",
        "new_password",
        "current_password",
        "confirm_password",
        "password_hash",
        "token",
        "raw_token",
        "access_token",
        "refresh_token",
        "accesstoken",
        "refreshtoken",
        "authorization",
        "secret",
        "jwt_secret",
        "smtp_password",
        "link",
        "reset_link",
        "setup_link",
        "password_link",
        "transcript",
        "transcript_text",
    }
)

_BEARER_RE = re.compile(r"(Bearer\s+)[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)
_TOKEN_PARAM_RE = re.compile(r"([?&](?:token|code|secret)=)[^&\s]+", re.IGNORECASE)


def redact_text(value: str) -> str:
    """Redact bearer tokens and token query parameters from log messages."""
    masked = _BEARER_RE.sub(r"\1[REDACTED]", value)
    return _TOKEN_PARAM_RE.sub(r"\1[REDACTED]", masked)


def redact_mapping(data: Any) -> Any:
    """Recursively mask sensitive fields in structured log payloads."""
    if isinstance(data, dict):
        sanitized: dict[str, Any] = {}
        for key, val in data.items():
            if str(key).lower() in SENSITIVE_KEYS:
                sanitized[key] = "[REDACTED]"
            else:
                sanitized[key] = redact_mapping(val)
        return sanitized
    if isinstance(data, list):
        return [redact_mapping(item) for item in data]
    if isinstance(data, str):
        return redact_text(data)
    return data


class SensitiveDataFilter(logging.Filter):
    """Filter that scrubs sensitive fields and tokens before formatting."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_text(record.msg)
        if record.args:
            if isinstance(record.args, dict):
                record.args = redact_mapping(record.args)
            elif isinstance(record.args, tuple):
                record.args = tuple(
                    redact_text(arg) if isinstance(arg, str) else arg for arg in record.args
                )
        extra_data = getattr(record, "extra_data", None)
        if isinstance(extra_data, dict):
            record.extra_data = redact_mapping(extra_data)
        return True


class JsonFormatter(logging.Formatter):
    """Render log records as single-line JSON in UTC."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        extra_data = getattr(record, "extra_data", None)
        if isinstance(extra_data, dict):
            payload.update(redact_mapping(extra_data))
        if record.exc_info and record.exc_info[0] is not None:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging(level: str = "INFO") -> None:
    """Configure root and application loggers with JSON formatting and redaction."""
    root = logging.getLogger()
    root.setLevel(level.upper())
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    handler.addFilter(SensitiveDataFilter())
    root.handlers = [handler]

    for uvicorn_logger in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logger = logging.getLogger(uvicorn_logger)
        logger.handlers = [handler]
        logger.propagate = False


def get_logger(name: str) -> logging.Logger:
    """Return a named application logger."""
    return logging.getLogger(name)
