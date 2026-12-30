"""Unit and API tests for Wave 3 Stage B (stream moodle_course_id & assignment sync)."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from app.infra.auth import CurrentUser, get_current_user
from app.infra.config import Settings
from app.infra.db import get_db_conn
from app.infra.errors import AppError, ErrorCode
from app.infra.moodle import MoodleClient
from app.infra.permissions import ROLE_PERMISSIONS, Permission
from app.main import create_app
from app.modules.groups.roster_import.moodle_parser import parse_moodle_enrolled_users
from app.modules.groups.roster_import.types import MAX_CSV_ROWS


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


def test_parse_moodle_enrolled_users_filters_staff_and_suspended() -> None:
    """Adapter keeps active students only, deduplicates groups, and rejects empty/staff-only."""
    raw_users = [
        {
            "email": "teacher@kse.org.ua",
            "firstname": "Vadym",
            "lastname": "Katsel",
            "roles": [{"shortname": "editingteacher"}, {"shortname": "student"}],
            "groups": [{"name": "G1"}],
        },
        {
            "email": "assistant@kse.org.ua",
            "firstname": "TA",
            "lastname": "One",
            "roles": [{"shortname": "teacher"}],
            "groups": [],
        },
        {
            "email": "mgr@kse.org.ua",
            "fullname": "Course Manager",
            "roles": [{"shortname": "manager"}],
            "groups": [],
        },
        {
            "email": "creator@kse.org.ua",
            "fullname": "Course Creator",
            "roles": [{"shortname": "coursecreator"}],
            "groups": [],
        },
        {
            "email": "observer@kse.org.ua",
            "fullname": "Guest Observer",
            "roles": [{"shortname": "observer"}],
            "groups": [],
        },
        {
            "email": "suspended@kse.org.ua",
            "firstname": "Old",
            "lastname": "Student",
            "suspended": True,
            "roles": [{"shortname": "student"}],
            "groups": [{"name": "G1"}],
        },
        {
            "email": "  Alice@KSE.org.ua ",
            "firstname": "Alice",
            "lastname": "Smith",
            "roles": [{"shortname": "student"}],
            "groups": [{"name": "G1"}, {"name": "g1"}, {"name": "G2"}],
        },
        {
            "email": "bob@kse.org.ua",
            "fullname": "Bob Jones",
            "roles": [{"shortname": "student"}],
            "groups": [],
        },
    ]

    parsed = parse_moodle_enrolled_users(raw_users)
    assert len(parsed) == 2
    assert parsed[0].email == "alice@kse.org.ua"
    assert parsed[0].full_name == "Alice Smith"
    assert parsed[0].group_names == ("G1", "G2")
    assert parsed[0].raw_group == "G1, G2"
    assert parsed[1].email == "bob@kse.org.ua"
    assert parsed[1].full_name == "Bob Jones"
    assert parsed[1].group_names == ()

    with pytest.raises(AppError) as exc_empty:
        parse_moodle_enrolled_users([raw_users[0], raw_users[5]])
    assert exc_empty.value.status_code == 400

    # suspended="0" is active; malformed non-list roles/groups do not crash
    edge_users = [
        {
            "email": "edge@kse.org.ua",
            "firstname": "Edge",
            "lastname": "User",
            "suspended": "0",
            "roles": "invalid-not-a-list",
            "groups": {"unexpected": "dict"},
        }
    ]
    edge_parsed = parse_moodle_enrolled_users(edge_users)
    assert len(edge_parsed) == 1
    assert edge_parsed[0].email == "edge@kse.org.ua"
    assert edge_parsed[0].group_names == ()

    # > MAX_CSV_ROWS raises 400
    too_many = [
        {
            "email": f"s{i}@kse.org.ua",
            "firstname": "S",
            "lastname": str(i),
            "roles": [{"shortname": "student"}],
            "groups": [{"name": "G1"}],
        }
        for i in range(MAX_CSV_ROWS + 1)
    ]
    with pytest.raises(AppError) as exc_many:
        parse_moodle_enrolled_users(too_many)
    assert exc_many.value.status_code == 400


def test_import_stream_moodle_rbac_and_dry_run_and_commit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """POST /streams/{id}/import-moodle enforces RBAC, filters staff, previews and commits."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    other_stream_id = uuid4()
    g1_id = uuid4()
    new_group_id = uuid4()

    # 1. Student -> 403
    app.dependency_overrides[get_current_user] = lambda: _make_user("student")
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        assert (
            client.post(
                f"/api/v1/streams/{stream_id}/import-moodle",
                json={"dry_run": True},
            ).status_code
            == 403
        )

    # 2. Teacher on foreign stream -> 403
    app.dependency_overrides[get_current_user] = lambda: _make_user("teacher")
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [[{"stream_id": other_stream_id}]]
    )
    with TestClient(app) as client:
        assert (
            client.post(
                f"/api/v1/streams/{stream_id}/import-moodle",
                json={"dry_run": True},
            ).status_code
            == 403
        )

    # 3. Unlinked stream (moodle_course_id is None) -> 400
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],
            {"id": stream_id, "moodle_course_id": None},
        ]
    )
    with TestClient(app) as client:
        res_unlinked = client.post(
            f"/api/v1/streams/{stream_id}/import-moodle",
            json={"dry_run": True},
        )
    assert res_unlinked.status_code == 400

    # Mock Moodle enrolled users
    enrolled = [
        {
            "email": "teacher@kse.org.ua",
            "firstname": "T",
            "lastname": "One",
            "roles": [{"shortname": "editingteacher"}],
            "groups": [{"name": "G1"}],
        },
        {
            "email": "s1@kse.org.ua",
            "firstname": "Ivan",
            "lastname": "One",
            "roles": [{"shortname": "student"}],
            "groups": [{"name": "G-New"}],
        },
        {
            "email": "s2@kse.org.ua",
            "firstname": "Olena",
            "lastname": "Two",
            "roles": [{"shortname": "student"}],
            "groups": [],
        },
        {
            "email": "s3@kse.org.ua",
            "firstname": "Petro",
            "lastname": "Three",
            "roles": [{"shortname": "student"}],
            "groups": [{"name": "G1"}, {"name": "G-New"}],
        },
    ]

    async def _fake_enrolled(
        self: MoodleClient, token: str, course_id: int
    ) -> list[dict[str, Any]]:
        assert course_id == 4338
        return enrolled

    monkeypatch.setattr(MoodleClient, "get_enrolled_users", _fake_enrolled)

    # 4. dry_run=True -> detects G-New, reports MISSING_GROUP and MULTIPLE_GROUPS, no-store header
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],  # ensure_stream_access
            {"id": stream_id, "moodle_course_id": 4338},  # get_stream_moodle_link
            [{"id": g1_id, "name": "G1", "is_active": True}],  # list_stream_groups_minimal
            [{"stream_id": stream_id}],  # get_teacher_stream_ids (students_manage)
            [{"id": g1_id}],  # accessible groups in stream
            [],  # get_profiles_by_emails
            [],  # get_preassigned_by_emails
        ]
    )
    with TestClient(app) as client:
        res_dry = client.post(
            f"/api/v1/streams/{stream_id}/import-moodle",
            headers={"X-Moodle-Token": "tok_valid_123456"},
            json={"dry_run": True},
        )
    assert res_dry.status_code == 200
    assert res_dry.headers["cache-control"] == "private, no-store"
    p_dry = res_dry.json()
    assert p_dry["total_rows"] == 3
    assert p_dry["valid_rows"] == 1
    assert p_dry["created_count"] == 1
    assert [(dg["csv_name"], dg["action"]) for dg in p_dry["detected_groups"]] == [
        ("G-New", "create")
    ]
    assert {i["code"] for i in p_dry["issues"]} == {
        "MISSING_GROUP",
        "MULTIPLE_GROUPS",
    }

    # 5. dry_run=False with empty group_mapping -> auto-creates G-New and bulk-upserts s1
    conn_commit = _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],  # ensure_stream_access
            {"id": stream_id, "moodle_course_id": 4338},  # get_stream_moodle_link
            [{"id": g1_id, "name": "G1", "is_active": True}],  # list_stream_groups_minimal
            [{"stream_id": stream_id}],  # get_teacher_stream_ids (students_manage)
            [{"id": g1_id}],  # accessible groups in stream
            [],  # get_profiles_by_emails
            [],  # get_preassigned_by_emails
            None,  # create_group_if_missing SELECT existing -> absent
            {"id": new_group_id},  # create_group_if_missing INSERT groups
            None,  # create_group_if_missing INSERT teacher_groups
            None,  # bulk_upsert_preassigned_students
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_commit
    with TestClient(app) as client:
        res_commit = client.post(
            f"/api/v1/streams/{stream_id}/import-moodle",
            headers={"X-Moodle-Token": "tok_valid_123456"},
            json={"dry_run": False},
        )
    assert res_commit.status_code == 200
    p_commit = res_commit.json()
    assert p_commit["created_groups"] == ["G-New"]
    assert p_commit["created_count"] == 1
    assert p_commit["skipped_count"] == 2
    assert any("INSERT INTO public.preassigned_students" in q for q, _ in conn_commit.executed)

    # 6. Missing Moodle token (no header, no saved credential) -> 424 MOODLE_TOKEN_REQUIRED
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],  # ensure_stream_access
            {"id": stream_id, "moodle_course_id": 4338},  # get_stream_moodle_link
            None,  # resolve_moodle_token SELECT -> none
        ]
    )
    with TestClient(app) as client:
        res_notok = client.post(
            f"/api/v1/streams/{stream_id}/import-moodle",
            json={"dry_run": True},
        )
    assert res_notok.status_code == 424
    assert res_notok.json()["error"]["code"] == ErrorCode.MOODLE_TOKEN_REQUIRED

    # 7. Teacher without CSV_CREATE_GROUPS attempting __create__ -> 403
    monkeypatch.setitem(
        ROLE_PERMISSIONS,
        "teacher",
        ROLE_PERMISSIONS["teacher"] - {Permission.CSV_CREATE_GROUPS},
    )
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],  # ensure_stream_access
            {"id": stream_id, "moodle_course_id": 4338},  # get_stream_moodle_link
            [{"id": g1_id, "name": "G1", "is_active": True}],  # list_stream_groups_minimal
            [{"stream_id": stream_id}],  # get_teacher_stream_ids
            [{"id": g1_id}],  # accessible groups
        ]
    )
    with TestClient(app) as client:
        res_nocreate = client.post(
            f"/api/v1/streams/{stream_id}/import-moodle",
            headers={"X-Moodle-Token": "tok_valid_123456"},
            json={"dry_run": True, "group_mapping": {"G-New": "__create__"}},
        )
    assert res_nocreate.status_code == 403
    assert res_nocreate.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE
