"""Shared schema base classes and common response/pagination models."""

from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

T = TypeVar("T")


class CamelModel(BaseModel):
    """Base schema: snake_case in Python, camelCase in JSON/OpenAPI (CI-03)."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )


class MessageResponse(CamelModel):
    """Generic neutral message."""

    message: str


class FieldError(CamelModel):
    """Per-field validation error item."""

    field: str
    message: str
    type: str


class ErrorResponse(CamelModel):
    """Standard API error body (CI-04 and frontend ApiError)."""

    code: str
    message: str
    details: dict | None = None


class Paginated(CamelModel, Generic[T]):
    """Generic paginated list response – matches frontend/src/types/common.ts Paginated."""

    items: list[T]
    total: int
    page: int
    page_size: int
