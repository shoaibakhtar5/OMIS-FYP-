"""Consistent JSON error types and FastAPI exception handlers (CI-04, UI-02)."""

from typing import Any

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from app.core.logging import get_logger

logger = get_logger(__name__)

DATABASE_UNAVAILABLE_MESSAGE = (
    "The service cannot reach its database right now. Please try again in a few minutes."
)


class AppError(Exception):
    """Base application exception mapped to structured JSON error responses."""

    def __init__(
        self,
        *,
        status_code: int,
        code: str,
        message: str,
        headers: dict[str, str] | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.headers = headers
        self.details = details


class AuthenticationError(AppError):
    def __init__(
        self, message: str = "Not authenticated", code: str = "AUTHENTICATION_FAILED"
    ) -> None:
        super().__init__(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code=code,
            message=message,
            headers={"WWW-Authenticate": "Bearer"},
        )


class AccountLockedError(AppError):
    def __init__(self, message: str, *, locked_until: str | None = None) -> None:
        details = {"lockedUntil": locked_until} if locked_until else None
        super().__init__(
            status_code=status.HTTP_423_LOCKED,
            code="ACCOUNT_LOCKED",
            message=message,
            details=details,
        )


class ForbiddenError(AppError):
    def __init__(
        self,
        message: str = "You do not have permission to perform this action",
        code: str = "FORBIDDEN",
    ) -> None:
        super().__init__(
            status_code=status.HTTP_403_FORBIDDEN,
            code=code,
            message=message,
        )


class NotFoundError(AppError):
    def __init__(self, message: str = "Resource not found", code: str = "NOT_FOUND") -> None:
        super().__init__(
            status_code=status.HTTP_404_NOT_FOUND,
            code=code,
            message=message,
        )


class ConflictError(AppError):
    def __init__(
        self,
        message: str,
        code: str = "CONFLICT",
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(
            status_code=status.HTTP_409_CONFLICT,
            code=code,
            message=message,
            details=details,
        )


class DomainValidationError(AppError):
    def __init__(
        self,
        message: str,
        code: str = "VALIDATION_ERROR",
        errors: list[dict[str, str]] | None = None,
    ) -> None:
        super().__init__(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code=code,
            message=message,
            details={"errors": errors} if errors is not None else None,
        )


class BadRequestError(AppError):
    def __init__(self, message: str, code: str = "BAD_REQUEST") -> None:
        super().__init__(
            status_code=status.HTTP_400_BAD_REQUEST,
            code=code,
            message=message,
        )


class RateLimitError(AppError):
    def __init__(
        self,
        message: str = "Too many login attempts. Please wait a minute and try again.",
        retry_after: int = 60,
    ) -> None:
        super().__init__(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            code="RATE_LIMITED",
            message=message,
            headers={"Retry-After": str(retry_after)},
        )


def error_payload(
    *,
    code: str,
    message: str,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build standard error payload matching CI-04, openapi.yaml ApiError, and frontend client."""
    body: dict[str, Any] = {
        "code": code,
        "message": message,
        "detail": message,
    }
    if details is not None:
        body["details"] = details
    return body


def register_exception_handlers(app: FastAPI) -> None:
    """Register global exception handlers so errors never leak stack traces (UI-02)."""

    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=error_payload(code=exc.code, message=exc.message, details=exc.details),
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        field_errors: list[dict[str, str]] = []
        for err in exc.errors():
            loc_parts = [str(part) for part in err.get("loc", ()) if part != "body"]
            field_name = ".".join(loc_parts) if loc_parts else "body"
            field_errors.append(
                {
                    "field": field_name,
                    "message": str(err.get("msg", "Invalid value")),
                    "type": str(err.get("type", "value_error")),
                }
            )
        summary = field_errors[0]["message"] if field_errors else "Request validation failed"
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content=error_payload(
                code="VALIDATION_ERROR",
                message=summary,
                details={"errors": field_errors},
            ),
        )

    @app.exception_handler(HTTPException)
    async def handle_http_exception(_request: Request, exc: HTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "Request failed"
        return JSONResponse(
            status_code=exc.status_code,
            content=error_payload(code=f"HTTP_{exc.status_code}", message=message),
            headers=exc.headers,
        )

    @app.exception_handler(OperationalError)
    async def handle_database_unavailable(request: Request, exc: OperationalError) -> JSONResponse:
        # The database cannot be reached (down, restarting, timeout): a temporary
        # condition, so 503 with a plain message instead of a 500 (UI-02).
        logger.error(
            "Database unavailable",
            extra={"extra_data": {"path": str(request.url.path), "method": request.method}},
        )
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=error_payload(
                code="DATABASE_UNAVAILABLE",
                message=DATABASE_UNAVAILABLE_MESSAGE,
            ),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        logger.exception(
            "Unhandled server exception",
            extra={"extra_data": {"path": str(request.url.path), "method": request.method}},
        )
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=error_payload(
                code="INTERNAL_ERROR",
                message="An unexpected error occurred. Please try again later.",
            ),
        )
