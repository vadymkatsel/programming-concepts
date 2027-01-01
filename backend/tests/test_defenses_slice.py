"""Unit and API tests for the defenses vertical slice (P0-07 & P0-08)."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from conftest import FakeAsyncConnection, FakeCursor, make_settings, make_user, parse_update_sets
from fastapi.testclient import TestClient

from app.infra.auth import get_current_user
from app.infra.db import get_db_conn
from app.infra.errors import ErrorCode
from app.main import create_app

_FakeCursor = FakeCursor
_FakeAsyncConnection = FakeAsyncConnection
_make_settings = make_settings
_make_user = make_user


def _session_row(
    *,
    session_id: UUID | None = None,
    teacher_id: UUID | None = None,
    stream_id: UUID | None = None,
    status: str = "open",
    starts_at: datetime | None = None,
    ends_at: datetime | None = None,
    avg_duration_min: int = 10,
    max_tickets: int = 12,
    max_tickets_per_student: int = 2,
    occupied_count: int = 0,
) -> dict[str, Any]:
    now = datetime.now(UTC)
    s_at = starts_at or (now + timedelta(hours=2))
    e_at = ends_at or (s_at + timedelta(hours=2))
    return {
        "id": session_id or uuid4(),
        "teacher_id": teacher_id or uuid4(),
        "teacher_name": "Вадим Кацель",
        "stream_id": stream_id or uuid4(),
        "stream_code": "BE-2026F",
        "stream_name": "BE Fall 2026",
        "title": "Захист №1",
        "description": "Підготуйте IDE",
        "location_or_link": "https://zoom.us/j/123",
        "starts_at": s_at,
        "ends_at": e_at,
        "avg_duration_min": avg_duration_min,
        "max_tickets": max_tickets,
        "max_tickets_per_student": max_tickets_per_student,
        "status": status,
        "occupied_count": occupied_count,
    }


def _booking_detail_row(
    *,
    booking_id: UUID,
    session_id: UUID,
    teacher_id: UUID,
    stream_id: UUID,
    student_id: UUID,
    assignment_id: UUID,
    queue_position: int = 3,
    status: str = "active",
    session_status: str = "open",
    starts_at: datetime | None = None,
    ends_at: datetime | None = None,
) -> dict[str, Any]:
    now = datetime.now(UTC)
    s_at = starts_at or (now + timedelta(hours=2))
    e_at = ends_at or (s_at + timedelta(hours=2))
    return {
        "id": booking_id,
        "session_id": session_id,
        "student_id": student_id,
        "assignment_id": assignment_id,
        "queue_position": queue_position,
        "status": status,
        "grade": None,
        "graded_at": None,
        "teacher_note": "",
        "created_at": now,
        "updated_at": now,
        "session_teacher_id": teacher_id,
        "session_stream_id": stream_id,
        "session_status": session_status,
        "session_starts_at": s_at,
        "session_ends_at": e_at,
        "session_avg_duration_min": 10,
        "session_max_tickets": 12,
        "student_name": "Олена Коваленко",
        "student_email": "o.kovalenko@kse.org.ua",
        "group_id": uuid4(),
        "group_name": "BE-1",
        "work_type": "Assignment",
        "assignment_title": "Практична №1",
        "max_grade": 100.0,
    }


def test_rbac_matrix_defenses_endpoints() -> None:
    """Students cannot access staff routes; teachers cannot book or view foreign sessions."""
    app = create_app(settings=_make_settings())
    session_id = uuid4()
    other_teacher_id = uuid4()

    # 1. Student blocked from staff CRUD & table
    student = _make_user("student", group_id=uuid4())
    app.dependency_overrides[get_current_user] = lambda: student
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        assert client.get(f"/api/v1/defenses/sessions/{session_id}/table").status_code == 403
        assert (
            client.post(
                "/api/v1/defenses/sessions",
                json={
                    "stream_id": str(uuid4()),
                    "group_ids": [str(uuid4())],
                    "title": "Nope",
                    "starts_at": "2027-01-10T10:00:00Z",
                    "ends_at": "2027-01-10T12:00:00Z",
                    "avg_duration_min": 10,
                    "max_tickets": 10,
                },
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/v1/defenses/sessions/{session_id}/bookings/manual",
                json={"student_id": str(uuid4()), "assignment_id": str(uuid4())},
            ).status_code
            == 403
        )

    # 2. Teacher blocked from student self-booking and from another teacher's table
    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        assert (
            client.post(
                f"/api/v1/defenses/sessions/{session_id}/bookings",
                json={"assignment_ids": [str(uuid4())]},
            ).status_code
            == 403
        )

    foreign_session = _session_row(session_id=session_id, teacher_id=other_teacher_id)
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            foreign_session,  # get_session_by_id
            [],  # _load_groups_for_sessions
        ]
    )
    with TestClient(app) as client:
        assert client.get(f"/api/v1/defenses/sessions/{session_id}/table").status_code == 403


def test_student_sessions_list_preserves_lottery_privacy() -> None:
    """Student GET /sessions returns only available_tickets_count and own my_bookings."""
    app = create_app(settings=_make_settings())
    student_id = uuid4()
    group_id = uuid4()
    session_id = uuid4()
    assignment_id = uuid4()
    starts_at = datetime(2027, 1, 15, 12, 0, tzinfo=UTC)

    student = _make_user("student", user_id=student_id, group_id=group_id)
    app.dependency_overrides[get_current_user] = lambda: student

    s_row = _session_row(
        session_id=session_id,
        starts_at=starts_at,
        avg_duration_min=10,
        max_tickets=12,
        occupied_count=8,
    )
    own_booking = {
        "id": uuid4(),
        "session_id": session_id,
        "queue_position": 3,
        "status": "active",
        "grade": None,
        "assignment_id": assignment_id,
        "work_type": "Assignment",
        "assignment_title": "Практична №2",
        "max_grade": 100.0,
    }
    conn = _FakeAsyncConnection(
        [
            [s_row],  # list_sessions_for_student
            [
                {
                    "session_id": session_id,
                    "id": group_id,
                    "name": "BE-1",
                    "stream_code": "BE-2026F",
                }
            ],  # _load_groups_for_sessions
            [own_booking],  # list_student_bookings_for_sessions
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.get("/api/v1/defenses/sessions")

    assert res.status_code == 200
    payload = res.json()
    assert len(payload["sessions"]) == 1
    item = payload["sessions"][0]
    assert item["available_tickets_count"] == 4
    assert item["occupied_tickets_count"] == 8
    assert len(item["my_bookings"]) == 1
    assert item["my_bookings"][0]["queue_position"] == 3
    assert item["my_bookings"][0]["estimated_start_at"] == "2027-01-15T12:20:00Z"
    assert "rows" not in item
    assert "student_email" not in res.text


def test_student_booking_allocates_lowest_slots_and_enforces_limits() -> None:
    """Booking allocates K lowest free slots atomically and rejects limit/duplicate errors."""
    app = create_app(settings=_make_settings())
    student_id = uuid4()
    group_id = uuid4()
    stream_id = uuid4()
    session_id = uuid4()
    a1, a2 = uuid4(), uuid4()
    starts_at = datetime.now(UTC) + timedelta(hours=3)
    ends_at = starts_at + timedelta(hours=2)

    student = _make_user("student", user_id=student_id, group_id=group_id)
    app.dependency_overrides[get_current_user] = lambda: student

    locked_session = {
        "id": session_id,
        "teacher_id": uuid4(),
        "stream_id": stream_id,
        "title": "Захист",
        "description": "",
        "location_or_link": "",
        "starts_at": starts_at,
        "ends_at": ends_at,
        "avg_duration_min": 15,
        "max_tickets": 10,
        "max_tickets_per_student": 2,
        "status": "open",
    }
    assignments = [
        {"id": a1, "work_type": "Assignment", "title": "HW1", "max_grade": 100, "is_active": True},
        {"id": a2, "work_type": "Assignment", "title": "HW2", "max_grade": 100, "is_active": True},
    ]

    conn = _FakeAsyncConnection(
        [
            locked_session,  # lock_session_for_update
            {"ok": True},  # is_group_linked_to_session
            {"id": stream_id, "is_archived": False},  # get_stream_info
            assignments,  # fetch_stream_assignments
            {"cnt": 0},  # count_student_session_bookings
            [],  # find_student_blocking_assignments
            [{"pos": 2}, {"pos": 4}],  # find_lowest_free_positions
            {
                "id": uuid4(),
                "session_id": session_id,
                "student_id": student_id,
                "assignment_id": a1,
                "queue_position": 2,
                "status": "active",
                "grade": None,
                "graded_at": None,
                "teacher_note": "",
                "created_at": starts_at,
                "updated_at": starts_at,
            },
            {
                "id": uuid4(),
                "session_id": session_id,
                "student_id": student_id,
                "assignment_id": a2,
                "queue_position": 4,
                "status": "active",
                "grade": None,
                "graded_at": None,
                "teacher_note": "",
                "created_at": starts_at,
                "updated_at": starts_at,
            },
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/defenses/sessions/{session_id}/bookings",
            json={"assignment_ids": [str(a1), str(a2)]},
        )

    assert res.status_code == 201
    tickets = res.json()["tickets"]
    assert [t["queue_position"] for t in tickets] == [2, 4]
    assert conn.tx_entries == 1
    assert any("FOR UPDATE" in q for q, _ in conn.tx_writes)
    insert_calls = [
        p for q, p in conn.tx_writes if "INSERT INTO public.defense_bookings" in q
    ]
    assert insert_calls == [
        (session_id, student_id, a1, 2, ""),
        (session_id, student_id, a2, 4, ""),
    ]

    # Duplicate completed assignment -> 409 ASSIGNMENT_ALREADY_COMPLETED
    conn_dup = _FakeAsyncConnection(
        [
            locked_session,
            {"ok": True},
            {"id": stream_id, "is_archived": False},
            [assignments[0]],
            {"cnt": 0},
            [{"assignment_id": a1, "status": "completed"}],
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_dup
    with TestClient(app) as client:
        res_dup = client.post(
            f"/api/v1/defenses/sessions/{session_id}/bookings",
            json={"assignment_ids": [str(a1)]},
        )
    assert res_dup.status_code == 409
    assert res_dup.json()["error"]["code"] == ErrorCode.ASSIGNMENT_ALREADY_COMPLETED

    # Exceeding per-student limit -> 409 STUDENT_SESSION_LIMIT_EXCEEDED
    conn_lim = _FakeAsyncConnection(
        [
            locked_session,
            {"ok": True},
            {"id": stream_id, "is_archived": False},
            [assignments[0]],
            {"cnt": 2},
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_lim
    with TestClient(app) as client:
        res_lim = client.post(
            f"/api/v1/defenses/sessions/{session_id}/bookings",
            json={"assignment_ids": [str(a1)]},
        )
    assert res_lim.status_code == 409
    assert res_lim.json()["error"]["code"] == ErrorCode.STUDENT_SESSION_LIMIT_EXCEEDED


def test_booking_and_cancel_time_windows() -> None:
    """Student can book until ends_at and cancel only before starts_at; staff anytime."""
    app = create_app(settings=_make_settings())
    now = datetime.now(UTC)
    student_id = uuid4()
    teacher_id = uuid4()
    group_id = uuid4()
    session_id = uuid4()
    booking_id = uuid4()

    student = _make_user("student", user_id=student_id, group_id=group_id)
    app.dependency_overrides[get_current_user] = lambda: student

    # Expired session -> cannot book
    expired_session = {
        "id": session_id,
        "teacher_id": teacher_id,
        "stream_id": uuid4(),
        "title": "Past",
        "description": "",
        "location_or_link": "",
        "starts_at": now - timedelta(hours=3),
        "ends_at": now - timedelta(hours=1),
        "avg_duration_min": 10,
        "max_tickets": 10,
        "max_tickets_per_student": 2,
        "status": "open",
    }
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([expired_session])
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/defenses/sessions/{session_id}/bookings",
            json={"assignment_ids": [str(uuid4())]},
        )
    assert res.status_code == 409
    assert res.json()["error"]["code"] == ErrorCode.SESSION_NOT_OPEN

    # Already started -> student cannot self-cancel
    started_booking = _booking_detail_row(
        booking_id=booking_id,
        session_id=session_id,
        teacher_id=teacher_id,
        stream_id=uuid4(),
        student_id=student_id,
        assignment_id=uuid4(),
        starts_at=now - timedelta(minutes=10),
        ends_at=now + timedelta(hours=1),
    )
    locked_started_session = {
        "id": session_id,
        "teacher_id": teacher_id,
        "status": "open",
        "starts_at": started_booking["session_starts_at"],
    }
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            started_booking,  # get_booking_detail
            locked_started_session,  # lock_session_for_update
            started_booking,  # get_booking_detail (re-fetch under lock)
        ]
    )
    with TestClient(app) as client:
        res_cancel = client.delete(f"/api/v1/defenses/bookings/{booking_id}")
    assert res_cancel.status_code == 409
    assert res_cancel.json()["error"]["code"] == ErrorCode.SESSION_NOT_OPEN

    # Session author teacher CAN cancel even after starts_at
    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            started_booking,  # get_booking_detail
            locked_started_session,  # lock_session_for_update
            started_booking,  # get_booking_detail (re-fetch under lock)
            {"id": booking_id},  # cancel_booking
        ]
    )
    with TestClient(app) as client:
        res_teacher_cancel = client.delete(f"/api/v1/defenses/bookings/{booking_id}")
    assert res_teacher_cancel.status_code == 204


def test_patch_booking_grade_auto_completes_active_ticket() -> None:
    """Setting grade on an active ticket without explicit status auto-transitions to completed."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    booking_id = uuid4()
    student_id = uuid4()
    assignment_id = uuid4()
    stream_id = uuid4()

    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    before = _booking_detail_row(
        booking_id=booking_id,
        session_id=session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        student_id=student_id,
        assignment_id=assignment_id,
        status="active",
    )
    after = {**before, "status": "completed", "grade": 95.0, "graded_at": datetime.now(UTC)}
    conn = _FakeAsyncConnection(
        [
            before,  # get_booking_detail
            {"id": session_id, "teacher_id": teacher_id},  # lock_session_for_update
            before,  # get_booking_detail (re-fetch under lock)
            {"id": booking_id},  # update_booking
            after,  # get_booking_detail (refreshed)
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.patch(
            f"/api/v1/defenses/bookings/{booking_id}",
            json={"grade": 95},
        )

    assert res.status_code == 200
    assert res.json()["status"] == "completed"
    assert res.json()["grade"] == 95.0
    assert conn.tx_entries == 1
    update_queries = [
        (q, p) for q, p in conn.tx_writes if "UPDATE public.defense_bookings" in q
    ]
    assert len(update_queries) == 1
    upd_sql, upd_params = update_queries[0]
    upd_sets = parse_update_sets(upd_sql, upd_params)
    assert upd_sets["grade"] == 95.0
    assert upd_sets["status"] == "completed"
    assert isinstance(upd_sets["graded_at"], datetime)
    assert upd_params[-1] == booking_id


def test_clearing_grade_reverts_completed_booking_to_active() -> None:
    """Clearing a previously set grade reverts completed -> active and clears graded_at."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    stream_id = uuid4()
    student_id = uuid4()
    assignment_id = uuid4()
    booking_id = uuid4()

    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    # 1. Completed booking WITH grade=90 -> PATCH {grade: null} reverts to active & graded_at=None
    before_graded = {
        **_booking_detail_row(
            booking_id=booking_id,
            session_id=session_id,
            teacher_id=teacher_id,
            stream_id=stream_id,
            student_id=student_id,
            assignment_id=assignment_id,
            status="completed",
        ),
        "grade": 90.0,
        "graded_at": datetime.now(UTC),
    }
    after_cleared = {**before_graded, "status": "active", "grade": None, "graded_at": None}
    conn_revert = _FakeAsyncConnection(
        [
            before_graded,
            {"id": session_id, "teacher_id": teacher_id},
            before_graded,
            {"id": booking_id},
            after_cleared,
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_revert
    with TestClient(app) as client:
        res_revert = client.patch(
            f"/api/v1/defenses/bookings/{booking_id}",
            json={"grade": None},
        )
    assert res_revert.status_code == 200
    assert res_revert.json()["status"] == "active"
    assert res_revert.json()["grade"] is None
    assert conn_revert.tx_entries == 1
    update_sql, update_params = next(
        (q, p) for q, p in conn_revert.tx_writes if "UPDATE public.defense_bookings" in q
    )
    revert_sets = parse_update_sets(update_sql, update_params)
    assert revert_sets["grade"] is None
    assert revert_sets["status"] == "active"
    assert revert_sets["graded_at"] is None
    assert update_params[-1] == booking_id

    # 2. Explicit {status: "completed", grade: null} preserves completed (no grade required)
    before_active = _booking_detail_row(
        booking_id=booking_id,
        session_id=session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        student_id=student_id,
        assignment_id=assignment_id,
        status="active",
    )
    after_completed_no_grade = {**before_active, "status": "completed", "grade": None}
    conn_explicit = _FakeAsyncConnection(
        [
            before_active,
            {"id": session_id, "teacher_id": teacher_id},
            before_active,
            {"id": booking_id},
            after_completed_no_grade,
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_explicit
    with TestClient(app) as client:
        res_explicit = client.patch(
            f"/api/v1/defenses/bookings/{booking_id}",
            json={"status": "completed", "grade": None},
        )
    assert res_explicit.status_code == 200
    assert res_explicit.json()["status"] == "completed"
    assert conn_explicit.tx_entries == 1
    exp_sql, exp_params = next(
        (q, p) for q, p in conn_explicit.tx_writes if "UPDATE public.defense_bookings" in q
    )
    exp_sets = parse_update_sets(exp_sql, exp_params)
    assert exp_sets["status"] == "completed"
    assert exp_sets["grade"] is None
    assert exp_sets["graded_at"] is None
    assert exp_params[-1] == booking_id


def test_manual_transfer_and_reorder_swap() -> None:
    """Staff can manually add beyond per-student limit, transfer atomically, and swap slots."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    stream_id = uuid4()
    src_session_id = uuid4()
    dst_session_id = uuid4()
    student_id = uuid4()
    assignment_id = uuid4()
    b1_id, b2_id = uuid4(), uuid4()

    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    # 1. Manual add into full session -> 409 NOT_ENOUGH_TICKETS
    full_session = {
        "id": src_session_id,
        "teacher_id": teacher_id,
        "stream_id": stream_id,
        "max_tickets": 5,
        "max_tickets_per_student": 1,
        "status": "open",
    }
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            {"id": student_id, "role": "student", "stream_id": stream_id, "group_is_active": True},
            full_session,
            [
                {
                    "id": assignment_id,
                    "work_type": "Assignment",
                    "title": "HW1",
                    "max_grade": 100,
                    "is_active": True,
                }
            ],
            [],  # no blocking
            [],  # no free positions left in 1..5
        ]
    )
    with TestClient(app) as client:
        full_res = client.post(
            f"/api/v1/defenses/sessions/{src_session_id}/bookings/manual",
            json={"student_id": str(student_id), "assignment_id": str(assignment_id)},
        )
    assert full_res.status_code == 409
    assert full_res.json()["error"]["code"] == ErrorCode.NOT_ENOUGH_TICKETS

    # 2. Transfer into draft session locks both sessions sorted by ID and cancels before inserting
    src_booking = _booking_detail_row(
        booking_id=b1_id,
        session_id=src_session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        student_id=student_id,
        assignment_id=assignment_id,
        queue_position=5,
        status="active",
    )
    new_booking_id = uuid4()
    dst_booking = _booking_detail_row(
        booking_id=new_booking_id,
        session_id=dst_session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        student_id=student_id,
        assignment_id=assignment_id,
        queue_position=1,
        status="active",
        session_status="draft",
    )
    conn_transfer = _FakeAsyncConnection(
        [
            src_booking,  # get_booking_detail
            [
                {
                    "id": src_session_id,
                    "teacher_id": teacher_id,
                    "stream_id": stream_id,
                    "status": "open",
                    "max_tickets": 10,
                },
                {
                    "id": dst_session_id,
                    "teacher_id": teacher_id,
                    "stream_id": stream_id,
                    "status": "draft",
                    "max_tickets": 10,
                },
            ],  # lock_sessions_for_update
            src_booking,  # get_booking_detail (re-fetch under lock)
            [{"pos": 1}],  # find_lowest_free_positions
            {"id": b1_id},  # cancel_booking (source)
            {"id": new_booking_id},  # insert_bookings (target)
            dst_booking,  # get_booking_detail (refreshed)
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_transfer
    with TestClient(app) as client:
        tr_res = client.post(
            f"/api/v1/defenses/bookings/{b1_id}/transfer",
            json={"target_session_id": str(dst_session_id)},
        )
    assert tr_res.status_code == 201
    assert tr_res.json()["session_id"] == str(dst_session_id)
    assert tr_res.json()["queue_position"] == 1
    assert conn_transfer.tx_entries == 1
    assert any("ORDER BY id ASC FOR UPDATE" in q for q, _ in conn_transfer.tx_writes)
    update_idx, cancel_params = next(
        (i, p)
        for i, (q, p) in enumerate(conn_transfer.tx_writes)
        if "SET status = 'cancelled'" in q
    )
    insert_idx, insert_params = next(
        (i, p)
        for i, (q, p) in enumerate(conn_transfer.tx_writes)
        if "INSERT INTO public.defense_bookings" in q
    )
    assert update_idx < insert_idx
    assert cancel_params == (b1_id,)
    assert insert_params == (dst_session_id, student_id, assignment_id, 1, "")

    # 3. Reorder swap uses temp_pos = max(max_tickets, max_pos) + 1 = 13
    s_row = _session_row(
        session_id=src_session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        max_tickets=12,
        occupied_count=2,
    )
    conn_swap = _FakeAsyncConnection(
        [
            {"id": src_session_id, "teacher_id": teacher_id, "max_tickets": 12},
            src_booking,  # get_booking_detail (pos=5, active)
            {"id": b2_id, "queue_position": 2, "status": "active"},  # occupant
            {"max_pos": 5},  # get_max_occupied_position
            None,  # UPDATE b1 -> temp_pos 13
            None,  # UPDATE b2 -> pos 5
            None,  # UPDATE b1 -> pos 2
            s_row,  # get_session_by_id (for table refresh)
            [],  # _load_groups_for_sessions
            [],  # list_session_table_rows
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_swap
    with TestClient(app) as client:
        sw_res = client.post(
            f"/api/v1/defenses/sessions/{src_session_id}/bookings/reorder",
            json={"booking_id": str(b1_id), "target_position": 2},
        )
    assert sw_res.status_code == 200
    assert conn_swap.tx_entries == 1
    swap_updates = [
        params
        for q, params in conn_swap.tx_writes
        if "UPDATE public.defense_bookings SET queue_position" in q
    ]
    assert swap_updates == [(13, b1_id), (5, b2_id), (2, b1_id)]

    # 4. Cannot swap with a completed booking -> 409 CONFLICT
    conn_blocked = _FakeAsyncConnection(
        [
            {"id": src_session_id, "teacher_id": teacher_id, "max_tickets": 12},
            src_booking,
            {"id": b2_id, "queue_position": 2, "status": "completed"},
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_blocked
    with TestClient(app) as client:
        blk_res = client.post(
            f"/api/v1/defenses/sessions/{src_session_id}/bookings/reorder",
            json={"booking_id": str(b1_id), "target_position": 2},
        )
    assert blk_res.status_code == 409


def test_student_cannot_cancel_completed_booking() -> None:
    """Students cannot self-cancel a completed ticket even before session starts_at."""
    app = create_app(settings=_make_settings())
    student_id = uuid4()
    teacher_id = uuid4()
    session_id = uuid4()
    booking_id = uuid4()
    starts_at = datetime.now(UTC) + timedelta(hours=3)
    student = _make_user("student", user_id=student_id, group_id=uuid4())
    app.dependency_overrides[get_current_user] = lambda: student

    completed_booking = _booking_detail_row(
        booking_id=booking_id,
        session_id=session_id,
        teacher_id=teacher_id,
        stream_id=uuid4(),
        student_id=student_id,
        assignment_id=uuid4(),
        status="completed",
        starts_at=starts_at,
    )
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            completed_booking,  # get_booking_detail
            {
                "id": session_id,
                "teacher_id": teacher_id,
                "status": "open",
                "starts_at": starts_at,
            },  # lock_session_for_update
            completed_booking,  # get_booking_detail (re-fetch under lock)
        ]
    )
    with TestClient(app) as client:
        res = client.delete(f"/api/v1/defenses/bookings/{booking_id}")
    assert res.status_code == 409
    assert res.json()["error"]["code"] == ErrorCode.CONFLICT


def test_teacher_defense_groups_scope_and_whitespace_title_rejected() -> None:
    """Teachers cannot link foreign groups; whitespace-only titles fail Pydantic with 422."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    stream_id = uuid4()
    foreign_group_id = uuid4()
    own_group_id = uuid4()
    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    # 1. Whitespace-only title -> 422
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        ws_res = client.post(
            "/api/v1/defenses/sessions",
            json={
                "stream_id": str(stream_id),
                "group_ids": [str(foreign_group_id)],
                "title": "   ",
                "starts_at": "2027-01-10T10:00:00Z",
                "ends_at": "2027-01-10T12:00:00Z",
                "avg_duration_min": 10,
                "max_tickets": 10,
            },
        )
    assert ws_res.status_code == 422

    # 2. Foreign group not in teacher_groups -> 403
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            {"id": stream_id, "is_archived": False},  # get_stream_info
            [{"id": foreign_group_id}],  # fetch_groups_in_stream
            [{"group_id": own_group_id}],  # get_accessible_group_ids("defense_groups")
        ]
    )
    with TestClient(app) as client:
        scope_res = client.post(
            "/api/v1/defenses/sessions",
            json={
                "stream_id": str(stream_id),
                "group_ids": [str(foreign_group_id)],
                "title": "Захист",
                "starts_at": "2027-01-10T10:00:00Z",
                "ends_at": "2027-01-10T12:00:00Z",
                "avg_duration_min": 10,
                "max_tickets": 10,
            },
        )
    assert scope_res.status_code == 403
    assert scope_res.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE


def test_teacher_cannot_transfer_to_foreign_session() -> None:
    """Teachers cannot transfer a ticket from their session into another teacher's session."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    other_teacher_id = uuid4()
    stream_id = uuid4()
    src_session_id = uuid4()
    dst_session_id = uuid4()
    booking_id = uuid4()

    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher
    src_booking = _booking_detail_row(
        booking_id=booking_id,
        session_id=src_session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        student_id=uuid4(),
        assignment_id=uuid4(),
        status="active",
    )
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            src_booking,  # get_booking_detail
            [
                {
                    "id": src_session_id,
                    "teacher_id": teacher_id,
                    "stream_id": stream_id,
                    "status": "open",
                    "max_tickets": 10,
                },
                {
                    "id": dst_session_id,
                    "teacher_id": other_teacher_id,
                    "stream_id": stream_id,
                    "status": "open",
                    "max_tickets": 10,
                },
            ],  # lock_sessions_for_update
        ]
    )
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/defenses/bookings/{booking_id}/transfer",
            json={"target_session_id": str(dst_session_id)},
        )
    assert res.status_code == 403
    assert res.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE


def test_superadmin_sessions_mine_filter() -> None:
    """Superadmin ?mine=true filters to own sessions; ?mine=false lists all sessions."""
    app = create_app(settings=_make_settings())
    admin_id = uuid4()
    admin = _make_user("superadmin", user_id=admin_id)
    app.dependency_overrides[get_current_user] = lambda: admin

    conn_mine = _FakeAsyncConnection([[]])
    app.dependency_overrides[get_db_conn] = lambda: conn_mine
    with TestClient(app) as client:
        res_mine = client.get("/api/v1/defenses/sessions?mine=true")
    assert res_mine.status_code == 200
    query_mine, params_mine = conn_mine.executed[0]
    assert "ds.teacher_id = %s" in query_mine
    assert params_mine == (admin_id,)

    conn_all = _FakeAsyncConnection([[]])
    app.dependency_overrides[get_db_conn] = lambda: conn_all
    with TestClient(app) as client:
        res_all = client.get("/api/v1/defenses/sessions?mine=false")
    assert res_all.status_code == 200
    query_all, params_all = conn_all.executed[0]
    assert "ds.teacher_id = %s" not in query_all
    assert params_all == ()


def test_student_sessions_query_filters_expired_open_sessions() -> None:
    """Student open-sessions SQL branch excludes expired sessions while keeping own bookings."""
    app = create_app(settings=_make_settings())
    student_id = uuid4()
    group_id = uuid4()
    student = _make_user("student", user_id=student_id, group_id=group_id)
    app.dependency_overrides[get_current_user] = lambda: student

    conn = _FakeAsyncConnection([[]])
    app.dependency_overrides[get_db_conn] = lambda: conn
    with TestClient(app) as client:
        res = client.get("/api/v1/defenses/sessions")

    assert res.status_code == 200
    query, params = conn.executed[0]
    assert "ds.status = 'open' AND ds.ends_at > now()" in query
    assert "db_own.student_id = %s" in query
    assert params == (student_id, group_id)


def test_create_session_past_window_rules() -> None:
    """Creating draft/open in the past fails with 400; closed in the past is allowed."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    stream_id = uuid4()
    group_id = uuid4()
    session_id = uuid4()
    now = datetime.now(UTC)
    past_start = now - timedelta(hours=4)
    past_end = now - timedelta(hours=2)

    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    for status in ("draft", "open"):
        app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
        with TestClient(app) as client:
            res = client.post(
                "/api/v1/defenses/sessions",
                json={
                    "stream_id": str(stream_id),
                    "group_ids": [str(group_id)],
                    "title": "Минула сесія",
                    "starts_at": past_start.isoformat(),
                    "ends_at": past_end.isoformat(),
                    "avg_duration_min": 10,
                    "max_tickets": 8,
                    "status": status,
                },
            )
        assert res.status_code == 400
        assert res.json()["error"]["message"] == (
            "Cannot create an open or draft defense session in the past."
        )

    # Retroactive closed session in the past -> 201 Created
    created_row = _session_row(
        session_id=session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        status="closed",
        starts_at=past_start,
        ends_at=past_end,
    )
    conn_closed = _FakeAsyncConnection(
        [
            {"id": stream_id, "is_archived": False},  # get_stream_info
            [{"id": group_id}],  # fetch_groups_in_stream
            [{"group_id": group_id}],  # get_accessible_group_ids("defense_groups")
            {"id": session_id},  # INSERT defense_sessions
            None,  # INSERT defense_session_groups
            created_row,  # get_session_by_id
            [{"session_id": session_id, "id": group_id, "name": "BE-1", "stream_code": "BE-2026F"}],
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_closed
    with TestClient(app) as client:
        res_closed = client.post(
            "/api/v1/defenses/sessions",
            json={
                "stream_id": str(stream_id),
                "group_ids": [str(group_id)],
                "title": "Ретроспективний захист",
                "starts_at": past_start.isoformat(),
                "ends_at": past_end.isoformat(),
                "avg_duration_min": 10,
                "max_tickets": 8,
                "status": "closed",
            },
        )
    assert res_closed.status_code == 201
    assert res_closed.json()["status"] == "closed"
    assert conn_closed.tx_entries == 1
    ins_sql, ins_params = next(
        (q, p) for q, p in conn_closed.tx_writes if "INSERT INTO public.defense_sessions" in q
    )
    assert "status" in ins_sql
    assert "closed" in ins_params


def test_update_session_past_window_rules() -> None:
    """Cannot reopen/reschedule past sessions as open/draft, but closing and editing notes work."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    stream_id = uuid4()
    session_id = uuid4()
    now = datetime.now(UTC)
    past_start = now - timedelta(hours=4)
    past_end = now - timedelta(hours=2)

    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    def _locked(
        status: str,
        starts_at: datetime = past_start,
        ends_at: datetime = past_end,
        *,
        stream_is_archived: bool = False,
    ) -> dict[str, Any]:
        return {
            "id": session_id,
            "teacher_id": teacher_id,
            "stream_id": stream_id,
            "title": "Захист",
            "description": "",
            "location_or_link": "",
            "starts_at": starts_at,
            "ends_at": ends_at,
            "avg_duration_min": 10,
            "max_tickets": 8,
            "max_tickets_per_student": 2,
            "status": status,
            "stream_is_archived": stream_is_archived,
        }

    # 1. Reopening an already-ended closed session -> 400
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([_locked("closed")])
    with TestClient(app) as client:
        res_reopen = client.patch(
            f"/api/v1/defenses/sessions/{session_id}",
            json={"status": "open"},
        )
    assert res_reopen.status_code == 400
    assert res_reopen.json()["error"]["message"] == (
        "Cannot open a defense session that has already ended."
    )

    # 2. Moving a future open session's ends_at into the past -> 400
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [_locked("open", starts_at=now + timedelta(hours=1), ends_at=now + timedelta(hours=3))]
    )
    with TestClient(app) as client:
        res_move_past = client.patch(
            f"/api/v1/defenses/sessions/{session_id}",
            json={"starts_at": past_start.isoformat(), "ends_at": past_end.isoformat()},
        )
    assert res_move_past.status_code == 400
    assert res_move_past.json()["error"]["message"] == (
        "Cannot open a defense session that has already ended."
    )

    # 3. Switching a closed past session back to draft -> 400
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([_locked("closed")])
    with TestClient(app) as client:
        res_draft = client.patch(
            f"/api/v1/defenses/sessions/{session_id}",
            json={"status": "draft"},
        )
    assert res_draft.status_code == 400
    assert res_draft.json()["error"]["message"] == (
        "Cannot schedule a draft defense session in the past."
    )

    # 4. Closing an expired open session -> 200 OK
    closed_row = _session_row(
        session_id=session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        status="closed",
        starts_at=past_start,
        ends_at=past_end,
    )
    conn_close = _FakeAsyncConnection(
        [
            _locked("open"),  # lock_session_for_update
            {"id": session_id},  # UPDATE defense_sessions
            closed_row,  # get_session_by_id
            [],  # _load_groups_for_sessions
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_close
    with TestClient(app) as client:
        res_close = client.patch(
            f"/api/v1/defenses/sessions/{session_id}",
            json={"status": "closed"},
        )
    assert res_close.status_code == 200
    assert res_close.json()["status"] == "closed"
    assert conn_close.tx_entries == 1
    close_upd = next(
        (q, p) for q, p in conn_close.tx_writes if "UPDATE public.defense_sessions" in q
    )
    assert parse_update_sets(*close_upd)["status"] == "closed"

    # 5. Updating description/title on a closed past session -> 200 OK
    updated_row = {**closed_row, "title": "Оновлена назва", "description": "Нотатка"}
    conn_note = _FakeAsyncConnection(
        [
            _locked("closed"),  # lock_session_for_update
            {"id": session_id},  # UPDATE defense_sessions
            updated_row,  # get_session_by_id
            [],  # _load_groups_for_sessions
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_note
    with TestClient(app) as client:
        res_note = client.patch(
            f"/api/v1/defenses/sessions/{session_id}",
            json={"title": "Оновлена назва", "description": "Нотатка"},
        )
    assert res_note.status_code == 200
    assert res_note.json()["title"] == "Оновлена назва"
    assert res_note.json()["description"] == "Нотатка"
    assert conn_note.tx_entries == 1
    note_upd = next(
        (q, p) for q, p in conn_note.tx_writes if "UPDATE public.defense_sessions" in q
    )
    note_sets = parse_update_sets(*note_upd)
    assert note_sets["title"] == "Оновлена назва"
    assert note_sets["description"] == "Нотатка"

    # 6. Opening a session on an archived stream -> 400
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            _locked(
                "closed",
                starts_at=now + timedelta(hours=1),
                ends_at=now + timedelta(hours=3),
                stream_is_archived=True,
            )
        ]
    )
    with TestClient(app) as client:
        res_archived = client.patch(
            f"/api/v1/defenses/sessions/{session_id}",
            json={"status": "open"},
        )
    assert res_archived.status_code == 400
    assert "archived" in res_archived.json()["error"]["message"]


def test_booking_invariants_max_grade_restore_cancelled_and_inactive_group() -> None:
    """Reject grade > max_grade, clear cancelled_at on recovery, block inactive group manual add."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    stream_id = uuid4()
    student_id = uuid4()
    assignment_id = uuid4()
    booking_id = uuid4()
    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    # 1. grade > max_grade -> 400
    active_booking = _booking_detail_row(
        booking_id=booking_id,
        session_id=session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        student_id=student_id,
        assignment_id=assignment_id,
        status="active",
    )
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            active_booking,
            {"id": session_id, "teacher_id": teacher_id},
            active_booking,
        ]
    )
    with TestClient(app) as client:
        res_over = client.patch(
            f"/api/v1/defenses/bookings/{booking_id}",
            json={"grade": 101},
        )
    assert res_over.status_code == 400
    assert "max_grade" in res_over.json()["error"]["message"]

    # 2. cancelled -> active clears cancelled_at = None
    cancelled_booking = _booking_detail_row(
        booking_id=booking_id,
        session_id=session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        student_id=student_id,
        assignment_id=assignment_id,
        status="cancelled",
    )
    restored_booking = {**cancelled_booking, "status": "active"}
    conn_restore = _FakeAsyncConnection(
        [
            cancelled_booking,
            {"id": session_id, "teacher_id": teacher_id},
            cancelled_booking,
            {"id": booking_id},
            restored_booking,
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_restore
    with TestClient(app) as client:
        res_restore = client.patch(
            f"/api/v1/defenses/bookings/{booking_id}",
            json={"status": "active"},
        )
    assert res_restore.status_code == 200
    assert res_restore.json()["status"] == "active"
    assert conn_restore.tx_entries == 1
    upd_sql, upd_params = next(
        (q, p) for q, p in conn_restore.tx_writes if "UPDATE public.defense_bookings" in q
    )
    restore_sets = parse_update_sets(upd_sql, upd_params)
    assert restore_sets["status"] == "active"
    assert restore_sets["cancelled_at"] is None

    # 3. Manual booking for student in inactive group -> 400
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            {"id": student_id, "role": "student", "stream_id": stream_id, "group_is_active": False},
            {
                "id": session_id,
                "teacher_id": teacher_id,
                "stream_id": stream_id,
                "max_tickets": 10,
                "max_tickets_per_student": 2,
                "status": "open",
            },
        ]
    )
    with TestClient(app) as client:
        res_inactive = client.post(
            f"/api/v1/defenses/sessions/{session_id}/bookings/manual",
            json={"student_id": str(student_id), "assignment_id": str(assignment_id)},
        )
    assert res_inactive.status_code == 400
    assert "active group" in res_inactive.json()["error"]["message"]


def test_restore_cancelled_booking_distinguishes_slot_occupied_conflict() -> None:
    """Restoring cancelled -> active hitting uq_occupied_queue_position returns 409 CONFLICT."""
    from types import SimpleNamespace

    from psycopg.errors import UniqueViolation

    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    stream_id = uuid4()
    student_id = uuid4()
    assignment_id = uuid4()
    booking_id = uuid4()

    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    cancelled_booking = _booking_detail_row(
        booking_id=booking_id,
        session_id=session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        student_id=student_id,
        assignment_id=assignment_id,
        status="cancelled",
    )

    class _ConflictConn(_FakeAsyncConnection):
        def __init__(self, script: list[Any], constraint_name: str) -> None:
            super().__init__(script)
            self._constraint_name = constraint_name

        @asynccontextmanager
        async def cursor(self) -> AsyncIterator[_FakeCursor]:
            base_cur = FakeCursor(self)
            constraint_name = self._constraint_name

            class _RaisingCursor:
                async def execute(self, query: Any, params: Any = None) -> None:
                    if "UPDATE public.defense_bookings" in str(query):
                        class _DiagUniqueViolation(UniqueViolation):
                            @property
                            def diag(self) -> Any:
                                return SimpleNamespace(constraint_name=constraint_name)

                        raise _DiagUniqueViolation("duplicate key value violates unique constraint")
                    await base_cur.execute(query, params)

                async def fetchone(self) -> dict[str, Any] | None:
                    return await base_cur.fetchone()

                async def fetchall(self) -> list[dict[str, Any]]:
                    return await base_cur.fetchall()

            yield _RaisingCursor()  # type: ignore[misc]

    # 1. uq_occupied_queue_position -> 409 CONFLICT (slot occupied)
    app.dependency_overrides[get_db_conn] = lambda: _ConflictConn(
        [cancelled_booking, {"id": session_id, "teacher_id": teacher_id}, cancelled_booking],
        "uq_occupied_queue_position",
    )
    with TestClient(app) as client:
        res_slot = client.patch(
            f"/api/v1/defenses/bookings/{booking_id}",
            json={"status": "active"},
        )
    assert res_slot.status_code == 409
    assert res_slot.json()["error"]["code"] == ErrorCode.CONFLICT
    assert "queue slot" in res_slot.json()["error"]["message"].lower()

    # 2. Other UniqueViolation -> 409 ASSIGNMENT_ALREADY_BOOKED
    app.dependency_overrides[get_db_conn] = lambda: _ConflictConn(
        [cancelled_booking, {"id": session_id, "teacher_id": teacher_id}, cancelled_booking],
        "uq_student_assignment_active_or_completed",
    )
    with TestClient(app) as client:
        res_assign = client.patch(
            f"/api/v1/defenses/bookings/{booking_id}",
            json={"status": "active"},
        )
    assert res_assign.status_code == 409
    assert res_assign.json()["error"]["code"] == ErrorCode.ASSIGNMENT_ALREADY_BOOKED


def test_restore_cancelled_booking_rejects_position_above_max_tickets() -> None:
    """Restoring cancelled booking whose queue_position > current max_tickets returns 409."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    stream_id = uuid4()
    student_id = uuid4()
    assignment_id = uuid4()
    booking_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: _make_user("teacher", user_id=teacher_id)

    cancelled_booking = _booking_detail_row(
        booking_id=booking_id,
        session_id=session_id,
        teacher_id=teacher_id,
        stream_id=stream_id,
        student_id=student_id,
        assignment_id=assignment_id,
        status="cancelled",
    )
    cancelled_booking["queue_position"] = 12
    conn = _FakeAsyncConnection(
        [
            cancelled_booking,
            {"id": session_id, "teacher_id": teacher_id, "max_tickets": 8},
            cancelled_booking,
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn
    with TestClient(app) as client:
        res = client.patch(
            f"/api/v1/defenses/bookings/{booking_id}",
            json={"status": "active"},
        )
    assert res.status_code == 409
    assert res.json()["error"]["code"] == ErrorCode.CONFLICT
    assert "max_tickets" in res.json()["error"]["message"]
    assert not any("UPDATE public.defense_bookings" in q for q, _ in conn.executed)
