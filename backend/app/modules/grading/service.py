"""Business logic for Moodle token management and Moodle course/assignment lookups."""

from uuid import UUID

from app.infra.auth import CurrentUser
from app.infra.config import Settings
from app.infra.crypto import encrypt_secret, is_encryption_configured
from app.infra.db import DbConn
from app.infra.moodle import MoodleClient, require_resolved_moodle_token
from app.modules.grading import repository as repo
from app.modules.grading.schemas import (
    MoodleAssignmentItem,
    MoodleAssignmentListResponse,
    MoodleCourseItem,
    MoodleCourseListResponse,
    MoodleTokenSaveRequest,
    MoodleTokenSaveResponse,
    MoodleTokenStatusResponse,
    MoodleTokenVerifyResponse,
)


async def get_token_status(
    conn: DbConn,
    settings: Settings,
    user: CurrentUser,
) -> MoodleTokenStatusResponse:
    """Return token configuration metadata without reading or exposing ciphertext."""
    row = await repo.get_token_metadata(conn, user.id)
    encryption_available = is_encryption_configured(settings.moodle_token_encryption_key)
    if row is None:
        return MoodleTokenStatusResponse(
            configured=False,
            encryption_available=encryption_available,
        )
    return MoodleTokenStatusResponse(
        configured=True,
        encryption_available=encryption_available,
        consent_version=str(row["consent_version"]),
        updated_at=row["updated_at"],
    )


async def verify_token(
    conn: DbConn,
    settings: Settings,
    user: CurrentUser,
    x_moodle_token: str | None,
) -> MoodleTokenVerifyResponse:
    """Verify the provided header token or stored saved token against Moodle site info."""
    token, source = await require_resolved_moodle_token(conn, settings, user.id, x_moodle_token)
    client = MoodleClient(settings.moodle_base_url)
    info = await client.get_site_info(token)
    return MoodleTokenVerifyResponse(
        source=source,
        moodle_user_id=info["moodle_user_id"],
        fullname=info["fullname"],
        username=info["username"],
        sitename=info["sitename"],
    )


async def save_token(
    conn: DbConn,
    settings: Settings,
    user: CurrentUser,
    body: MoodleTokenSaveRequest,
) -> MoodleTokenSaveResponse:
    """Validate encryption key, verify token with Moodle, encrypt, and persist."""
    encrypted = encrypt_secret(body.token, settings.moodle_token_encryption_key)
    client = MoodleClient(settings.moodle_base_url)
    info = await client.get_site_info(body.token)

    async with conn.transaction():
        saved = await repo.upsert_encrypted_token(
            conn,
            teacher_id=user.id,
            encrypted_token=encrypted,
            consent_version=body.consent_version,
        )

    return MoodleTokenSaveResponse(
        consent_version=str(saved["consent_version"]),
        updated_at=saved["updated_at"],
        moodle_user_id=info["moodle_user_id"],
        fullname=info["fullname"],
        username=info["username"],
        sitename=info["sitename"],
    )


async def delete_token(conn: DbConn, teacher_id: UUID) -> None:
    """Delete the current teacher's stored Moodle token."""
    async with conn.transaction():
        await repo.delete_encrypted_token(conn, teacher_id)


async def list_moodle_courses(
    conn: DbConn,
    settings: Settings,
    user: CurrentUser,
    x_moodle_token: str | None,
) -> MoodleCourseListResponse:
    """Fetch courses visible to the authenticated Moodle token owner."""
    token, _ = await require_resolved_moodle_token(conn, settings, user.id, x_moodle_token)
    client = MoodleClient(settings.moodle_base_url)
    info = await client.get_site_info(token)
    courses = await client.get_user_courses(token, info["moodle_user_id"])
    return MoodleCourseListResponse(courses=[MoodleCourseItem(**c) for c in courses])


async def list_moodle_course_assignments(
    conn: DbConn,
    settings: Settings,
    user: CurrentUser,
    course_id: int,
    x_moodle_token: str | None,
) -> MoodleAssignmentListResponse:
    """Fetch normalized assignment items for a given Moodle course ID."""
    token, _ = await require_resolved_moodle_token(conn, settings, user.id, x_moodle_token)
    client = MoodleClient(settings.moodle_base_url)
    assignments = await client.get_course_assignments(token, course_id)
    return MoodleAssignmentListResponse(
        course_id=course_id,
        assignments=[MoodleAssignmentItem(**a) for a in assignments],
    )
