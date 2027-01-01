"""Comprehensive RBAC matrix, scope-switching, security logging, and CRUD tests for P0-05."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import jwt
import pytest
from fastapi.testclient import TestClient
from psycopg.errors import ForeignKeyViolation, UniqueViolation

from app.infra.auth import CurrentUser, get_current_user
from app.infra.config import Settings, get_settings
from app.infra.db import get_db_conn
from app.infra.permissions import TEACHER_SCOPE_POLICY, AccessScope
from app.main import create_app

TEST_JWT_SECRET = "test-super-secret-jwt-key-with-at-least-32-bytes"
NOW = datetime(2026, 12, 27, 12, 0, tzinfo=UTC)


class _FakeCursor:
    """Async psycopg cursor stub supporting scripted results and exceptions."""

    def __init__(self, script: list[Any]) -> None:
        self._script = script
        self._current: Any = None
        self.executed: list[tuple[str, Any]] = []

    async def execute(self, query: Any, params: Any = None) -> None:
        rendered = query.as_string(None) if hasattr(query, "as_string") else str(query)
        self.executed.append((rendered, params))
        item = self._script.pop(0) if self._script else None
        if isinstance(item, Exception):
            raise item
        self._current = item

    async def fetchone(self) -> dict[str, Any] | None:
        assert self._current is None or isinstance(self._current, dict)
        return self._current

    async def fetchall(self) -> list[dict[str, Any]]:
        assert isinstance(self._current, list)
        return self._current


class _FakeAsyncConnection:
    """Async psycopg connection stub supporting cursor() and transaction()."""

    def __init__(self, script: list[Any] | None = None) -> None:
        self._script = list(script or [])
        self.executed: list[tuple[str, Any]] = []

    @asynccontextmanager
    async def cursor(self) -> AsyncIterator[_FakeCursor]:
        cur = _FakeCursor(self._script)
        try:
            yield cur
        finally:
            self.executed.extend(cur.executed)

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[None]:
        yield


def _make_settings() -> Settings:
    return Settings(
        _env_file=None,
        app_env="test",
        database_url="",
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_url="https://example.supabase.co",
        allowed_email_domain="kse.org.ua",
    )


def _make_user(
    role: str,
    *,
    email: str | None = None,
    group_id: UUID | None = None,
) -> CurrentUser:
    return CurrentUser(
        id=uuid4(),
        email=email or f"{role}@kse.org.ua",
        full_name=f"Test {role.title()}",
        avatar_url=None,
        role=role,  # type: ignore[arg-type]
        group_id=group_id,
    )


def _stream_row(
    stream_id: UUID,
    code: str = "BE-2026F",
    is_archived: bool = False,
) -> dict[str, Any]:
    return {
        "id": stream_id,
        "code": code,
        "name": "Business Economics",
        "academic_term": "2026-fall",
        "content_slug": "be",
        "is_archived": is_archived,
        "created_at": NOW,
        "groups_count": 2,
        "students_count": 30,
    }


def _group_row(
    group_id: UUID,
    stream_id: UUID,
    name: str = "BE-1",
    *,
    is_active: bool = True,
) -> dict[str, Any]:
    return {
        "id": group_id,
        "stream_id": stream_id,
        "stream_code": "BE-2026F",
        "stream_name": "Business Economics",
        "content_slug": "be",
        "is_archived": False,
        "name": name,
        "is_active": is_active,
        "created_at": NOW,
        "students_count": 10,
        "preassigned_count": 2,
    }


def _assignment_row(assignment_id: UUID, stream_id: UUID, title: str = "PR1") -> dict[str, Any]:
    return {
        "id": assignment_id,
        "stream_id": stream_id,
        "work_type": "Практика",
        "title": title,
        "moodle_assignment_id": 101,
        "max_grade": 100.0,
        "sort_order": 1,
        "is_active": True,
        "created_at": NOW,
    }


def _user_row(
    user_id: UUID,
    email: str,
    role: str = "student",
    group_id: UUID | None = None,
    stream_id: UUID | None = None,
) -> dict[str, Any]:
    return {
        "id": user_id,
        "email": email,
        "full_name": "Test User",
        "avatar_url": None,
        "role": role,
        "group_id": group_id,
        "group_name": "BE-1" if group_id else None,
        "stream_id": stream_id,
        "stream_name": "Business Economics" if stream_id else None,
        "created_at": NOW,
    }


# ---------------------------------------------------------------------------
# 1. Student RBAC 403 Matrix + Own Stream Assignments
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path", "json_body"),
    [
        ("GET", "/api/v1/streams", None),
        (
            "POST",
            "/api/v1/streams",
            {"code": "NEW", "name": "New Stream", "academic_term": "2027-spring"},
        ),
        ("PATCH", f"/api/v1/streams/{uuid4()}", {"is_archived": True}),
        ("DELETE", f"/api/v1/streams/{uuid4()}", None),
        (
            "POST",
            f"/api/v1/streams/{uuid4()}/assignments",
            {"title": "PR1"},
        ),
        ("PATCH", f"/api/v1/streams/assignments/{uuid4()}", {"title": "Updated"}),
        ("DELETE", f"/api/v1/streams/assignments/{uuid4()}", None),
        ("GET", "/api/v1/groups", None),
        ("POST", "/api/v1/groups", {"stream_id": str(uuid4()), "name": "G1"}),
        ("PATCH", f"/api/v1/groups/{uuid4()}", {"name": "G2"}),
        ("DELETE", f"/api/v1/groups/{uuid4()}", None),
        ("GET", f"/api/v1/groups/{uuid4()}/students", None),
        ("POST", f"/api/v1/groups/{uuid4()}/students", {"email": "a@kse.org.ua"}),
        ("DELETE", f"/api/v1/groups/{uuid4()}/students?email=a@kse.org.ua", None),
        ("GET", "/api/v1/users", None),
        ("PATCH", f"/api/v1/users/{uuid4()}", {"role": "teacher"}),
        ("PATCH", f"/api/v1/users/{uuid4()}", {"group_id": None}),
        ("GET", "/api/v1/allowed-emails", None),
        ("POST", "/api/v1/allowed-emails", {"email": "guest@gmail.com"}),
        ("DELETE", "/api/v1/allowed-emails?email=guest@gmail.com", None),
    ],
)
def test_student_forbidden_matrix(
    method: str,
    path: str,
    json_body: dict[str, Any] | None,
) -> None:
    """Student receives 403 FORBIDDEN_ROLE on every admin/teacher endpoint."""
    app = create_app(settings=_make_settings())
    student = _make_user("student", group_id=uuid4())
    app.dependency_overrides[get_current_user] = lambda: student
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])

    with TestClient(app) as client:
        response = client.request(method, path, json=json_body)

    assert response.status_code == 403, f"{method} {path} returned {response.status_code}"
    assert response.json()["error"]["code"] == "FORBIDDEN_ROLE"


def test_student_assignments_own_stream_vs_other_and_listener() -> None:
    """Student reads only own stream assignments enriched with my_status and my_grade."""
    app = create_app(settings=_make_settings())
    own_group = uuid4()
    own_stream = uuid4()
    other_stream = uuid4()
    a1 = uuid4()
    a2 = uuid4()

    student = _make_user("student", group_id=own_group)
    app.dependency_overrides[get_current_user] = lambda: student

    # Own stream -> 200 enriched
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            {"stream_id": own_stream},
            [_assignment_row(a1, own_stream, "PR1"), _assignment_row(a2, own_stream, "PR2")],
            [{"assignment_id": a1, "status": "completed", "grade": 95.0}],
        ]
    )
    with TestClient(app) as client:
        ok = client.get(f"/api/v1/streams/{own_stream}/assignments")
    assert ok.status_code == 200
    items = ok.json()["assignments"]
    assert items[0]["my_status"] == "completed"
    assert items[0]["my_grade"] == 95.0
    assert items[1]["my_status"] == "none"
    assert items[1]["my_grade"] is None

    # Other stream -> 403 GROUP_NOT_ALLOWED
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [{"stream_id": own_stream}]
    )
    with TestClient(app) as client:
        denied = client.get(f"/api/v1/streams/{other_stream}/assignments")
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "GROUP_NOT_ALLOWED"

    # Listener (no group) -> 403 GROUP_NOT_ALLOWED
    listener = _make_user("student", group_id=None)
    app.dependency_overrides[get_current_user] = lambda: listener
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        listener_denied = client.get(f"/api/v1/streams/{own_stream}/assignments")
    assert listener_denied.status_code == 403
    assert listener_denied.json()["error"]["code"] == "GROUP_NOT_ALLOWED"


# ---------------------------------------------------------------------------
# 2. Teacher RBAC & Configurable Stream/Group Scope Matrix
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path", "json_body"),
    [
        (
            "POST",
            "/api/v1/streams",
            {"code": "X", "name": "X", "academic_term": "2026-fall"},
        ),
        ("PATCH", f"/api/v1/streams/{uuid4()}", {"is_archived": True}),
        ("DELETE", f"/api/v1/streams/{uuid4()}", None),
        ("DELETE", f"/api/v1/streams/assignments/{uuid4()}", None),
        ("POST", "/api/v1/groups", {"stream_id": str(uuid4()), "name": "G1"}),
        ("PATCH", f"/api/v1/groups/{uuid4()}", {"name": "G2"}),
        ("DELETE", f"/api/v1/groups/{uuid4()}", None),
        ("PATCH", f"/api/v1/users/{uuid4()}", {"role": "superadmin"}),
        ("GET", "/api/v1/allowed-emails", None),
        ("POST", "/api/v1/allowed-emails", {"email": "ext@gmail.com"}),
        ("DELETE", "/api/v1/allowed-emails?email=ext@gmail.com", None),
    ],
)
def test_teacher_forbidden_on_superadmin_endpoints(
    method: str,
    path: str,
    json_body: dict[str, Any] | None,
) -> None:
    """Teacher receives 403 FORBIDDEN_ROLE on every superadmin-only endpoint."""
    app = create_app(settings=_make_settings())
    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])

    with TestClient(app) as client:
        response = client.request(method, path, json=json_body)

    assert response.status_code == 403, f"{method} {path} returned {response.status_code}"
    assert response.json()["error"]["code"] == "FORBIDDEN_ROLE"


def test_teacher_stream_scope_allows_sibling_group_and_blocks_other_stream() -> None:
    """By default teacher manages assignments and students across their entire stream."""
    app = create_app(settings=_make_settings())
    stream_a = uuid4()
    stream_b = uuid4()
    sibling_group = uuid4()
    student_id = uuid4()

    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher

    # GET /streams returns only stream_a
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"stream_id": stream_a}],
            [_stream_row(stream_a)],
        ]
    )
    with TestClient(app) as client:
        res = client.get("/api/v1/streams")
    assert res.status_code == 200
    assert [s["id"] for s in res.json()["streams"]] == [str(stream_a)]

    # POST /streams/{stream_b}/assignments -> 403
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [[{"stream_id": stream_a}]]
    )
    with TestClient(app) as client:
        denied = client.post(
            f"/api/v1/streams/{stream_b}/assignments",
            json={"title": "Foreign PR"},
        )
    assert denied.status_code == 403

    # POST /groups/{sibling_group}/students (same stream) -> 200
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"stream_id": stream_a}],  # get_teacher_stream_ids
            [{"id": sibling_group}],  # groups in stream_a
            {"stream_id": stream_a},  # group exists
            {
                "id": student_id,
                "email": "stud@kse.org.ua",
                "full_name": "",
                "role": "student",
                "group_id": None,
            },  # existing listener
            None,  # no existing preassigned row
            {"full_name": "Олена Студентка"},  # assign_profile_to_group
            None,  # upsert_preassigned_student
        ]
    )
    with TestClient(app) as client:
        added = client.post(
            f"/api/v1/groups/{sibling_group}/students",
            json={"email": "  STUD@KSE.ORG.UA ", "full_name": "Олена Студентка"},
        )
    assert added.status_code == 200
    assert added.json()["email"] == "stud@kse.org.ua"
    assert added.json()["status"] == "registered"
    assert added.json()["profile_id"] == str(student_id)

    # Teacher cannot touch another teacher profile via PATCH /users/{id}
    other_teacher_id = uuid4()
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            _user_row(other_teacher_id, "other@kse.org.ua", role="teacher"),
            [],  # _load_teacher_group_ids_map
        ]
    )
    with TestClient(app) as client:
        denied_teacher_edit = client.patch(
            f"/api/v1/users/{other_teacher_id}",
            json={"group_id": str(sibling_group)},
        )
    assert denied_teacher_edit.status_code == 403


def test_teacher_cannot_move_student_across_streams() -> None:
    """Teacher cannot move a student whose current group belongs to another stream."""
    app = create_app(settings=_make_settings())
    stream_a = uuid4()
    stream_b = uuid4()
    group_a = uuid4()
    group_b = uuid4()
    student_id = uuid4()

    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            _user_row(student_id, "s@kse.org.ua", "student", group_id=group_b, stream_id=stream_b),
            None,  # get_preassigned_group_id_by_email
            [{"stream_id": stream_a}],  # teacher streams
            [{"id": group_a}],  # accessible groups (stream_a only)
        ]
    )
    with TestClient(app) as client:
        res = client.patch(f"/api/v1/users/{student_id}", json={"group_id": str(group_a)})
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "FORBIDDEN_ROLE"


def test_teacher_cannot_hijack_preassigned_via_patch_user() -> None:
    """Teacher gets 403 on PATCH /users/{id} when preassigned_students belongs to other stream."""
    app = create_app(settings=_make_settings())
    stream_a = uuid4()
    group_a = uuid4()
    group_b = uuid4()
    listener_id = uuid4()

    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher
    conn = _FakeAsyncConnection(
        [
            _user_row(listener_id, "l@kse.org.ua", "student", group_id=None, stream_id=None),
            {"group_id": group_b},  # preassigned to stream B
            [{"stream_id": stream_a}],  # teacher streams
            [{"id": group_a}],  # accessible groups (stream A only)
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn
    with TestClient(app) as client:
        res = client.patch(f"/api/v1/users/{listener_id}", json={"group_id": str(group_a)})
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "FORBIDDEN_ROLE"
    assert not any("UPDATE public.profiles" in q for q, _ in conn.executed)
    assert not any("preassigned_students" in q and "INSERT" in q for q, _ in conn.executed)


def test_teacher_scope_policy_switch_to_group(monkeypatch: pytest.MonkeyPatch) -> None:
    """Flipping TEACHER_SCOPE_POLICY['students_manage'] to GROUP restricts sibling groups."""
    monkeypatch.setitem(TEACHER_SCOPE_POLICY, "students_manage", AccessScope.GROUP)

    app = create_app(settings=_make_settings())
    own_group = uuid4()
    sibling_group = uuid4()
    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher

    # Sibling group denied under GROUP scope
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [[{"group_id": own_group}]]
    )
    with TestClient(app) as client:
        denied = client.post(
            f"/api/v1/groups/{sibling_group}/students",
            json={"email": "new@kse.org.ua"},
        )
    assert denied.status_code == 403

    # Own group still allowed under GROUP scope
    stream_id = uuid4()
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"group_id": own_group}],  # get_teacher_group_ids
            {"stream_id": stream_id},  # group exists
            None,  # no existing profile -> preassigned
            None,  # no existing preassigned row
            None,  # upsert_preassigned_student
        ]
    )
    with TestClient(app) as client:
        allowed = client.post(
            f"/api/v1/groups/{own_group}/students",
            json={"email": "new@kse.org.ua", "full_name": "Новий Студент"},
        )
    assert allowed.status_code == 200
    assert allowed.json()["status"] == "preassigned"


def test_teacher_cannot_hijack_preassigned_student_from_other_stream() -> None:
    """Teacher gets 403 when upserting an email already preassigned to another stream."""
    app = create_app(settings=_make_settings())
    stream_a = uuid4()
    group_a = uuid4()
    group_b = uuid4()
    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"stream_id": stream_a}],  # target assert_group_access: teacher streams
            [{"id": group_a}],  # target assert_group_access: groups in stream_a
            {"stream_id": stream_a},  # target group exists
            None,  # no registered profile yet
            {
                "email": "foreign@kse.org.ua",
                "full_name": "Foreign Preassigned",
                "group_id": group_b,
            },  # existing preassignment in stream_b
            [{"stream_id": stream_a}],  # source assert_group_access: teacher streams
            [{"id": group_a}],  # source assert_group_access: groups in stream_a
        ]
    )
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/groups/{group_a}/students",
            json={"email": "foreign@kse.org.ua", "full_name": "Hijack Attempt"},
        )
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "FORBIDDEN_ROLE"


def test_teacher_users_list_rejects_non_student_and_unassigned() -> None:
    """Teacher cannot query teachers/superadmins or global unassigned listeners."""
    app = create_app(settings=_make_settings())
    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])

    with TestClient(app) as client:
        r1 = client.get("/api/v1/users?role=teacher")
        r2 = client.get("/api/v1/users?unassigned_only=true")

    assert r1.status_code == 403
    assert r2.status_code == 403


# ---------------------------------------------------------------------------
# 3. Structured 403 Security Logging (No Secrets Leaked)
# ---------------------------------------------------------------------------


def test_security_403_logs_without_leaking_token(caplog: pytest.LogCaptureFixture) -> None:
    """403 FORBIDDEN_ROLE and FORBIDDEN_DOMAIN emit structured warnings without Bearer tokens."""
    caplog.set_level(logging.WARNING, logger="app.infra.errors")
    app = create_app(settings=_make_settings())

    # 3a. FORBIDDEN_ROLE
    student = _make_user("student", email="peek@kse.org.ua")
    app.dependency_overrides[get_current_user] = lambda: student
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        res_role = client.get(
            "/api/v1/streams",
            headers={"Authorization": "Bearer super-secret-jwt-value"},
        )
    assert res_role.status_code == 403
    assert "peek@kse.org.ua" in caplog.text
    assert str(student.id) in caplog.text
    assert "role=student" in caplog.text
    assert "/api/v1/streams" in caplog.text
    assert "FORBIDDEN_ROLE" in caplog.text
    assert "super-secret-jwt-value" not in caplog.text

    # 3b. FORBIDDEN_DOMAIN
    caplog.clear()
    app.dependency_overrides.clear()
    outsider_id = uuid4()
    outsider_token = jwt.encode(
        {
            "sub": str(outsider_id),
            "email": "outsider@gmail.com",
            "aud": "authenticated",
            "iss": "https://example.supabase.co/auth/v1",
            "exp": datetime.now(UTC) + timedelta(minutes=15),
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )
    app.dependency_overrides[get_settings] = _make_settings
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [{"is_allowed": False}]
    )
    with TestClient(app) as client:
        res_dom = client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {outsider_token}"},
        )
    assert res_dom.status_code == 403
    assert "outsider@gmail.com" in caplog.text
    assert str(outsider_id) in caplog.text
    assert "FORBIDDEN_DOMAIN" in caplog.text
    assert outsider_token not in caplog.text


# ---------------------------------------------------------------------------
# 4. Superadmin CRUD & Conflict/Safety Guards
# ---------------------------------------------------------------------------


def test_superadmin_streams_crud_and_conflicts() -> None:
    """Superadmin creates, updates, deletes streams; FK/unique errors map to 409."""
    app = create_app(settings=_make_settings())
    admin = _make_user("superadmin")
    stream_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: admin

    # Create 201
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [_stream_row(stream_id)]
    )
    with TestClient(app) as client:
        created = client.post(
            "/api/v1/streams",
            json={"code": "BE-2026F", "name": "Business Economics", "academic_term": "2026-fall"},
        )
    assert created.status_code == 201
    assert created.json()["code"] == "BE-2026F"

    # Duplicate code -> 409
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([UniqueViolation("dup")])
    with TestClient(app) as client:
        dup = client.post(
            "/api/v1/streams",
            json={"code": "BE-2026F", "name": "Dup", "academic_term": "2026-fall"},
        )
    assert dup.status_code == 409

    # Delete FK violation -> 409
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [ForeignKeyViolation("fk")]
    )
    with TestClient(app) as client:
        fk = client.delete(f"/api/v1/streams/{stream_id}")
    assert fk.status_code == 409

    # Delete empty -> 204
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([{"id": stream_id}])
    with TestClient(app) as client:
        deleted = client.delete(f"/api/v1/streams/{stream_id}")
    assert deleted.status_code == 204


def test_superadmin_groups_teacher_validation_and_safe_delete() -> None:
    """Groups validate teacher_ids roles and block delete when students/sessions exist."""
    app = create_app(settings=_make_settings())
    admin = _make_user("superadmin")
    stream_id = uuid4()
    group_id = uuid4()
    bad_teacher_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: admin

    # Invalid teacher_ids -> 400
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            {"exists": True},  # stream_exists
            [],  # fetch_invalid_teacher_ids returns none valid
        ]
    )
    with TestClient(app) as client:
        bad = client.post(
            "/api/v1/groups",
            json={
                "stream_id": str(stream_id),
                "name": "BE-1",
                "teacher_ids": [str(bad_teacher_id)],
            },
        )
    assert bad.status_code == 400

    # Delete blocked when students or sessions exist -> 409
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            {"stream_id": stream_id},
            {"profiles_count": 3, "sessions_count": 0},
        ]
    )
    with TestClient(app) as client:
        blocked = client.delete(f"/api/v1/groups/{group_id}")
    assert blocked.status_code == 409

    # Delete empty group -> 204
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            {"stream_id": stream_id},
            {"profiles_count": 0, "sessions_count": 0},
            {"id": group_id},
        ]
    )
    with TestClient(app) as client:
        ok = client.delete(f"/api/v1/groups/{group_id}")
    assert ok.status_code == 204


def test_detach_group_student_moves_to_listener_and_404_when_absent() -> None:
    """DELETE /groups/{id}/students detaches profile to NULL and deletes preassigned row."""
    app = create_app(settings=_make_settings())
    admin = _make_user("superadmin")
    group_id = uuid4()
    student_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: admin

    # Present -> 204
    conn = _FakeAsyncConnection(
        [
            {
                "id": student_id,
                "email": "s@kse.org.ua",
                "full_name": "S",
                "role": "student",
                "group_id": group_id,
            },
            {"id": student_id},  # UPDATE profiles SET group_id = NULL RETURNING id
            {"email": "s@kse.org.ua"},  # DELETE preassigned
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn
    with TestClient(app) as client:
        ok = client.delete(f"/api/v1/groups/{group_id}/students?email=s@kse.org.ua")
    assert ok.status_code == 204
    assert any("SET group_id = NULL" in q for q, _ in conn.executed)

    # Absent -> 404
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([None, None])
    with TestClient(app) as client:
        missing = client.delete(f"/api/v1/groups/{group_id}/students?email=nobody@kse.org.ua")
    assert missing.status_code == 404


def test_superadmin_cannot_add_non_student_to_group_roster_returns_409() -> None:
    """Superadmin gets 409 CONFLICT (not 403) when adding a teacher/superadmin as student."""
    app = create_app(settings=_make_settings())
    admin = _make_user("superadmin", email="admin@kse.org.ua")
    group_id = uuid4()
    stream_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: admin
    conn = _FakeAsyncConnection(
        [
            {"stream_id": stream_id},  # group exists
            {
                "id": admin.id,
                "email": "admin@kse.org.ua",
                "full_name": "Admin User",
                "role": "superadmin",
                "group_id": None,
            },
            None,  # get_preassigned_student_by_email
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/groups/{group_id}/students",
            json={"email": "admin@kse.org.ua", "full_name": "Admin User"},
        )

    assert res.status_code == 409
    assert res.json()["error"]["code"] == "CONFLICT"
    assert "Only student accounts" in res.json()["error"]["message"]


def test_superadmin_unassigned_only_filters_students_only() -> None:
    """unassigned_only=true restricts results strictly to students with group_id IS NULL."""
    app = create_app(settings=_make_settings())
    admin = _make_user("superadmin")
    listener_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: admin
    conn = _FakeAsyncConnection(
        [[_user_row(listener_id, "listener@kse.org.ua", role="student", group_id=None)]]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.get("/api/v1/users?unassigned_only=true")

    assert res.status_code == 200
    assert len(res.json()["users"]) == 1
    assert any("p.role = 'student' AND p.group_id IS NULL" in q for q, _ in conn.executed)


def test_superadmin_user_roles_self_demote_and_allowed_emails_crud() -> None:
    """Superadmin manages roles (no self-demotion) and allowed_emails whitelist."""
    app = create_app(settings=_make_settings())
    admin = _make_user("superadmin")
    target_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: admin

    # Self-demotion -> 409
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        self_demote = client.patch(f"/api/v1/users/{admin.id}", json={"role": "teacher"})
    assert self_demote.status_code == 409

    # Promote student -> teacher -> 200
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            _user_row(target_id, "s@kse.org.ua", role="student"),
            None,  # update_user_profile
            _user_row(target_id, "s@kse.org.ua", role="teacher"),
            [],  # _load_teacher_group_ids_map
        ]
    )
    with TestClient(app) as client:
        promoted = client.patch(f"/api/v1/users/{target_id}", json={"role": "teacher"})
    assert promoted.status_code == 200
    assert promoted.json()["role"] == "teacher"

    # allowed_emails create -> 201
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [{"email": "guest@gmail.com", "note": "Invited", "created_at": NOW}]
    )
    with TestClient(app) as client:
        created = client.post(
            "/api/v1/allowed-emails",
            json={"email": "  GUEST@gmail.com ", "note": "Invited"},
        )
    assert created.status_code == 201
    assert created.json()["email"] == "guest@gmail.com"

    # Duplicate -> 409
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([UniqueViolation("dup")])
    with TestClient(app) as client:
        dup = client.post("/api/v1/allowed-emails", json={"email": "guest@gmail.com"})
    assert dup.status_code == 409

    # Delete existing -> 204, missing -> 404
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [{"email": "guest@gmail.com"}]
    )
    with TestClient(app) as client:
        deleted = client.delete("/api/v1/allowed-emails?email=guest@gmail.com")
    assert deleted.status_code == 204

    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([None])
    with TestClient(app) as client:
        missing = client.delete("/api/v1/allowed-emails?email=nope@gmail.com")
    assert missing.status_code == 404


def test_upsert_group_student_requires_confirm_reassign() -> None:
    """Reassigning a student already in another group returns 409 until confirm_reassign=true."""
    app = create_app(settings=_make_settings())
    admin = _make_user("superadmin")
    src_group_id = uuid4()
    dst_group_id = uuid4()
    profile_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: admin

    profile_row = {
        "id": profile_id,
        "email": "move.me@kse.org.ua",
        "full_name": "Move Me",
        "role": "student",
        "group_id": src_group_id,
    }

    # 1. Without confirm_reassign -> 409 ALREADY_IN_GROUP with current group metadata
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            {"stream_id": uuid4()},  # get_group_stream_id(dst)
            profile_row,  # get_profile_by_email
            None,  # get_preassigned_student_by_email
            {"id": src_group_id, "name": "BE-1", "stream_code": "BE-2026F"},  # get_group_brief
        ]
    )
    with TestClient(app) as client:
        res_block = client.post(
            f"/api/v1/groups/{dst_group_id}/students",
            json={"email": "move.me@kse.org.ua", "full_name": "Move Me"},
        )
    assert res_block.status_code == 409
    details = res_block.json()["error"]["details"]
    assert details["reason"] == "ALREADY_IN_GROUP"
    assert details["current_group_name"] == "BE-1"
    assert details["current_stream_code"] == "BE-2026F"

    # 2. With confirm_reassign=True -> 200 and moves profile to dst_group_id
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            {"stream_id": uuid4()},  # get_group_stream_id(dst)
            profile_row,  # get_profile_by_email
            None,  # get_preassigned_student_by_email
            {"full_name": "Move Me"},  # assign_profile_to_group
            None,  # upsert_preassigned_student
        ]
    )
    with TestClient(app) as client:
        res_ok = client.post(
            f"/api/v1/groups/{dst_group_id}/students",
            json={
                "email": "move.me@kse.org.ua",
                "full_name": "Move Me",
                "confirm_reassign": True,
            },
        )
    assert res_ok.status_code == 200
    assert res_ok.json()["group_id"] == str(dst_group_id)
    assert res_ok.json()["status"] == "registered"


def test_users_list_escapes_ilike_wildcards_and_applies_limit() -> None:
    """GET /api/v1/users escapes \\, %, _ for ILIKE ESCAPE '\\' and applies LIMIT."""
    app = create_app(settings=_make_settings())
    admin = _make_user("superadmin")
    app.dependency_overrides[get_current_user] = lambda: admin
    conn = _FakeAsyncConnection([[]])
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.get("/api/v1/users", params={"q": r"a_b%c\d", "limit": 25})

    assert res.status_code == 200
    query, params = conn.executed[0]
    assert "ILIKE %s ESCAPE '\\'" in query
    assert "LIMIT %s" in query
    assert params == (r"%a\_b\%c\\d%", r"%a\_b\%c\\d%", 25)


def test_duplicate_moodle_assignment_id_returns_409_with_specific_message() -> None:
    """UniqueViolation on uq_stream_assignments_stream_moodle returns descriptive 409."""
    app = create_app(settings=_make_settings())
    admin = _make_user("superadmin")
    stream_id = uuid4()
    assignment_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: admin

    uv_create = UniqueViolation(
        'duplicate key value violates unique constraint "uq_stream_assignments_stream_moodle"'
    )
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [{"exists": True}, uv_create]
    )
    with TestClient(app) as client:
        res_create = client.post(
            f"/api/v1/streams/{stream_id}/assignments",
            json={"title": "PR-10", "moodle_assignment_id": 777},
        )
    assert res_create.status_code == 409
    assert "Moodle assignment" in res_create.json()["error"]["message"]

    uv_update = UniqueViolation(
        'duplicate key value violates unique constraint "uq_stream_assignments_stream_moodle"'
    )
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [_assignment_row(assignment_id, stream_id, "PR-10"), uv_update]
    )
    with TestClient(app) as client:
        res_update = client.patch(
            f"/api/v1/streams/assignments/{assignment_id}",
            json={"moodle_assignment_id": 777},
        )
    assert res_update.status_code == 409
    assert "Moodle assignment" in res_update.json()["error"]["message"]
