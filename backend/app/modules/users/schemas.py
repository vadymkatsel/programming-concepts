"""Pydantic v2 request and response schemas for users and allowed_emails."""

from datetime import datetime
from typing import Self
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.infra.auth import UserRole


def _normalize_email(value: str) -> str:
    email = value.strip().lower()
    parts = email.split("@")
    if len(parts) != 2 or not parts[0] or not parts[1] or "." not in parts[1]:
        raise ValueError("Invalid email address format.")
    return email


class UserAdminResponse(BaseModel):
    """Response contract for a user profile in admin/teacher views."""

    id: UUID
    email: str
    full_name: str
    avatar_url: str | None
    role: UserRole
    group_id: UUID | None
    group_name: str | None
    stream_id: UUID | None
    stream_name: str | None
    teacher_group_ids: list[UUID]
    created_at: datetime


class UserListResponse(BaseModel):
    """Response contract for GET /api/v1/users."""

    users: list[UserAdminResponse]


class UserUpdateRequest(BaseModel):
    """Request contract for PATCH /api/v1/users/{user_id}."""

    role: UserRole | None = None
    group_id: UUID | None = None
    full_name: str | None = Field(default=None, max_length=200)

    @field_validator("role")
    @classmethod
    def reject_null_role(cls, value: UserRole | None) -> UserRole:
        if value is None:
            raise ValueError("Field 'role' cannot be null.")
        return value

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Field 'full_name' cannot be null.")
        return value.strip()

    @model_validator(mode="after")
    def require_any_field(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided for update.")
        return self


class AllowedEmailResponse(BaseModel):
    """Response contract for a single email whitelist entry."""

    email: str
    note: str
    created_at: datetime


class AllowedEmailListResponse(BaseModel):
    """Response contract for GET /api/v1/allowed-emails."""

    items: list[AllowedEmailResponse]


class AllowedEmailCreateRequest(BaseModel):
    """Request contract for POST /api/v1/allowed-emails."""

    email: str = Field(min_length=3, max_length=254)
    note: str = Field(default="", max_length=500)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _normalize_email(value)

    @field_validator("note")
    @classmethod
    def strip_note(cls, value: str) -> str:
        return value.strip()
