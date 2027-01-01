"""Real PostgreSQL concurrency integration tests for defenses (run with TEST_DATABASE_URL)."""

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.infra.auth import CurrentUser
from app.infra.errors import AppError, ErrorCode
from app.modules.defenses.schemas import (
    BookingReorderRequest,
    BookingTransferRequest,
    StudentBookingCreateRequest,
)
from app.modules.defenses.services import bookings as bookings_service

pytestmark = pytest.mark.postgres


def _get_test_db_url() -> str:
    url = os.getenv("TEST_DATABASE_URL", "").strip()
    if not url:
        pytest.skip("TEST_DATABASE_URL is not set; skipping real PostgreSQL concurrency tests.")
    return url


async def _seed_world(
    pool: AsyncConnectionPool[Any],
    *,
    num_students: int,
    max_tickets: int = 10,
) -> dict[str, Any]:
    run_tag = uuid4().hex[:8]
    teacher_id = uuid4()
    stream_id = uuid4()
    group_id = uuid4()
    assignment_id = uuid4()
    session_a_id = uuid4()
    session_b_id = uuid4()
    student_ids = [uuid4() for _ in range(num_students)]

    starts_at = datetime.now(UTC) + timedelta(hours=4)
    ends_at = starts_at + timedelta(hours=3)

    async with pool.connection() as conn:
        async with conn.transaction():
            async with conn.cursor() as cur:
                all_users = [
                    (teacher_id, f"teacher-{run_tag}@kse.org.ua"),
                    *[(sid, f"s{i}-{run_tag}@kse.org.ua") for i, sid in enumerate(student_ids)],
                ]
                for uid, email in all_users:
                    await cur.execute(
                        "INSERT INTO auth.users (id, email, raw_user_meta_data) "
                        "VALUES (%s, %s, '{}'::jsonb)",
                        (uid, email),
                    )
                await cur.execute(
                    "UPDATE public.profiles SET role = 'teacher', full_name = 'Prof Test' "
                    "WHERE id = %s",
                    (teacher_id,),
                )
                await cur.execute(
                    "INSERT INTO public.streams (id, code, name, academic_term) "
                    "VALUES (%s, %s, %s, '2026-fall')",
                    (stream_id, f"TEST-{run_tag}", f"Test Stream {run_tag}"),
                )
                await cur.execute(
                    "INSERT INTO public.groups (id, stream_id, name, is_active) "
                    "VALUES (%s, %s, 'G1', TRUE)",
                    (group_id, stream_id),
                )
                await cur.execute(
                    "INSERT INTO public.teacher_groups (teacher_id, group_id) VALUES (%s, %s)",
                    (teacher_id, group_id),
                )
                await cur.execute(
                    "UPDATE public.profiles SET group_id = %s WHERE id = ANY(%s)",
                    (group_id, student_ids),
                )
                await cur.execute(
                    "INSERT INTO public.stream_assignments "
                    "(id, stream_id, work_type, title, max_grade, sort_order, is_active) "
                    "VALUES (%s, %s, 'Assignment', 'HW1', 100, 1, TRUE)",
                    (assignment_id, stream_id),
                )
                for sid, title, status in (
                    (session_a_id, "Session A", "open"),
                    (session_b_id, "Session B", "open"),
                ):
                    await cur.execute(
                        "INSERT INTO public.defense_sessions "
                        "(id, teacher_id, stream_id, title, starts_at, ends_at, "
                        " avg_duration_min, max_tickets, max_tickets_per_student, status) "
                        "VALUES (%s, %s, %s, %s, %s, %s, 10, %s, 2, %s)",
                        (
                            sid,
                            teacher_id,
                            stream_id,
                            title,
                            starts_at,
                            ends_at,
                            max_tickets,
                            status,
                        ),
                    )
                    await cur.execute(
                        "INSERT INTO public.defense_session_groups (session_id, group_id) "
                        "VALUES (%s, %s)",
                        (sid, group_id),
                    )

    return {
        "teacher_id": teacher_id,
        "stream_id": stream_id,
        "group_id": group_id,
        "assignment_id": assignment_id,
        "session_a_id": session_a_id,
        "session_b_id": session_b_id,
        "student_ids": student_ids,
        "all_user_ids": [teacher_id, *student_ids],
    }


async def _cleanup_world(pool: AsyncConnectionPool[Any], world: dict[str, Any]) -> None:
    async with pool.connection() as conn:
        async with conn.transaction():
            async with conn.cursor() as cur:
                await cur.execute(
                    "DELETE FROM public.defense_sessions WHERE stream_id = %s",
                    (world["stream_id"],),
                )
                await cur.execute(
                    "DELETE FROM public.stream_assignments WHERE stream_id = %s",
                    (world["stream_id"],),
                )
                await cur.execute(
                    "DELETE FROM public.groups WHERE stream_id = %s",
                    (world["stream_id"],),
                )
                await cur.execute(
                    "DELETE FROM public.streams WHERE id = %s",
                    (world["stream_id"],),
                )
                await cur.execute(
                    "DELETE FROM auth.users WHERE id = ANY(%s)",
                    (world["all_user_ids"],),
                )


def _student_user(uid: UUID, group_id: UUID) -> CurrentUser:
    return CurrentUser(
        id=uid,
        email=f"{uid}@kse.org.ua",
        full_name="Student",
        avatar_url=None,
        role="student",
        group_id=group_id,
    )


def _teacher_user(uid: UUID) -> CurrentUser:
    return CurrentUser(
        id=uid,
        email=f"{uid}@kse.org.ua",
        full_name="Teacher",
        avatar_url=None,
        role="teacher",
        group_id=None,
    )


@asynccontextmanager
async def _postgres_world(
    *,
    num_students: int,
    max_tickets: int = 10,
) -> AsyncIterator[tuple[AsyncConnectionPool[Any], dict[str, Any]]]:
    """Open a PgBouncer-compatible pool, seed an isolated test world, and clean up reliably."""
    db_url = _get_test_db_url()
    # autocommit=True and prepare_threshold=None mirror production Supabase PgBouncer (:6543)
    pool = AsyncConnectionPool(
        conninfo=db_url,
        min_size=2,
        max_size=20,
        open=False,
        kwargs={
            "row_factory": dict_row,
            "autocommit": True,
            "prepare_threshold": None,
        },
    )
    await pool.open()
    try:
        world = await _seed_world(pool, num_students=num_students, max_tickets=max_tickets)
        try:
            yield pool, world
        finally:
            await _cleanup_world(pool, world)
    finally:
        await pool.close()


async def _book_student_ticket(
    pool: AsyncConnectionPool[Any],
    *,
    student_id: UUID,
    group_id: UUID,
    session_id: UUID,
    assignment_id: UUID,
) -> Any:
    async with pool.connection() as conn:
        try:
            return await bookings_service.book_tickets_for_student(
                conn,
                _student_user(student_id, group_id),
                session_id,
                StudentBookingCreateRequest(assignment_ids=[assignment_id]),
            )
        except AppError as exc:
            return exc


async def test_postgres_concurrent_student_booking_race() -> None:
    """30 concurrent students racing for 10 tickets produce exact positions 1..10 and 20 errors."""
    async with _postgres_world(num_students=30, max_tickets=10) as (pool, world):
        results = await asyncio.gather(
            *[
                _book_student_ticket(
                    pool,
                    student_id=sid,
                    group_id=world["group_id"],
                    session_id=world["session_a_id"],
                    assignment_id=world["assignment_id"],
                )
                for sid in world["student_ids"]
            ]
        )
        successes = [r[0] for r in results if isinstance(r, list)]
        errors = [r for r in results if isinstance(r, AppError)]
        assert len(successes) == 10
        assert sorted(t.queue_position for t in successes) == list(range(1, 11))
        assert len(errors) == 20
        assert all(e.code == ErrorCode.NOT_ENOUGH_TICKETS for e in errors)


async def test_postgres_duplicate_assignment_booking_race() -> None:
    """1 student firing 10 concurrent bookings for the same assignment: 1 win, 9 conflicts."""
    async with _postgres_world(num_students=1, max_tickets=10) as (pool, world):
        student_id = world["student_ids"][0]
        results = await asyncio.gather(
            *[
                _book_student_ticket(
                    pool,
                    student_id=student_id,
                    group_id=world["group_id"],
                    session_id=world["session_b_id"],
                    assignment_id=world["assignment_id"],
                )
                for _ in range(10)
            ]
        )
        wins = [r[0] for r in results if isinstance(r, list)]
        errors = [r for r in results if isinstance(r, AppError)]
        assert len(wins) == 1
        assert len(errors) == 9
        assert all(e.code == ErrorCode.ASSIGNMENT_ALREADY_BOOKED for e in errors)


async def test_postgres_reorder_swap_no_constraint_violation() -> None:
    """Swapping queue positions #1 and #2 completes cleanly without unique-index violation."""
    async with _postgres_world(num_students=2, max_tickets=10) as (pool, world):
        s1, s2 = world["student_ids"]
        t1_res = await _book_student_ticket(
            pool,
            student_id=s1,
            group_id=world["group_id"],
            session_id=world["session_a_id"],
            assignment_id=world["assignment_id"],
        )
        t2_res = await _book_student_ticket(
            pool,
            student_id=s2,
            group_id=world["group_id"],
            session_id=world["session_a_id"],
            assignment_id=world["assignment_id"],
        )
        assert isinstance(t1_res, list) and isinstance(t2_res, list)
        t1, t2 = t1_res[0], t2_res[0]
        assert (t1.queue_position, t2.queue_position) == (1, 2)

        teacher = _teacher_user(world["teacher_id"])
        async with pool.connection() as conn:
            table = await bookings_service.reorder_booking(
                conn,
                teacher,
                world["session_a_id"],
                BookingReorderRequest(booking_id=t1.id, target_position=2),
            )
        pos_after = {r.id: r.queue_position for r in table.rows}
        assert pos_after[t1.id] == 2
        assert pos_after[t2.id] == 1


async def test_postgres_bidirectional_transfers_deadlock_free() -> None:
    """Simultaneous A->B and B->A transfers complete without PostgreSQL deadlocks."""
    async with _postgres_world(num_students=2, max_tickets=10) as (pool, world):
        s_a, s_b = world["student_ids"]
        b_a_res = await _book_student_ticket(
            pool,
            student_id=s_a,
            group_id=world["group_id"],
            session_id=world["session_a_id"],
            assignment_id=world["assignment_id"],
        )
        b_b_res = await _book_student_ticket(
            pool,
            student_id=s_b,
            group_id=world["group_id"],
            session_id=world["session_b_id"],
            assignment_id=world["assignment_id"],
        )
        assert isinstance(b_a_res, list) and isinstance(b_b_res, list)
        booking_a, booking_b = b_a_res[0], b_b_res[0]
        teacher = _teacher_user(world["teacher_id"])

        async def _transfer(bid: UUID, dst: UUID) -> Any:
            async with pool.connection() as conn:
                return await bookings_service.transfer_booking(
                    conn,
                    teacher,
                    bid,
                    BookingTransferRequest(target_session_id=dst),
                )

        tr_a, tr_b = await asyncio.gather(
            _transfer(booking_a.id, world["session_b_id"]),
            _transfer(booking_b.id, world["session_a_id"]),
        )
        assert tr_a.session_id == world["session_b_id"]
        assert tr_b.session_id == world["session_a_id"]
