"""Comprehensive RBAC, cross-stream isolation, IDOR, and 401 security matrix."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from conftest import FakeAsyncConnection, make_settings, make_user
from fastapi.testclient import TestClient

from app.infra.auth import get_current_user
from app.infra.db import get_db_conn
from app.infra.errors import ErrorCode
from app.main import create_app


def _locked_session(
    session_id: UUID,
    teacher_id: UUID,
    stream_id: UUID,
    *,
    status: str = "open",
    max_tickets: int = 12,
    stream_is_archived: bool = False,
) -> dict[str, Any]:
    now = datetime.now(UTC)
    return {
        "id": session_id,
        "teacher_id": teacher_id,
        "stream_id": stream_id,
        "title": "Defense",
        "description": "",
        "location_or_link": "",
        "starts_at": now + timedelta(hours=2),
        "ends_at": now + timedelta(hours=4),
        "avg_duration_min": 10,
        "max_tickets": max_tickets,
        "max_tickets_per_student": 2,
        "status": status,
        "stream_is_archived": stream_is_archived,
    }


def _booking_detail(
    booking_id: UUID,
    session_id: UUID,
    teacher_id: UUID,
    stream_id: UUID,
    student_id: UUID,
    assignment_id: UUID,
) -> dict[str, Any]:
    now = datetime.now(UTC)
    return {
        "id": booking_id,
        "session_id": session_id,
        "student_id": student_id,
        "assignment_id": assignment_id,
        "queue_position": 1,
        "status": "active",
        "grade": None,
        "graded_at": None,
        "teacher_note": "",
        "moodle_synced_grade": None,
        "moodle_synced_at": None,
        "created_at": now,
        "updated_at": now,
        "session_teacher_id": teacher_id,
        "session_stream_id": stream_id,
        "session_status": "open",
        "session_starts_at": now + timedelta(hours=2),
        "session_ends_at": now + timedelta(hours=4),
        "session_avg_duration_min": 10,
        "session_max_tickets": 12,
        "student_name": "Student",
        "student_email": "student@kse.org.ua",
        "group_id": uuid4(),
        "group_name": "G1",
        "work_type": "Assignment",
        "assignment_title": "HW1",
        "max_grade": 100.0,
        "moodle_assignment_id": None,
    }


def _user_profile_row(user_id: UUID, group_id: UUID | None) -> dict[str, Any]:
    return {
        "id": user_id,
        "email": "foreign-student@kse.org.ua",
        "full_name": "Foreign Student",
        "avatar_url": None,
        "role": "student",
        "group_id": group_id,
        "group_name": "Foreign-G1" if group_id else None,
        "stream_id": uuid4() if group_id else None,
        "stream_name": "Foreign Stream" if group_id else None,
        "created_at": datetime.now(UTC),
    }


def test_delete_defense_session_rbac_and_occupied_conflict() -> None:
    """DELETE /defenses/sessions/{id} enforces role, ownership, empty check, and executes SQL."""
    app = create_app(settings=make_settings())
    session_id = uuid4()
    owner_id = uuid4()
    other_teacher_id = uuid4()
    stream_id = uuid4()

    # 1. Student -> 403
    app.dependency_overrides[get_current_user] = lambda: make_user("student", group_id=uuid4())
    app.dependency_overrides[get_db_conn] = lambda: FakeAsyncConnection([])
    with TestClient(app) as client:
        res_student = client.delete(f"/api/v1/defenses/sessions/{session_id}")
    assert res_student.status_code == 403
    assert res_student.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE

    # 2. Foreign teacher -> 403
    app.dependency_overrides[get_current_user] = lambda: make_user(
        "teacher", user_id=other_teacher_id
    )
    app.dependency_overrides[get_db_conn] = lambda: FakeAsyncConnection(
        [_locked_session(session_id, owner_id, stream_id)]
    )
    with TestClient(app) as client:
        res_foreign = client.delete(f"/api/v1/defenses/sessions/{session_id}")
    assert res_foreign.status_code == 403
    assert res_foreign.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE

    # 3. Owner teacher with occupied bookings -> 409
    conn_occupied = FakeAsyncConnection(
        [
            _locked_session(session_id, owner_id, stream_id),
            {"cnt": 3},
        ]
    )
    app.dependency_overrides[get_current_user] = lambda: make_user("teacher", user_id=owner_id)
    app.dependency_overrides[get_db_conn] = lambda: conn_occupied
    with TestClient(app) as client:
        res_conflict = client.delete(f"/api/v1/defenses/sessions/{session_id}")
    assert res_conflict.status_code == 409
    assert res_conflict.json()["error"]["details"] == {"occupied_tickets_count": 3}
    assert not any("DELETE FROM public.defense_sessions" in q for q, _ in conn_occupied.executed)

    # 4. Owner teacher with empty session -> 204 and DELETE executed inside transaction
    conn_owner_ok = FakeAsyncConnection(
        [
            _locked_session(session_id, owner_id, stream_id),
            {"cnt": 0},
            {"id": session_id},
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_owner_ok
    with TestClient(app) as client:
        res_owner_ok = client.delete(f"/api/v1/defenses/sessions/{session_id}")
    assert res_owner_ok.status_code == 204
    assert conn_owner_ok.tx_entries == 1
    delete_calls_owner = [
        p for q, p in conn_owner_ok.tx_writes if "DELETE FROM public.defense_sessions" in q
    ]
    assert delete_calls_owner == [(session_id,)]

    # 5. Superadmin with empty session -> 204 and DELETE executed inside transaction
    conn_admin_ok = FakeAsyncConnection(
        [
            _locked_session(session_id, owner_id, stream_id),
            {"cnt": 0},
            {"id": session_id},
        ]
    )
    app.dependency_overrides[get_current_user] = lambda: make_user("superadmin")
    app.dependency_overrides[get_db_conn] = lambda: conn_admin_ok
    with TestClient(app) as client:
        res_admin_ok = client.delete(f"/api/v1/defenses/sessions/{session_id}")
    assert res_admin_ok.status_code == 204
    assert conn_admin_ok.tx_entries == 1
    delete_calls_admin = [
        p for q, p in conn_admin_ok.tx_writes if "DELETE FROM public.defense_sessions" in q
    ]
    assert delete_calls_admin == [(session_id,)]


@pytest.mark.parametrize(
    ("method", "path", "json_body"),
    [
        ("PATCH", "/api/v1/defenses/sessions/{sid}", {"title": "Hacked"}),
        ("DELETE", "/api/v1/defenses/sessions/{sid}", None),
        ("PATCH", "/api/v1/defenses/bookings/{bid}", {"grade": 100}),
        ("POST", "/api/v1/defenses/bookings/{bid}/transfer", {"target_session_id": "{dst}"}),
        (
            "POST",
            "/api/v1/defenses/sessions/{sid}/bookings/reorder",
            {"booking_id": "{bid}", "target_position": 2},
        ),
    ],
)
def test_student_forbidden_matrix_defenses(
    method: str,
    path: str,
    json_body: dict[str, Any] | None,
) -> None:
    """Students receive 403 FORBIDDEN_ROLE on every staff defense mutation endpoint."""
    app = create_app(settings=make_settings())
    fmt = {"sid": str(uuid4()), "bid": str(uuid4()), "dst": str(uuid4())}
    formatted_path = path.format(**fmt)
    formatted_body = (
        {k: v.format(**fmt) if isinstance(v, str) else v for k, v in json_body.items()}
        if json_body is not None
        else None
    )

    app.dependency_overrides[get_current_user] = lambda: make_user("student", group_id=uuid4())
    app.dependency_overrides[get_db_conn] = lambda: FakeAsyncConnection([])
    with TestClient(app) as client:
        res = client.request(method, formatted_path, json=formatted_body)

    assert res.status_code == 403
    assert res.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE


def test_foreign_teacher_forbidden_matrix_defenses() -> None:
    """A teacher cannot mutate or reassign another teacher's defense sessions or bookings."""
    app = create_app(settings=make_settings())
    actor_id = uuid4()
    owner_id = uuid4()
    stream_id = uuid4()
    session_id = uuid4()
    booking_id = uuid4()
    student_id = uuid4()
    assignment_id = uuid4()
    group_id = uuid4()

    app.dependency_overrides[get_current_user] = lambda: make_user("teacher", user_id=actor_id)
    detail = _booking_detail(booking_id, session_id, owner_id, stream_id, student_id, assignment_id)
    locked = _locked_session(session_id, owner_id, stream_id)

    cases: list[tuple[str, str, dict[str, Any] | None, list[Any]]] = [
        (
            "PATCH",
            f"/api/v1/defenses/sessions/{session_id}",
            {"title": "Takeover"},
            [locked],
        ),
        (
            "DELETE",
            f"/api/v1/defenses/sessions/{session_id}",
            None,
            [locked],
        ),
        (
            "PATCH",
            f"/api/v1/defenses/bookings/{booking_id}",
            {"grade": 50},
            [detail],
        ),
        (
            "POST",
            f"/api/v1/defenses/sessions/{session_id}/bookings/manual",
            {"student_id": str(student_id), "assignment_id": str(assignment_id)},
            [
                {
                    "id": student_id,
                    "role": "student",
                    "stream_id": stream_id,
                    "group_is_active": True,
                },
                locked,
            ],
        ),
        (
            "POST",
            f"/api/v1/defenses/sessions/{session_id}/bookings/reorder",
            {"booking_id": str(booking_id), "target_position": 2},
            [locked],
        ),
        (
            "DELETE",
            f"/api/v1/defenses/bookings/{booking_id}",
            None,
            [detail],
        ),
        (
            "POST",
            "/api/v1/defenses/sessions",
            {
                "stream_id": str(stream_id),
                "group_ids": [str(group_id)],
                "teacher_id": str(owner_id),
                "title": "Impersonated",
                "starts_at": (datetime.now(UTC) + timedelta(hours=2)).isoformat(),
                "ends_at": (datetime.now(UTC) + timedelta(hours=4)).isoformat(),
                "avg_duration_min": 10,
                "max_tickets": 10,
            },
            [{"id": stream_id, "is_archived": False}],
        ),
    ]

    with TestClient(app) as client:
        for method, path, body, db_script in cases:
            app.dependency_overrides[get_db_conn] = lambda script=db_script: FakeAsyncConnection(
                script
            )
            res = client.request(method, path, json=body)
            assert res.status_code == 403, (
                f"Expected 403 for {method} {path}, got {res.status_code}"
            )
            assert res.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE


def test_foreign_teacher_forbidden_matrix_cross_stream_groups_and_users() -> None:
    """Teachers assigned to own_stream cannot read or mutate foreign_stream groups/users."""
    app = create_app(settings=make_settings())
    teacher_id = uuid4()
    own_stream_id = uuid4()
    own_group_id = uuid4()
    foreign_stream_id = uuid4()
    foreign_group_id = uuid4()
    foreign_assignment_id = uuid4()
    foreign_student_id = uuid4()

    app.dependency_overrides[get_current_user] = lambda: make_user("teacher", user_id=teacher_id)

    def _scope_responses() -> list[Any]:
        # get_teacher_stream_ids -> only own_stream_id
        # get_accessible_group_ids(stream scope) -> only own_group_id
        return [[{"stream_id": own_stream_id}], [{"id": own_group_id}]]

    stream_only = [[{"stream_id": own_stream_id}]]
    assignment_row = {
        "id": foreign_assignment_id,
        "stream_id": foreign_stream_id,
        "work_type": "Assignment",
        "title": "Foreign HW",
        "moodle_assignment_id": None,
        "max_grade": 100.0,
        "sort_order": 1,
        "is_active": True,
        "created_at": datetime.now(UTC),
    }

    cases: list[tuple[str, str, dict[str, Any]]] = [
        (
            "PATCH",
            f"/api/v1/streams/assignments/{foreign_assignment_id}",
            {"json": {"title": "Tampered"}},
        ),
        (
            "GET",
            f"/api/v1/streams/{foreign_stream_id}/assignments",
            {},
        ),
        (
            "GET",
            f"/api/v1/groups?stream_id={foreign_stream_id}",
            {},
        ),
        (
            "GET",
            f"/api/v1/groups/{foreign_group_id}/students",
            {},
        ),
        (
            "DELETE",
            f"/api/v1/groups/{foreign_group_id}/students?email=s@kse.org.ua",
            {},
        ),
        (
            "POST",
            f"/api/v1/streams/{foreign_stream_id}/import-csv",
            {
                "files": {
                    "file": (
                        "roster.csv",
                        b'"First name","Last name","Email address",Groups\nA,B,a@kse.org.ua,G1\n',
                        "text/csv",
                    )
                },
                "data": {"dry_run": "true"},
            },
        ),
        (
            "POST",
            f"/api/v1/groups/{foreign_group_id}/students/bulk-detach",
            {"json": {"emails": ["s@kse.org.ua"]}},
        ),
        (
            "GET",
            f"/api/v1/users?stream_id={foreign_stream_id}",
            {},
        ),
        (
            "GET",
            f"/api/v1/users?group_id={foreign_group_id}",
            {},
        ),
        (
            "PATCH",
            f"/api/v1/users/{foreign_student_id}",
            {"json": {"full_name": "Renamed"}},
        ),
    ]

    scripts: dict[tuple[str, str], list[Any]] = {
        ("PATCH", f"/api/v1/streams/assignments/{foreign_assignment_id}"): [
            assignment_row,
            *stream_only,
        ],
        ("GET", f"/api/v1/streams/{foreign_stream_id}/assignments"): stream_only,
        ("GET", f"/api/v1/groups?stream_id={foreign_stream_id}"): stream_only,
        ("GET", f"/api/v1/groups/{foreign_group_id}/students"): _scope_responses(),
        (
            "DELETE",
            f"/api/v1/groups/{foreign_group_id}/students?email=s@kse.org.ua",
        ): _scope_responses(),
        ("POST", f"/api/v1/streams/{foreign_stream_id}/import-csv"): stream_only,
        ("POST", f"/api/v1/groups/{foreign_group_id}/students/bulk-detach"): _scope_responses(),
        ("GET", f"/api/v1/users?stream_id={foreign_stream_id}"): stream_only,
        ("GET", f"/api/v1/users?group_id={foreign_group_id}"): _scope_responses(),
        ("PATCH", f"/api/v1/users/{foreign_student_id}"): [
            _user_profile_row(foreign_student_id, foreign_group_id),
            *_scope_responses(),
        ],
    }

    with TestClient(app) as client:
        for method, path, req_kwargs in cases:
            db_script = scripts[(method, path)]
            app.dependency_overrides[get_db_conn] = lambda s=db_script: FakeAsyncConnection(s)
            res = client.request(method, path, **req_kwargs)
            assert res.status_code == 403, (
                f"Expected 403 for {method} {path}, got {res.status_code}"
            )
            assert res.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE


def test_teacher_sessions_idor_guard_ignores_other_teacher_id() -> None:
    """GET /defenses/sessions?mine=false&teacher_id=<other> stays scoped to current teacher."""
    app = create_app(settings=make_settings())
    current_teacher_id = uuid4()
    other_teacher_id = uuid4()

    conn = FakeAsyncConnection([[]])
    app.dependency_overrides[get_current_user] = lambda: make_user(
        "teacher", user_id=current_teacher_id
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.get(f"/api/v1/defenses/sessions?mine=false&teacher_id={other_teacher_id}")

    assert res.status_code == 200
    assert len(conn.executed) == 1
    query, params = conn.executed[0]
    assert "ds.teacher_id = %s" in query
    assert params == (current_teacher_id,)
    assert other_teacher_id not in params


@pytest.mark.parametrize(
    ("method", "path", "kwargs"),
    [
        ("GET", "/api/v1/defenses/sessions", {}),
        ("DELETE", f"/api/v1/defenses/sessions/{uuid4()}", {}),
        ("GET", "/api/v1/groups", {}),
        ("GET", f"/api/v1/groups/{uuid4()}/students", {}),
        ("GET", "/api/v1/streams", {}),
        ("GET", f"/api/v1/streams/{uuid4()}/assignments", {}),
        ("GET", "/api/v1/users", {}),
        ("PATCH", f"/api/v1/users/{uuid4()}", {"json": {"full_name": "Anon"}}),
        ("GET", "/api/v1/allowed-emails", {}),
        ("POST", "/api/v1/allowed-emails", {"json": {"email": "ext@example.com"}}),
        ("GET", "/api/v1/grading/token/status", {}),
        ("GET", "/api/v1/grading/moodle/courses", {}),
    ],
)
def test_unauthenticated_401_matrix_across_protected_groups(
    method: str,
    path: str,
    kwargs: dict[str, Any],
) -> None:
    """All protected route groups reject unauthenticated requests with 401 UNAUTHORIZED."""
    app = create_app(settings=make_settings())
    # Explicitly do NOT override get_current_user or get_jwt_claims.
    with TestClient(app) as client:
        res = client.request(method, path, **kwargs)

    assert res.status_code == 401, f"Expected 401 for {method} {path}, got {res.status_code}"
    assert res.json()["error"]["code"] == ErrorCode.UNAUTHORIZED
