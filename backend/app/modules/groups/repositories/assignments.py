"""Parameterized PostgreSQL queries for stream assignments."""

from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, sql

from app.modules.groups.schemas import AssignmentStatus, StreamAssignmentResponse


def _row_to_assignment(
    row: dict[str, Any],
    *,
    my_status: AssignmentStatus | None = None,
    my_grade: float | None = None,
) -> StreamAssignmentResponse:
    return StreamAssignmentResponse(
        id=row["id"],
        stream_id=row["stream_id"],
        work_type=row["work_type"],
        title=row["title"],
        moodle_assignment_id=row["moodle_assignment_id"],
        max_grade=float(row["max_grade"]),
        sort_order=int(row["sort_order"]),
        is_active=bool(row["is_active"]),
        created_at=row["created_at"],
        my_status=my_status,
        my_grade=my_grade,
    )


async def list_stream_assignments(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
    *,
    include_inactive: bool = False,
    student_id: UUID | None = None,
) -> list[StreamAssignmentResponse]:
    """List assignments for a stream, optionally enriched with student booking status/grade."""
    active_sql = sql.SQL("") if include_inactive else sql.SQL("AND is_active = TRUE ")
    query = sql.SQL(
        "SELECT id, stream_id, work_type, title, moodle_assignment_id, max_grade, "
        "sort_order, is_active, created_at "
        "FROM public.stream_assignments "
        "WHERE stream_id = %s {active}"
        "ORDER BY sort_order ASC, created_at ASC, title ASC"
    ).format(active=active_sql)
    async with conn.cursor() as cur:
        await cur.execute(query, (stream_id,))
        rows = await cur.fetchall()

    if not rows or student_id is None:
        return [_row_to_assignment(row) for row in rows]

    assignment_ids = [row["id"] for row in rows]
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT DISTINCT ON (assignment_id) assignment_id, status, grade "
            "FROM public.defense_bookings "
            "WHERE student_id = %s AND assignment_id = ANY(%s) AND status <> 'cancelled' "
            "ORDER BY assignment_id, "
            "CASE status "
            "  WHEN 'completed' THEN 1 "
            "  WHEN 'active' THEN 2 "
            "  WHEN 'failed' THEN 3 "
            "  ELSE 4 "
            "END ASC, "
            "updated_at DESC",
            (student_id, assignment_ids),
        )
        booking_rows = await cur.fetchall()

    bookings_by_assignment: dict[UUID, dict[str, Any]] = {
        row["assignment_id"]: row for row in booking_rows
    }
    result: list[StreamAssignmentResponse] = []
    for row in rows:
        booking = bookings_by_assignment.get(row["id"])
        if booking is None:
            result.append(_row_to_assignment(row, my_status="none", my_grade=None))
        else:
            grade_val = float(booking["grade"]) if booking["grade"] is not None else None
            result.append(
                _row_to_assignment(row, my_status=booking["status"], my_grade=grade_val)
            )
    return result


async def get_assignment_by_id(
    conn: AsyncConnection[dict[str, Any]],
    assignment_id: UUID,
) -> StreamAssignmentResponse | None:
    """Fetch a single assignment by ID."""
    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, stream_id, work_type, title, moodle_assignment_id, max_grade, "
            "sort_order, is_active, created_at "
            "FROM public.stream_assignments "
            "WHERE id = %s",
            (assignment_id,),
        )
        row = await cur.fetchone()
    return _row_to_assignment(row) if row is not None else None


async def create_assignment(
    conn: AsyncConnection[dict[str, Any]],
    stream_id: UUID,
    *,
    work_type: str,
    title: str,
    moodle_assignment_id: int | None,
    max_grade: float,
    sort_order: int,
    is_active: bool,
) -> StreamAssignmentResponse:
    """Insert a new stream assignment."""
    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO public.stream_assignments "
            "(stream_id, work_type, title, moodle_assignment_id, max_grade, sort_order, is_active) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s) "
            "RETURNING id, stream_id, work_type, title, moodle_assignment_id, max_grade, "
            "sort_order, is_active, created_at",
            (stream_id, work_type, title, moodle_assignment_id, max_grade, sort_order, is_active),
        )
        row = await cur.fetchone()
    assert row is not None
    return _row_to_assignment(row)


async def update_assignment(
    conn: AsyncConnection[dict[str, Any]],
    assignment_id: UUID,
    updates: dict[str, Any],
) -> StreamAssignmentResponse | None:
    """Update explicit fields on a stream assignment."""
    allowed = {
        "work_type",
        "title",
        "moodle_assignment_id",
        "max_grade",
        "sort_order",
        "is_active",
    }
    filtered = {k: v for k, v in updates.items() if k in allowed}
    if not filtered:
        return await get_assignment_by_id(conn, assignment_id)

    set_clauses = sql.SQL(", ").join(
        sql.SQL("{} = %s").format(sql.Identifier(col)) for col in filtered
    )
    params = [*filtered.values(), assignment_id]
    query = sql.SQL(
        "UPDATE public.stream_assignments SET {sets} "
        "WHERE id = %s "
        "RETURNING id, stream_id, work_type, title, moodle_assignment_id, max_grade, "
        "sort_order, is_active, created_at"
    ).format(sets=set_clauses)
    async with conn.cursor() as cur:
        await cur.execute(query, tuple(params))
        row = await cur.fetchone()
    return _row_to_assignment(row) if row is not None else None


async def delete_assignment(conn: AsyncConnection[dict[str, Any]], assignment_id: UUID) -> bool:
    """Physically delete a stream assignment. Raises ForeignKeyViolation if referenced."""
    async with conn.cursor() as cur:
        await cur.execute(
            "DELETE FROM public.stream_assignments WHERE id = %s RETURNING id",
            (assignment_id,),
        )
        row = await cur.fetchone()
    return row is not None
