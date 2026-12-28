"""Real PostgreSQL concurrency integration tests for defenses (run with TEST_DATABASE_URL)."""

import asyncio
import os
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


async def test_postgres_concurrency_race_swap_and_deadlock_free_transfer() -> None:
    """Verify FOR UPDATE serialization, duplicate guard, swap, and deadlock-free transfers."""
    db_url = _get_test_db_url()
    # prepare_threshold=None mirrors Supabase PgBouncer Transaction Pooler (:6543)
    pool = AsyncConnectionPool(
        conninfo=db_url,
        min_size=2,
        max_size=20,
        open=False,
        kwargs={"row_factory": dict_row, "prepare_threshold": None},
    )
    await pool.open()
    # 30 racing students + 1 reserved student so Step 2 always has a clean assignment
    world = await _seed_world(pool, num_students=31, max_tickets=10)
    try:
        race_students = world["student_ids"][:-1]
        solo_student = world["student_ids"][-1]

        # 1. 30 concurrent students race for 10 tickets -> exact positions 1..10, 20 rejected
        async def _book_once(sid: UUID) -> Any:
            async with pool.connection() as conn:
                try:
                    return await bookings_service.book_tickets_for_student(
                        conn,
                        _student_user(sid, world["group_id"]),
                        world["session_a_id"],
                        StudentBookingCreateRequest(assignment_ids=[world["assignment_id"]]),
                    )
                except AppError as exc:
                    return exc

        results = await asyncio.gather(*[_book_once(sid) for sid in race_students])
        successes = [r[0] for r in results if isinstance(r, list)]
        errors = [r for r in results if isinstance(r, AppError)]
        assert len(successes) == 10
        assert sorted(t.queue_position for t in successes) == list(range(1, 11))
        assert len(errors) == 20
        assert all(e.code == ErrorCode.NOT_ENOUGH_TICKETS for e in errors)

        # 2. Reserved student fires 10 concurrent bookings for the same assignment -> 1 wins
        async def _book_solo() -> Any:
            async with pool.connection() as conn:
                try:
                    return await bookings_service.book_tickets_for_student(
                        conn,
                        _student_user(solo_student, world["group_id"]),
                        world["session_b_id"],
                        StudentBookingCreateRequest(assignment_ids=[world["assignment_id"]]),
                    )
                except AppError as exc:
                    return exc

        solo_results = await asyncio.gather(*[_book_solo() for _ in range(10)])
        solo_ok = [r[0] for r in solo_results if isinstance(r, list)]
        solo_err = [r for r in solo_results if isinstance(r, AppError)]
        assert len(solo_ok) == 1
        assert len(solo_err) == 9
        assert all(e.code == ErrorCode.ASSIGNMENT_ALREADY_BOOKED for e in solo_err)

        # 3. Swap positions #1 and #2 in Session A via temp slot (zero constraint violations)
        teacher = _teacher_user(world["teacher_id"])
        by_pos = {t.queue_position: t for t in successes}
        t1, t2 = by_pos[1], by_pos[2]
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

        # 4. Free one slot in Session A so simultaneous A->B and B->A transfers both have room
        async with pool.connection() as conn:
            await bookings_service.cancel_booking(conn, teacher, by_pos[10].id)

        # Simultaneous A->B and B->A transfers complete without deadlock
        async def _transfer(bid: UUID, dst: UUID) -> Any:
            async with pool.connection() as conn:
                return await bookings_service.transfer_booking(
                    conn,
                    teacher,
                    bid,
                    BookingTransferRequest(target_session_id=dst),
                )

        tr_a, tr_b = await asyncio.gather(
            _transfer(t1.id, world["session_b_id"]),
            _transfer(solo_ok[0].id, world["session_a_id"]),
        )
        assert tr_a.session_id == world["session_b_id"]
        assert tr_b.session_id == world["session_a_id"]
    finally:
        await _cleanup_world(pool, world)
        await pool.close()
