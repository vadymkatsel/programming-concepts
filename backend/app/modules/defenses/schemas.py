"""Pydantic v2 request/response contracts for the defenses slice."""

from datetime import UTC, datetime
from typing import Any, Literal, Self
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

DefenseSessionStatus = Literal["draft", "open", "closed"]
DefenseBookingStatus = Literal["active", "completed", "failed", "cancelled"]
MoodleSyncStatus = Literal["not_linked", "ungraded", "pending", "outdated", "synced", "conflict"]
MoodleSubmissionLinkKind = Literal["gdoc", "colab", "github", "eolymp", "link"]
MoodleSubmissionStatus = Literal["submitted", "draft", "new"]


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        raise ValueError("Timestamp must include timezone info (e.g. 'Z' or '+00:00').")
    return dt.astimezone(UTC)


def _require_non_empty_patch(model: BaseModel) -> None:
    if not model.model_fields_set:
        raise ValueError("At least one field must be provided for update.")


class DefenseTeacherRef(BaseModel):
    """Minimal teacher reference attached to a defense session."""

    id: UUID
    full_name: str


class DefenseGroupRef(BaseModel):
    """Minimal group reference linked to a defense session or booking."""

    id: UUID
    name: str
    stream_code: str


class DefenseAssignmentRef(BaseModel):
    """Minimal assignment metadata attached to a defense ticket."""

    id: UUID
    work_type: str
    title: str
    max_grade: float
    moodle_assignment_id: int | None = None


class StudentBookingResponse(BaseModel):
    """Student-visible view of their own ticket inside a session."""

    id: UUID
    session_id: UUID
    queue_position: int
    estimated_start_at: datetime
    status: DefenseBookingStatus
    grade: float | None
    assignment: DefenseAssignmentRef


class DefenseSessionResponse(BaseModel):
    """Role-adaptive defense session card/row (student sees no foreign bookings)."""

    id: UUID
    stream_id: UUID
    stream_code: str
    stream_name: str
    moodle_course_id: int | None = None
    title: str
    description: str
    teacher: DefenseTeacherRef
    location_or_link: str
    starts_at: datetime
    ends_at: datetime
    avg_duration_min: int
    max_tickets: int
    occupied_tickets_count: int
    available_tickets_count: int
    max_tickets_per_student: int
    status: DefenseSessionStatus
    groups: list[DefenseGroupRef]
    my_bookings: list[StudentBookingResponse]


class DefenseSessionListResponse(BaseModel):
    """Response contract for GET /api/v1/defenses/sessions."""

    sessions: list[DefenseSessionResponse]


class DefenseSessionCreateRequest(BaseModel):
    """Request contract for POST /api/v1/defenses/sessions."""

    stream_id: UUID
    group_ids: list[UUID] = Field(min_length=1, max_length=50)
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=2000)
    location_or_link: str = Field(default="", max_length=500)
    starts_at: datetime
    ends_at: datetime
    avg_duration_min: int = Field(ge=1, le=120)
    max_tickets: int = Field(ge=1, le=300)
    max_tickets_per_student: int = Field(default=2, ge=1, le=10)
    status: DefenseSessionStatus = "draft"
    teacher_id: UUID | None = None

    @field_validator("title", "description", "location_or_link", mode="before")
    @classmethod
    def strip_text(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @field_validator("starts_at", "ends_at")
    @classmethod
    def normalize_tz(cls, value: datetime) -> datetime:
        return _ensure_utc(value)

    @field_validator("group_ids")
    @classmethod
    def dedupe_groups(cls, values: list[UUID]) -> list[UUID]:
        unique = list(dict.fromkeys(values))
        if not unique:
            raise ValueError("At least one group_id is required.")
        return unique

    @model_validator(mode="after")
    def check_bounds(self) -> Self:
        if self.ends_at <= self.starts_at:
            raise ValueError("ends_at must be strictly after starts_at.")
        if self.max_tickets_per_student > self.max_tickets:
            raise ValueError("max_tickets_per_student cannot exceed max_tickets.")
        return self


class DefenseSessionUpdateRequest(BaseModel):
    """Request contract for PATCH /api/v1/defenses/sessions/{session_id}."""

    group_ids: list[UUID] | None = Field(default=None, max_length=50)
    title: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    location_or_link: str | None = Field(default=None, max_length=500)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    avg_duration_min: int | None = Field(default=None, ge=1, le=120)
    max_tickets: int | None = Field(default=None, ge=1, le=300)
    max_tickets_per_student: int | None = Field(default=None, ge=1, le=10)
    status: DefenseSessionStatus | None = None

    @field_validator("title", "description", "location_or_link", mode="before")
    @classmethod
    def strip_optional_text(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @field_validator("starts_at", "ends_at")
    @classmethod
    def normalize_optional_tz(cls, value: datetime | None) -> datetime | None:
        return _ensure_utc(value) if value is not None else None

    @field_validator("group_ids")
    @classmethod
    def validate_group_ids(cls, values: list[UUID] | None) -> list[UUID] | None:
        if values is None:
            raise ValueError("group_ids cannot be null; omit it to keep current groups.")
        unique = list(dict.fromkeys(values))
        if not unique:
            raise ValueError("At least one group_id is required.")
        return unique

    @model_validator(mode="after")
    def require_any_field(self) -> Self:
        _require_non_empty_patch(self)
        for field_name in (
            "title",
            "description",
            "location_or_link",
            "starts_at",
            "ends_at",
            "avg_duration_min",
            "max_tickets",
            "max_tickets_per_student",
            "status",
        ):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"Field '{field_name}' cannot be null.")
        return self


class StudentBookingCreateRequest(BaseModel):
    """Request contract for POST /api/v1/defenses/sessions/{session_id}/bookings."""

    assignment_ids: list[UUID] = Field(min_length=1, max_length=10)

    @field_validator("assignment_ids")
    @classmethod
    def dedupe_assignments(cls, values: list[UUID]) -> list[UUID]:
        unique = list(dict.fromkeys(values))
        if not unique:
            raise ValueError("At least one assignment_id is required.")
        return unique


class StudentBookingCreateResponse(BaseModel):
    """Response contract for booking creation endpoints."""

    tickets: list[StudentBookingResponse]


class MoodleSubmissionLink(BaseModel):
    """Parsed external link extracted from a Moodle online text submission."""

    kind: MoodleSubmissionLinkKind
    label: str
    url: str


class MoodleSubmissionFile(BaseModel):
    """Attached file metadata from a Moodle submission (no token embedded)."""

    filename: str
    mimetype: str
    filesize: int
    file_url: str


class TeacherRowMoodleInfo(BaseModel):
    """Ephemeral Moodle submission & grade sync state for one queue row."""

    mapped: bool
    moodle_user_id: int | None = None
    submission_status: MoodleSubmissionStatus = "new"
    submitted_at: datetime | None = None
    links: list[MoodleSubmissionLink] = Field(default_factory=list)
    files: list[MoodleSubmissionFile] = Field(default_factory=list)
    text_preview: str = ""
    moodle_grade: float | None = None
    grader_url: str | None = None
    sync_status: MoodleSyncStatus = "not_linked"


class TeacherTableRowResponse(BaseModel):
    """Single row inside the teacher defense queue table."""

    id: UUID
    session_id: UUID
    queue_position: int
    estimated_start_at: datetime
    status: DefenseBookingStatus
    student_id: UUID
    student_name: str
    student_email: str
    group_id: UUID | None
    group_name: str | None
    assignment: DefenseAssignmentRef
    grade: float | None
    graded_at: datetime | None
    teacher_note: str
    moodle_synced_grade: float | None = None
    moodle_synced_at: datetime | None = None
    moodle: TeacherRowMoodleInfo | None = None
    created_at: datetime
    updated_at: datetime


class TeacherSessionTableResponse(BaseModel):
    """Response contract for GET /api/v1/defenses/sessions/{session_id}/table."""

    session: DefenseSessionResponse
    moodle_enriched: bool
    moodle_error: str | None = None
    rows: list[TeacherTableRowResponse]


class MoodleSyncSkippedItem(BaseModel):
    """Row skipped during Moodle push or pull with a human-readable reason."""

    booking_id: UUID
    student_name: str
    reason: str


class MoodlePushRequest(BaseModel):
    """Request contract for POST /api/v1/defenses/sessions/{session_id}/moodle-push."""

    booking_ids: list[UUID] = Field(min_length=1, max_length=300)
    include_comments: bool = False
    overwrite_conflicts: bool = False

    @field_validator("booking_ids")
    @classmethod
    def dedupe_booking_ids(cls, values: list[UUID]) -> list[UUID]:
        unique = list(dict.fromkeys(values))
        if not unique:
            raise ValueError("At least one booking_id is required.")
        return unique


class MoodlePushResponse(BaseModel):
    """Response contract for POST /api/v1/defenses/sessions/{session_id}/moodle-push."""

    pushed_count: int
    pushed_booking_ids: list[UUID]
    skipped: list[MoodleSyncSkippedItem]


class MoodlePullRequest(BaseModel):
    """Request contract for POST /api/v1/defenses/sessions/{session_id}/moodle-pull."""

    booking_ids: list[UUID] = Field(min_length=1, max_length=300)

    @field_validator("booking_ids")
    @classmethod
    def dedupe_booking_ids(cls, values: list[UUID]) -> list[UUID]:
        unique = list(dict.fromkeys(values))
        if not unique:
            raise ValueError("At least one booking_id is required.")
        return unique


class MoodlePullResponse(BaseModel):
    """Response contract for POST /api/v1/defenses/sessions/{session_id}/moodle-pull."""

    pulled_count: int
    pulled_booking_ids: list[UUID]
    skipped: list[MoodleSyncSkippedItem]


class ManualBookingCreateRequest(BaseModel):
    """Request contract for POST /api/v1/defenses/sessions/{session_id}/bookings/manual."""

    student_id: UUID
    assignment_id: UUID
    queue_position: int | None = Field(default=None, ge=1, le=300)
    teacher_note: str = Field(default="", max_length=1000)

    @field_validator("teacher_note", mode="before")
    @classmethod
    def strip_note(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class BookingTransferRequest(BaseModel):
    """Request contract for POST /api/v1/defenses/bookings/{booking_id}/transfer."""

    target_session_id: UUID
    queue_position: int | None = Field(default=None, ge=1, le=300)


class BookingReorderRequest(BaseModel):
    """Request contract for POST /api/v1/defenses/sessions/{session_id}/bookings/reorder."""

    booking_id: UUID
    target_position: int = Field(ge=1, le=300)


class BookingUpdateRequest(BaseModel):
    """Request contract for PATCH /api/v1/defenses/bookings/{booking_id}."""

    status: DefenseBookingStatus | None = None
    grade: float | None = Field(default=None, ge=0, le=1000)
    teacher_note: str | None = Field(default=None, max_length=1000)

    @field_validator("teacher_note", mode="before")
    @classmethod
    def strip_optional_note(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def require_any_field(self) -> Self:
        _require_non_empty_patch(self)
        if "status" in self.model_fields_set and self.status is None:
            raise ValueError("Field 'status' cannot be null.")
        if "teacher_note" in self.model_fields_set and self.teacher_note is None:
            raise ValueError("Field 'teacher_note' cannot be null.")
        return self
