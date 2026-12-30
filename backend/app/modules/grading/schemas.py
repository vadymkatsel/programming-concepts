"""Pydantic v2 request/response contracts for the grading slice (/api/v1/grading)."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class MoodleTokenStatusResponse(BaseModel):
    """Metadata-only status for a teacher's optional encrypted Moodle token."""

    configured: bool
    encryption_available: bool
    consent_version: str | None = None
    updated_at: datetime | None = None


class MoodleTokenVerifyResponse(BaseModel):
    """Response contract for POST /api/v1/grading/token/verify."""

    ok: Literal[True] = True
    source: Literal["header", "saved"]
    moodle_user_id: int
    fullname: str
    username: str
    sitename: str


class MoodleTokenSaveRequest(BaseModel):
    """Request contract for POST /api/v1/grading/token (requires explicit opt-in consent)."""

    token: str = Field(min_length=8, max_length=256)
    consent_accepted: Literal[True]
    consent_version: str = Field(default="v1", min_length=1, max_length=20)

    @field_validator("token", "consent_version", mode="before")
    @classmethod
    def strip_strings(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class MoodleTokenSaveResponse(BaseModel):
    """Response contract for POST /api/v1/grading/token (never echoes raw token)."""

    configured: Literal[True] = True
    consent_version: str
    updated_at: datetime
    moodle_user_id: int
    fullname: str
    username: str
    sitename: str


class MoodleCourseItem(BaseModel):
    """Minimal Moodle course metadata returned for stream linking."""

    id: int
    shortname: str
    fullname: str
    visible: bool


class MoodleCourseListResponse(BaseModel):
    """Response contract for GET /api/v1/grading/moodle/courses."""

    courses: list[MoodleCourseItem]


class MoodleAssignmentItem(BaseModel):
    """Minimal Moodle assignment metadata (`mod_assign`)."""

    id: int
    cmid: int
    name: str
    max_grade: float
    duedate: datetime | None = None


class MoodleAssignmentListResponse(BaseModel):
    """Response contract for GET /api/v1/grading/moodle/courses/{course_id}/assignments."""

    course_id: int
    assignments: list[MoodleAssignmentItem]
