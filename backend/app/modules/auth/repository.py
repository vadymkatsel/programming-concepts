"""Parameterized PostgreSQL queries for the auth vertical slice."""

from typing import Any
from uuid import UUID

from psycopg import AsyncConnection

from app.modules.auth.schemas import GroupSummary, TeacherSummary


async def get_student_group_with_teachers(
    conn: AsyncConnection[dict[str, Any]],
    group_id: UUID,
) -> GroupSummary | None:
    """Fetch a single group joined with its stream content_slug and assigned teachers."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT g.id, g.name, g.stream_id, s.name AS stream_name, s.content_slug, "
            "(s.is_archived OR NOT g.is_active) AS is_archived "
            "FROM public.groups AS g "
            "JOIN public.streams AS s ON s.id = g.stream_id "
            "WHERE g.id = %s",
            (group_id,),
        )
        group_row = await cur.fetchone()

    if group_row is None:
        return None

    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT p.id, p.full_name "
            "FROM public.teacher_groups AS tg "
            "JOIN public.profiles AS p ON p.id = tg.teacher_id "
            "WHERE tg.group_id = %s "
            "ORDER BY p.full_name ASC, p.id ASC",
            (group_id,),
        )
        teacher_rows = await cur.fetchall()

    return GroupSummary(
        id=group_row["id"],
        name=group_row["name"],
        stream_id=group_row["stream_id"],
        stream_name=group_row["stream_name"],
        content_slug=group_row["content_slug"],
        is_archived=bool(group_row.get("is_archived", False)),
        teachers=[TeacherSummary.model_validate(row) for row in teacher_rows],
    )


async def get_teacher_groups(
    conn: AsyncConnection[dict[str, Any]],
    teacher_id: UUID,
) -> list[GroupSummary]:
    """Fetch all groups taught by a teacher joined with streams and co-teachers."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT g.id, g.name, g.stream_id, s.name AS stream_name, s.content_slug "
            "FROM public.teacher_groups AS tg "
            "JOIN public.groups AS g ON g.id = tg.group_id "
            "JOIN public.streams AS s ON s.id = g.stream_id "
            "WHERE tg.teacher_id = %s AND g.is_active = TRUE AND s.is_archived = FALSE "
            "ORDER BY s.name ASC, g.name ASC, g.id ASC",
            (teacher_id,),
        )
        group_rows = await cur.fetchall()

    if not group_rows:
        return []

    group_ids = [row["id"] for row in group_rows]

    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT tg.group_id, p.id, p.full_name "
            "FROM public.teacher_groups AS tg "
            "JOIN public.profiles AS p ON p.id = tg.teacher_id "
            "WHERE tg.group_id = ANY(%s) "
            "ORDER BY p.full_name ASC, p.id ASC",
            (group_ids,),
        )
        teacher_rows = await cur.fetchall()

    teachers_by_group: dict[UUID, list[TeacherSummary]] = {}
    for row in teacher_rows:
        teachers_by_group.setdefault(row["group_id"], []).append(
            TeacherSummary(id=row["id"], full_name=row["full_name"])
        )

    return [
        GroupSummary(
            id=row["id"],
            name=row["name"],
            stream_id=row["stream_id"],
            stream_name=row["stream_name"],
            content_slug=row["content_slug"],
            is_archived=False,
            teachers=teachers_by_group.get(row["id"], []),
        )
        for row in group_rows
    ]
