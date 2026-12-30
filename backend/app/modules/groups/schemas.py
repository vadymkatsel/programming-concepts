"""Pydantic v2 request and response schemas for streams, assignments, and groups."""

from datetime import datetime
from typing import Any, Literal, Self
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

AssignmentStatus = Literal["none", "active", "completed", "failed"]
GroupStudentStatus = Literal["registered", "preassigned"]


def _strip_required(value: str, field_name: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"Field '{field_name}' cannot be empty.")
    return cleaned


def _strip_optional_non_null(value: str | None, field_name: str) -> str:
    if value is None:
        raise ValueError(f"Field '{field_name}' cannot be null.")
    return _strip_required(value, field_name)


def _normalize_email(value: str) -> str:
    email = value.strip().lower()
    parts = email.split("@")
    if len(parts) != 2 or not parts[0] or not parts[1] or "." not in parts[1]:
        raise ValueError("Invalid email address format.")
    return email


def _require_non_empty_patch(model: BaseModel) -> BaseModel:
    if not model.model_fields_set:
        raise ValueError("At least one field must be provided for update.")
    return model


class TeacherRef(BaseModel):
    """Minimal teacher reference attached to a group."""

    id: UUID
    full_name: str
    email: str


class StreamResponse(BaseModel):
    """Response contract for a single stream (academic cohort)."""

    id: UUID
    code: str
    name: str
    academic_term: str
    content_slug: str | None
    moodle_course_id: int | None = None
    is_archived: bool
    created_at: datetime
    groups_count: int
    students_count: int


class StreamListResponse(BaseModel):
    """Response contract for GET /api/v1/streams."""

    streams: list[StreamResponse]


class StreamCreateRequest(BaseModel):
    """Request contract for POST /api/v1/streams."""

    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=200)
    academic_term: str = Field(min_length=1, max_length=50)
    content_slug: str | None = Field(default=None, max_length=50)
    moodle_course_id: int | None = Field(default=None, gt=0)

    @field_validator("code", "name", "academic_term")
    @classmethod
    def validate_required_text(cls, value: str, info: Any) -> str:
        return _strip_required(value, str(info.field_name))

    @field_validator("content_slug")
    @classmethod
    def normalize_slug(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class StreamUpdateRequest(BaseModel):
    """Request contract for PATCH /api/v1/streams/{stream_id}."""

    code: str | None = Field(default=None, min_length=1, max_length=50)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    academic_term: str | None = Field(default=None, min_length=1, max_length=50)
    content_slug: str | None = Field(default=None, max_length=50)
    moodle_course_id: int | None = Field(default=None, gt=0)
    is_archived: bool | None = None

    @field_validator("code", "name", "academic_term")
    @classmethod
    def validate_non_null_text(cls, value: str | None, info: Any) -> str:
        return _strip_optional_non_null(value, str(info.field_name))

    @field_validator("content_slug")
    @classmethod
    def normalize_slug(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("is_archived")
    @classmethod
    def reject_null_archived(cls, value: bool | None) -> bool:
        if value is None:
            raise ValueError("Field 'is_archived' cannot be null.")
        return value

    @model_validator(mode="after")
    def require_any_field(self) -> Self:
        _require_non_empty_patch(self)
        return self


class StreamAssignmentResponse(BaseModel):
    """Response contract for a single stream assignment."""

    id: UUID
    stream_id: UUID
    work_type: str
    title: str
    moodle_assignment_id: int | None
    max_grade: float
    sort_order: int
    is_active: bool
    created_at: datetime
    my_status: AssignmentStatus | None
    my_grade: float | None


class StreamAssignmentListResponse(BaseModel):
    """Response contract for GET /api/v1/streams/{stream_id}/assignments."""

    assignments: list[StreamAssignmentResponse]


class MoodleAssignmentSyncItem(BaseModel):
    """Single Moodle assignment to link or create inside a stream."""

    moodle_assignment_id: int = Field(gt=0)
    title: str = Field(min_length=1, max_length=250)
    work_type: str = Field(default="Assignment", min_length=1, max_length=50)
    max_grade: float = Field(default=100.0, gt=0, le=9999.99)
    target_assignment_id: UUID | None = None

    @field_validator("title", "work_type")
    @classmethod
    def validate_required_text(cls, value: str, info: Any) -> str:
        return _strip_required(value, str(info.field_name))


class MoodleAssignmentSyncRequest(BaseModel):
    """Request contract for POST /api/v1/streams/{stream_id}/assignments/sync-moodle."""

    items: list[MoodleAssignmentSyncItem] = Field(min_length=1, max_length=100)

    @field_validator("items")
    @classmethod
    def validate_unique_targets(
        cls,
        values: list[MoodleAssignmentSyncItem],
    ) -> list[MoodleAssignmentSyncItem]:
        seen_moodle: set[int] = set()
        seen_targets: set[UUID] = set()
        for item in values:
            if item.moodle_assignment_id in seen_moodle:
                raise ValueError(f"Duplicate moodle_assignment_id: {item.moodle_assignment_id}.")
            seen_moodle.add(item.moodle_assignment_id)
            if item.target_assignment_id is not None:
                if item.target_assignment_id in seen_targets:
                    raise ValueError(
                        f"Duplicate target_assignment_id: {item.target_assignment_id}."
                    )
                seen_targets.add(item.target_assignment_id)
        return values


class MoodleAssignmentSyncResponse(BaseModel):
    """Response contract for POST /api/v1/streams/{stream_id}/assignments/sync-moodle."""

    created_count: int
    updated_count: int
    assignments: list[StreamAssignmentResponse]


class StreamAssignmentCreateRequest(BaseModel):
    """Request contract for POST /api/v1/streams/{stream_id}/assignments."""

    work_type: str = Field(default="Assignment", min_length=1, max_length=50)
    title: str = Field(min_length=1, max_length=250)
    moodle_assignment_id: int | None = Field(default=None, gt=0)
    max_grade: float = Field(default=100.0, gt=0, le=9999.99)
    sort_order: int = 0
    is_active: bool = True

    @field_validator("work_type", "title")
    @classmethod
    def validate_required_text(cls, value: str, info: Any) -> str:
        return _strip_required(value, str(info.field_name))


class StreamAssignmentUpdateRequest(BaseModel):
    """Request contract for PATCH /api/v1/streams/assignments/{assignment_id}."""

    work_type: str | None = Field(default=None, min_length=1, max_length=50)
    title: str | None = Field(default=None, min_length=1, max_length=250)
    moodle_assignment_id: int | None = Field(default=None, gt=0)
    max_grade: float | None = Field(default=None, gt=0, le=9999.99)
    sort_order: int | None = None
    is_active: bool | None = None

    @field_validator("work_type", "title")
    @classmethod
    def validate_non_null_text(cls, value: str | None, info: Any) -> str:
        return _strip_optional_non_null(value, str(info.field_name))

    @field_validator("max_grade", "sort_order", "is_active")
    @classmethod
    def reject_null_scalar(cls, value: Any, info: Any) -> Any:
        if value is None:
            raise ValueError(f"Field '{info.field_name}' cannot be null.")
        return value

    @model_validator(mode="after")
    def require_any_field(self) -> Self:
        _require_non_empty_patch(self)
        return self


class GroupDetailResponse(BaseModel):
    """Response contract for a single group with stream metadata and teachers."""

    id: UUID
    stream_id: UUID
    stream_code: str
    stream_name: str
    content_slug: str | None
    is_archived: bool
    name: str
    is_active: bool
    created_at: datetime
    teachers: list[TeacherRef]
    students_count: int
    preassigned_count: int


class GroupListResponse(BaseModel):
    """Response contract for GET /api/v1/groups."""

    groups: list[GroupDetailResponse]


class GroupCreateRequest(BaseModel):
    """Request contract for POST /api/v1/groups."""

    stream_id: UUID
    name: str = Field(min_length=1, max_length=100)
    is_active: bool = True
    teacher_ids: list[UUID] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _strip_required(value, "name")


class GroupUpdateRequest(BaseModel):
    """Request contract for PATCH /api/v1/groups/{group_id}."""

    name: str | None = Field(default=None, min_length=1, max_length=100)
    is_active: bool | None = None
    teacher_ids: list[UUID] | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str:
        return _strip_optional_non_null(value, "name")

    @field_validator("is_active")
    @classmethod
    def reject_null_active(cls, value: bool | None) -> bool:
        if value is None:
            raise ValueError("Field 'is_active' cannot be null.")
        return value

    @field_validator("teacher_ids")
    @classmethod
    def reject_null_teachers(cls, value: list[UUID] | None) -> list[UUID]:
        if value is None:
            raise ValueError("Field 'teacher_ids' cannot be null; pass [] to clear teachers.")
        return value

    @model_validator(mode="after")
    def require_any_field(self) -> Self:
        _require_non_empty_patch(self)
        return self


class GroupStudentResponse(BaseModel):
    """Response contract for a student roster entry (registered or preassigned)."""

    email: str
    full_name: str
    profile_id: UUID | None
    group_id: UUID
    status: GroupStudentStatus


class GroupStudentListResponse(BaseModel):
    """Response contract for GET /api/v1/groups/{group_id}/students."""

    students: list[GroupStudentResponse]


class GroupStudentUpsertRequest(BaseModel):
    """Request contract for POST /api/v1/groups/{group_id}/students."""

    email: str = Field(min_length=3, max_length=254)
    full_name: str = Field(default="", max_length=200)
    confirm_reassign: bool = False

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _normalize_email(value)

    @field_validator("full_name")
    @classmethod
    def strip_full_name(cls, value: str) -> str:
        return value.strip()


CsvIssueCode = Literal[
    "INVALID_EMAIL",
    "DISALLOWED_DOMAIN",
    "DUPLICATE_IN_CSV",
    "NON_STUDENT_ACCOUNT",
    "FOREIGN_STREAM",
    "MULTIPLE_GROUPS",
    "MISSING_GROUP",
    "UNMAPPED_GROUP",
    "GROUP_MISMATCH",
]
CsvGroupAction = Literal["matched", "mapped", "create", "skip", "unmapped"]
CsvRowAction = Literal["create", "update", "unchanged"]


class CsvDetectedGroup(BaseModel):
    """Summary of a distinct group name detected in a stream CSV import."""

    csv_name: str
    students_count: int
    matched_group_id: UUID | None
    matched_group_name: str | None
    action: CsvGroupAction


class CsvRowIssue(BaseModel):
    """Row-level validation or access warning produced during CSV import."""

    row_number: int
    email: str
    full_name: str
    raw_group: str
    code: CsvIssueCode
    message: str


class CsvRowPreview(BaseModel):
    """Planned change for a single valid CSV row during dry-run preview."""

    row_number: int
    email: str
    full_name: str
    target_group_name: str
    action: CsvRowAction
    note: str | None


class CsvImportResponse(BaseModel):
    """Response contract for group and stream CSV / Moodle roster import endpoints."""

    dry_run: bool
    total_rows: int
    valid_rows: int
    created_count: int
    updated_count: int
    unchanged_count: int
    skipped_count: int
    created_groups: list[str]
    detected_groups: list[CsvDetectedGroup]
    issues: list[CsvRowIssue]
    preview_rows: list[CsvRowPreview]


class MoodleRosterImportRequest(BaseModel):
    """Request contract for POST /api/v1/streams/{stream_id}/import-moodle."""

    dry_run: bool = True
    group_mapping: dict[str, str] = Field(default_factory=dict, max_length=100)


class BulkDetachRequest(BaseModel):
    """Request contract for POST /api/v1/groups/{group_id}/students/bulk-detach."""

    emails: list[str] = Field(min_length=1, max_length=500)

    @field_validator("emails")
    @classmethod
    def normalize_and_dedupe(cls, values: list[str]) -> list[str]:
        result: list[str] = []
        seen: set[str] = set()
        for raw in values:
            email = _normalize_email(raw)
            if email not in seen:
                seen.add(email)
                result.append(email)
        if not result:
            raise ValueError("At least one email address is required.")
        return result


class BulkDetachResponse(BaseModel):
    """Response contract for POST /api/v1/groups/{group_id}/students/bulk-detach."""

    detached_count: int
    not_found_emails: list[str]
