"""Pydantic v2 response schemas for the auth slice (/api/v1/auth)."""

from uuid import UUID

from pydantic import BaseModel

from app.infra.auth import UserRole


class TeacherSummary(BaseModel):
    """Minimal teacher profile attached to a group summary."""

    id: UUID
    full_name: str


class GroupSummary(BaseModel):
    """Group summary with stream content slug, archive flag, and assigned teachers."""

    id: UUID
    name: str
    stream_id: UUID
    stream_name: str
    content_slug: str | None
    is_archived: bool
    teachers: list[TeacherSummary]


class AuthMeResponse(BaseModel):
    """Response contract for GET /api/v1/auth/me."""

    id: UUID
    email: str
    full_name: str
    avatar_url: str | None
    role: UserRole
    group: GroupSummary | None
    teacher_groups: list[GroupSummary]
    has_group: bool
    has_active_group: bool
