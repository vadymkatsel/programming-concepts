"""Unit and API tests for Wave 3 Stage B (stream moodle_course_id & assignment sync)."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from fastapi.testclient import TestClient

from app.infra.auth import CurrentUser, get_current_user
from app.infra.config import Settings
from app.infra.db import get_db_conn
from app.infra.errors import ErrorCode
from app.main import create_app


class _FakeCursor:
    def __init__(self, script: list[Any]) -> None:
        self._script = script
        self._current: Any = None
        self.executed: list[tuple[str, Any]] = []

    async def execute(self, query: Any, params: Any = None) -> None:
        self.executed.append((str(query), params))
        self._current = self._script.pop(0) if self._script else None

    async def fetchone(self) -> dict[str, Any] | None:
        assert self._current is None or isinstance(self._current, dict)
        return self._current

    async def fetchall(self) -> list[dict[str, Any]]:
        assert isinstance(self._current, list)
        return self._current


class _FakeAsyncConnection:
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
        supabase_jwt_secret="test-super-secret-jwt-key-with-at-least-32-bytes",
        supabase_url="https://example.supabase.co",
        allowed_email_domain="kse.org.ua",
    )


def _make_user(role: str, *, user_id: UUID | None = None) -> CurrentUser:
    return CurrentUser(
        id=user_id or uuid4(),
        email=f"{role}@kse.org.ua",
        full_name=f"Test {role}",
        avatar_url=None,
        role=role,  # type: ignore[arg-type]
        group_id=uuid4() if role == "student" else None,
    )


def _stream_row(stream_id: UUID, *, moodle_course_id: int | None = None) -> dict[str, Any]:
    return {
        "id": stream_id,
        "code": "BE-2026F",
        "name": "BE Fall 2026",
        "academic_term": "2026-fall",
        "content_slug": "be",
        "moodle_course_id": moodle_course_id,
        "is_archived": False,
        "created_at": datetime.now(UTC),
        "groups_count": 0,
        "students_count": 0,
    }


def _assignment_row(
    assignment_id: UUID,
    stream_id: UUID,
    *,
    title: str,
    moodle_assignment_id: int | None = None,
    max_grade: float = 100.0,
    sort_order: int = 1,
) -> dict[str, Any]:
    return {
        "id": assignment_id,
        "stream_id": stream_id,
        "work_type": "Assignment",
        "title": title,
        "moodle_assignment_id": moodle_assignment_id,
        "max_grade": max_grade,
        "sort_order": sort_order,
        "is_active": True,
        "created_at": datetime.now(UTC),
    }


def test_stream_moodle_course_id_create_update_and_validation() -> None:
    """Superadmin can set and clear moodle_course_id; invalid <= 0 fails with 422."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    app.dependency_overrides[get_current_user] = lambda: _make_user("superadmin")

    # 1. Invalid moodle_course_id = 0 -> 422
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        bad_res = client.post(
            "/api/v1/streams",
            json={
                "code": "BE-2026F",
                "name": "BE Fall 2026",
                "academic_term": "2026-fall",
                "moodle_course_id": 0,
            },
        )
    assert bad_res.status_code == 422

    # 2. Create with moodle_course_id = 456
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [_stream_row(stream_id, moodle_course_id=456)]
    )
    with TestClient(app) as client:
        create_res = client.post(
            "/api/v1/streams",
            json={
                "code": "BE-2026F",
                "name": "BE Fall 2026",
                "academic_term": "2026-fall",
                "content_slug": "be",
                "moodle_course_id": 456,
            },
        )
    assert create_res.status_code == 201
    assert create_res.json()["moodle_course_id"] == 456

    # 3. Clear moodle_course_id to null via PATCH
    conn_patch = _FakeAsyncConnection(
        [{"id": stream_id}, _stream_row(stream_id, moodle_course_id=None)]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_patch
    with TestClient(app) as client:
        patch_res = client.patch(
            f"/api/v1/streams/{stream_id}",
            json={"moodle_course_id": None},
        )
    assert patch_res.status_code == 200
    assert patch_res.json()["moodle_course_id"] is None
    assert "moodle_course_id" in conn_patch.executed[0][0]


def test_sync_moodle_assignments_rbac_and_validation() -> None:
    """Students -> 403; teachers on foreign streams -> 403; duplicate IDs -> 422."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    other_stream_id = uuid4()

    # 1. Student blocked
    app.dependency_overrides[get_current_user] = lambda: _make_user("student")
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        res_student = client.post(
            f"/api/v1/streams/{stream_id}/assignments/sync-moodle",
            json={"items": [{"moodle_assignment_id": 101, "title": "HW1"}]},
        )
    assert res_student.status_code == 403
    assert res_student.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE

    # 2. Teacher on foreign stream -> 403
    app.dependency_overrides[get_current_user] = lambda: _make_user("teacher")
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [[{"stream_id": other_stream_id}]]
    )
    with TestClient(app) as client:
        res_foreign = client.post(
            f"/api/v1/streams/{stream_id}/assignments/sync-moodle",
            json={"items": [{"moodle_assignment_id": 101, "title": "HW1"}]},
        )
    assert res_foreign.status_code == 403
    assert res_foreign.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE

    # 3. Duplicate moodle_assignment_id -> 422
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        res_dup = client.post(
            f"/api/v1/streams/{stream_id}/assignments/sync-moodle",
            json={
                "items": [
                    {"moodle_assignment_id": 101, "title": "HW1"},
                    {"moodle_assignment_id": 101, "title": "HW1 duplicate"},
                ]
            },
        )
    assert res_dup.status_code == 422


def test_sync_moodle_assignments_creates_and_maps_existing() -> None:
    """Authorized teacher maps existing assignments (preserving title) and creates new ones."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    existing_custom_id = uuid4()
    existing_matched_id = uuid4()
    new_id = uuid4()

    app.dependency_overrides[get_current_user] = lambda: _make_user("teacher")

    existing_rows = [
        _assignment_row(
            existing_custom_id,
            stream_id,
            title="Власна назва ПР1",
            moodle_assignment_id=None,
            max_grade=10.0,
            sort_order=1,
        ),
        _assignment_row(
            existing_matched_id,
            stream_id,
            title="Practice 2",
            moodle_assignment_id=202,
            max_grade=10.0,
            sort_order=2,
        ),
    ]
    updated_custom = _assignment_row(
        existing_custom_id,
        stream_id,
        title="Власна назва ПР1",
        moodle_assignment_id=201,
        max_grade=15.0,
        sort_order=1,
    )
    updated_matched = _assignment_row(
        existing_matched_id,
        stream_id,
        title="Practice 2",
        moodle_assignment_id=202,
        max_grade=20.0,
        sort_order=2,
    )
    created_new = _assignment_row(
        new_id,
        stream_id,
        title="Practice 3",
        moodle_assignment_id=203,
        max_grade=12.0,
        sort_order=3,
    )

    conn = _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],  # get_teacher_stream_ids
            {"exists": True},  # stream_exists
            existing_rows,  # list_stream_assignments (initial)
            updated_custom,  # update_assignment (explicit target)
            updated_matched,  # update_assignment (auto-matched by moodle_assignment_id)
            created_new,  # create_assignment (new item)
            [updated_custom, updated_matched, created_new],  # refreshed list
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/streams/{stream_id}/assignments/sync-moodle",
            json={
                "items": [
                    {
                        "moodle_assignment_id": 201,
                        "title": "Moodle PR1",
                        "max_grade": 15.0,
                        "target_assignment_id": str(existing_custom_id),
                    },
                    {
                        "moodle_assignment_id": 202,
                        "title": "Practice 2 renamed in Moodle",
                        "max_grade": 20.0,
                    },
                    {
                        "moodle_assignment_id": 203,
                        "title": "Practice 3",
                        "max_grade": 12.0,
                    },
                ]
            },
        )

    assert res.status_code == 200
    payload = res.json()
    assert payload["created_count"] == 1
    assert payload["updated_count"] == 2
    titles = [a["title"] for a in payload["assignments"]]
    assert titles == ["Власна назва ПР1", "Practice 2", "Practice 3"]
    # Verify sort_order for new item incremented from max(1,2)=2 -> 3
    insert_calls = [p for q, p in conn.executed if "INSERT INTO public.stream_assignments" in q]
    assert len(insert_calls) == 1
    assert insert_calls[0][5] == 3


def test_sync_moodle_assignments_rejects_overlapping_target_and_moodle_id_collision() -> None:
    """Reject 409 when auto-match collides with explicit target or existing moodle_assignment_id."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    a1_id = uuid4()
    a2_id = uuid4()

    app.dependency_overrides[get_current_user] = lambda: _make_user("teacher")

    existing_rows = [
        _assignment_row(
            a1_id,
            stream_id,
            title="Practice 1",
            moodle_assignment_id=None,
            sort_order=1,
        ),
        _assignment_row(
            a2_id,
            stream_id,
            title="Practice 2",
            moodle_assignment_id=502,
            sort_order=2,
        ),
    ]

    # 1. Item 1 auto-matches Practice 1 by title; Item 2 explicitly targets Practice 1 -> 409
    updated_a1 = _assignment_row(
        a1_id, stream_id, title="Practice 1", moodle_assignment_id=501, sort_order=1
    )
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],
            {"exists": True},
            existing_rows,
            updated_a1,
        ]
    )
    with TestClient(app) as client:
        res_overlap = client.post(
            f"/api/v1/streams/{stream_id}/assignments/sync-moodle",
            json={
                "items": [
                    {"moodle_assignment_id": 501, "title": "Practice 1"},
                    {
                        "moodle_assignment_id": 503,
                        "title": "Other",
                        "target_assignment_id": str(a1_id),
                    },
                ]
            },
        )
    assert res_overlap.status_code == 409
    assert res_overlap.json()["error"]["code"] == ErrorCode.CONFLICT

    # 2. Explicitly map Practice 1 to moodle_assignment_id=502 already held by Practice 2 -> 409
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],
            {"exists": True},
            existing_rows,
        ]
    )
    with TestClient(app) as client:
        res_collide = client.post(
            f"/api/v1/streams/{stream_id}/assignments/sync-moodle",
            json={
                "items": [
                    {
                        "moodle_assignment_id": 502,
                        "title": "Practice 1",
                        "target_assignment_id": str(a1_id),
                    }
                ]
            },
        )
    assert res_collide.status_code == 409
    assert res_collide.json()["error"]["code"] == ErrorCode.CONFLICT
