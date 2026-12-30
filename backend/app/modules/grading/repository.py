"""Parameterized PostgreSQL queries for opt-in teacher Moodle credentials."""

from typing import Any
from uuid import UUID

from app.infra.db import DbConn


async def get_token_metadata(conn: DbConn, teacher_id: UUID) -> dict[str, Any] | None:
    """Return non-secret metadata for a stored teacher Moodle token."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT consent_version, consent_accepted_at, updated_at "
            "FROM public.teacher_moodle_credentials "
            "WHERE teacher_id = %s",
            (teacher_id,),
        )
        return await cur.fetchone()


async def upsert_encrypted_token(
    conn: DbConn,
    *,
    teacher_id: UUID,
    encrypted_token: str,
    consent_version: str,
) -> dict[str, Any]:
    """Insert or replace a teacher's encrypted Moodle token and consent metadata."""
    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO public.teacher_moodle_credentials "
            "  (teacher_id, encrypted_token, consent_version, consent_accepted_at, updated_at) "
            "VALUES (%s, %s, %s, now(), now()) "
            "ON CONFLICT (teacher_id) DO UPDATE SET "
            "  encrypted_token = EXCLUDED.encrypted_token, "
            "  consent_version = EXCLUDED.consent_version, "
            "  consent_accepted_at = now(), "
            "  updated_at = now() "
            "RETURNING consent_version, updated_at",
            (teacher_id, encrypted_token, consent_version),
        )
        row = await cur.fetchone()
    assert row is not None
    return row


async def delete_encrypted_token(conn: DbConn, teacher_id: UUID) -> None:
    """Remove a teacher's stored encrypted Moodle token if present."""
    async with conn.cursor() as cur:
        await cur.execute(
            "DELETE FROM public.teacher_moodle_credentials WHERE teacher_id = %s",
            (teacher_id,),
        )
