"""Parameterized PostgreSQL queries for streams."""

from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, sql

from app.modules.groups.schemas import StreamResponse


def _row_to_stream(row: dict[str, Any]) -> StreamResponse:
    return StreamResponse(
        id=row["id"],
        code=row["code"],
        name=row["name"],
        academic_term=row["academic_term"],
        content_slug=row["content_slug"],
        moodle_course_id=row.get("moodle_course_id"),
        is_archived=bool(row["is_archived"]),
        created_at=row["created_at"],
        groups_count=int(row["groups_count"]),
        students_count=int(row["students_count"]),
    )


async def list_streams(
    conn: AsyncConnection[dict[str, Any]],
    *,
    include_archived: bool = False,
    allowed_stream_ids: set[UUID] | None = None,
) -> list[StreamResponse]:
    """List streams with group and student counts, optionally scoped to allowed_stream_ids."""
    if allowed_stream_ids is not None and not allowed_stream_ids:
        return []

    conditions: list[sql.Composable] = []
    params: list[Any] = []
    if not include_archived:
        conditions.append(sql.SQL("s.is_archived = FALSE"))
    if allowed_stream_ids is not None:
        conditions.append(sql.SQL("s.id = ANY(%s)"))
        params.append(list(allowed_stream_ids))

    where_sql = (
        sql.SQL("WHERE ") + sql.SQL(" AND ").join(conditions)
        if conditions
        else sql.SQL("")
    )
    query = sql.SQL(
        "SELECT s.id, s.code, s.name, s.academic_term, s.content_slug, s.moodle_course_id, "
        "s.is_archived, s.created_at, "
        "COUNT(DISTINCT g.id) AS groups_count, "
        "COUNT(DISTINCT p.id) AS students_count "
        "FROM public.streams AS s "
        "LEFT JOIN public.groups AS g ON g.stream_id = s.id "
        "LEFT JOIN public.profiles AS p ON p.group_id = g.id AND p.role = 'student' "
        "{where} "
        "GROUP BY s.id "
        "ORDER BY s.is_archived ASC, s.created_at DESC, s.code ASC"
    ).format(where=where_sql)
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        rows = await cur.fetchall()
    return [_row_to_stream(row) for row in rows]


async def get_stream_by_id(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
) -> StreamResponse | None:
    """Fetch a single stream with counts by ID."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT s.id, s.code, s.name, s.academic_term, s.content_slug, s.moodle_course_id, "
            "s.is_archived, s.created_at, "
            "COUNT(DISTINCT g.id) AS groups_count, "
            "COUNT(DISTINCT p.id) AS students_count "
            "FROM public.streams AS s "
            "LEFT JOIN public.groups AS g ON g.stream_id = s.id "
            "LEFT JOIN public.profiles AS p ON p.group_id = g.id AND p.role = 'student' "
            "WHERE s.id = %s "
            "GROUP BY s.id",
            (stream_id,),
        )
        row = await cur.fetchone()
    return _row_to_stream(row) if row is not None else None


async def stream_exists(conn: AsyncConnection[dict[str, Any]], stream_id: UUID) -> bool:
    """Return True if a stream with the given ID exists."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT EXISTS (SELECT 1 FROM public.streams WHERE id = %s) AS exists",
            (stream_id,),
        )
        row = await cur.fetchone()
    return bool(row and row["exists"])


async def create_stream(
    conn: AsyncConnection[dict[str, Any]],
    *,
    code: str,
    name: str,
    academic_term: str,
    content_slug: str | None,
    moodle_course_id: int | None = None,
) -> StreamResponse:
    """Insert a new stream and return it with zero counts."""
    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO public.streams "
            "(code, name, academic_term, content_slug, moodle_course_id) "
            "VALUES (%s, %s, %s, %s, %s) "
            "RETURNING id, code, name, academic_term, content_slug, moodle_course_id, "
            "is_archived, created_at",
            (code, name, academic_term, content_slug, moodle_course_id),
        )
        row = await cur.fetchone()
    assert row is not None
    return StreamResponse(
        id=row["id"],
        code=row["code"],
        name=row["name"],
        academic_term=row["academic_term"],
        content_slug=row["content_slug"],
        moodle_course_id=row.get("moodle_course_id"),
        is_archived=bool(row["is_archived"]),
        created_at=row["created_at"],
        groups_count=0,
        students_count=0,
    )


async def update_stream(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
    updates: dict[str, Any],
) -> StreamResponse | None:
    """Update explicit fields on a stream and return the refreshed stream."""
    allowed = {"code", "name", "academic_term", "content_slug", "moodle_course_id", "is_archived"}
    filtered = {k: v for k, v in updates.items() if k in allowed}
    if not filtered:
        return await get_stream_by_id(conn, stream_id)

    set_clauses = sql.SQL(", ").join(
        sql.SQL("{} = %s").format(sql.Identifier(col)) for col in filtered
    )
    params = [*filtered.values(), stream_id]
    query = sql.SQL("UPDATE public.streams SET {sets} WHERE id = %s RETURNING id").format(
        sets=set_clauses
    )
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        row = await cur.fetchone()
    if row is None:
        return None
    return await get_stream_by_id(conn, stream_id)


async def get_stream_moodle_link(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
) -> dict[str, Any] | None:
    """Return stream id and linked moodle_course_id, or None if stream does not exist."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, moodle_course_id FROM public.streams WHERE id = %s",
            (stream_id,),
        )
        return await cur.fetchone()


async def delete_stream(conn: AsyncConnection[dict[str, Any]], stream_id: UUID) -> bool:
    """Physically delete a stream. Raises ForeignKeyViolation if referenced."""
    async with conn.cursor() as cur:
        await cur.execute(
            "DELETE FROM public.streams WHERE id = %s RETURNING id",
            (stream_id,),
        )
        row = await cur.fetchone()
    return row is not None
