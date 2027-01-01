"""Tests for P0-06a Moodle CSV import (group/stream, dry-run, batch SQL) and bulk-detach."""

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.infra.auth import CurrentUser, get_current_user
from app.infra.config import Settings
from app.infra.db import get_db_conn
from app.infra.errors import AppError
from app.infra.permissions import ROLE_PERMISSIONS, Permission
from app.main import create_app
from app.modules.groups.repositories import roster as roster_repo
from app.modules.groups.roster_import.csv_parser import parse_moodle_csv
from app.modules.groups.roster_import.types import MAX_CSV_BYTES, MAX_CSV_ROWS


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


def _make_user(role: str, email: str | None = None) -> CurrentUser:
    return CurrentUser(
        id=uuid4(),
        email=email or f"{role}@kse.org.ua",
        full_name=f"Test {role}",
        avatar_url=None,
        role=role,  # type: ignore[arg-type]
        group_id=uuid4() if role == "student" else None,
    )


def _bom_csv(content: str) -> bytes:
    return ("\ufeff" + content).encode("utf-8")


# ---------------------------------------------------------------------------
# 1. Pure Parser Tests (UTF-8 BOM, quoting, limits, binary rejection)
# ---------------------------------------------------------------------------


def test_parse_moodle_csv_with_bom_quotes_and_crlf() -> None:
    """Parser handles UTF-8 BOM, CRLF, and comma-separated quoted Groups."""
    raw = _bom_csv(
        '"First name","Last name","Email address",Groups\r\n'
        '"Олена","Коваленко","  O.Kovalenko@KSE.ORG.UA ","BE-1"\r\n'
        '"Іван","Петренко","i.petrenko@kse.org.ua","Group 1, Group 2"\r\n'
        ',,,\r\n'
    )
    rows = parse_moodle_csv(raw, require_groups_column=True)
    assert len(rows) == 2
    assert rows[0].email == "o.kovalenko@kse.org.ua"
    assert rows[0].full_name == "Олена Коваленко"
    assert rows[0].group_names == ("BE-1",)
    assert rows[1].group_names == ("Group 1", "Group 2")


def test_parse_moodle_csv_rejects_bad_files_and_limits() -> None:
    """Parser rejects empty, oversized, binary/xlsx, invalid UTF-8, >500 rows, missing headers."""
    with pytest.raises(AppError):
        parse_moodle_csv(b"")

    with pytest.raises(AppError):
        parse_moodle_csv(b"a" * (MAX_CSV_BYTES + 1))

    with pytest.raises(AppError):
        parse_moodle_csv(b"PK\x03\x04fake-xlsx-bytes")

    with pytest.raises(AppError):
        parse_moodle_csv(b"\xff\xfeinvalid-utf8")

    with pytest.raises(AppError):
        parse_moodle_csv(_bom_csv('"First name","Last name"\n"A","B"\n'))

    with pytest.raises(AppError):
        parse_moodle_csv(
            _bom_csv('"Email address"\n"a@kse.org.ua"\n'),
            require_groups_column=True,
        )

    too_many_lines = ['"First name","Last name","Email address",Groups'] + [
        f'"S{i}","L","s{i}@kse.org.ua","BE-1"' for i in range(MAX_CSV_ROWS + 1)
    ]
    with pytest.raises(AppError) as exc_info:
        parse_moodle_csv(_bom_csv("\n".join(too_many_lines)), require_groups_column=True)
    assert str(MAX_CSV_ROWS) in exc_info.value.message


# ---------------------------------------------------------------------------
# 2. RBAC Matrix on All 3 New Endpoints
# ---------------------------------------------------------------------------


def test_student_forbidden_on_csv_and_bulk_detach() -> None:
    """Student gets 403 FORBIDDEN_ROLE on group CSV, stream CSV, and bulk-detach."""
    app = create_app(settings=_make_settings())
    student = _make_user("student")
    app.dependency_overrides[get_current_user] = lambda: student
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])

    csv_bytes = _bom_csv(
        '"First name","Last name","Email address",Groups\n"A","B","a@kse.org.ua","BE-1"\n'
    )
    with TestClient(app) as client:
        r1 = client.post(
            f"/api/v1/groups/{uuid4()}/import-csv",
            files={"file": ("roster.csv", csv_bytes, "text/csv")},
        )
        r2 = client.post(
            f"/api/v1/streams/{uuid4()}/import-csv",
            files={"file": ("roster.csv", csv_bytes, "text/csv")},
        )
        r3 = client.post(
            f"/api/v1/groups/{uuid4()}/students/bulk-detach",
            json={"emails": ["a@kse.org.ua"]},
        )

    assert r1.status_code == 403
    assert r2.status_code == 403
    assert r3.status_code == 403


def test_teacher_forbidden_on_foreign_stream_and_without_create_permission(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Teacher gets 403 on foreign stream and when CSV_CREATE_GROUPS is revoked."""
    app = create_app(settings=_make_settings())
    stream_a = uuid4()
    stream_b = uuid4()
    group_a = uuid4()
    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher

    csv_bytes = _bom_csv(
        '"First name","Last name","Email address",Groups\n"A","B","a@kse.org.ua","NewGroup"\n'
    )

    # Foreign stream -> 403
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [[{"stream_id": stream_a}]]
    )
    with TestClient(app) as client:
        foreign = client.post(
            f"/api/v1/streams/{stream_b}/import-csv",
            files={"file": ("roster.csv", csv_bytes, "text/csv")},
            data={"dry_run": "true"},
        )
    assert foreign.status_code == 403

    # Revoke CSV_CREATE_GROUPS in 1 line -> __create__ returns 403
    monkeypatch.setitem(
        ROLE_PERMISSIONS,
        "teacher",
        ROLE_PERMISSIONS["teacher"] - {Permission.CSV_CREATE_GROUPS},
    )
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [
            [{"stream_id": stream_a}],  # ensure_stream_access
            {"exists": True},  # stream_exists
            [{"id": group_a, "name": "BE-1", "is_active": True}],  # list_stream_groups_minimal
            [{"stream_id": stream_a}],  # get_accessible_group_ids: stream_ids
            [{"id": group_a}],  # get_accessible_group_ids: groups
        ]
    )
    with TestClient(app) as client:
        denied_create = client.post(
            f"/api/v1/streams/{stream_a}/import-csv",
            files={"file": ("roster.csv", csv_bytes, "text/csv")},
            data={"dry_run": "true", "group_mapping": json.dumps({"NewGroup": "__create__"})},
        )
    assert denied_create.status_code == 403


# ---------------------------------------------------------------------------
# 3. Stream Dry-Run Issues & Group Commit Batch Efficiency
# ---------------------------------------------------------------------------


def test_stream_csv_dry_run_surfaces_all_issues_and_writes_nothing() -> None:
    """dry_run=true reports every issue code cleanly without executing INSERT/UPDATE."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    other_group_id = uuid4()
    group_be1_id = uuid4()
    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher

    csv_bytes = _bom_csv(
        '"First name","Last name","Email address",Groups\n'
        '"Valid","One","valid@kse.org.ua","BE-1"\n'
        '"Bad","Email","not-an-email","BE-1"\n'
        '"Dup","Row","valid@kse.org.ua","BE-1"\n'
        '"Ext","Blocked","guest@gmail.com","BE-1"\n'
        '"Ext","Allowed","invited@gmail.com","BE-1"\n'
        '"Teach","User","prof@kse.org.ua","BE-1"\n'
        '"Foreign","Stud","foreign@kse.org.ua","BE-1"\n'
        '"Multi","Group","multi@kse.org.ua","BE-1, BE-2"\n'
        '"No","Group","nogroup@kse.org.ua",""\n'
        '"Auto","Create","autocreate@kse.org.ua","Group 99"\n'
        '"Skip","Group","skipgroup@kse.org.ua","Group Skip"\n'
    )

    conn = _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],  # ensure_stream_access
            {"exists": True},  # stream_exists
            [{"id": group_be1_id, "name": "BE-1", "is_active": True}],  # list_stream_groups_minimal
            [{"stream_id": stream_id}],  # get_accessible_group_ids: stream_ids
            [{"id": group_be1_id}],  # get_accessible_group_ids: groups
            [
                {
                    "norm_email": "prof@kse.org.ua",
                    "id": uuid4(),
                    "email": "prof@kse.org.ua",
                    "full_name": "Prof",
                    "role": "teacher",
                    "group_id": None,
                },
                {
                    "norm_email": "foreign@kse.org.ua",
                    "id": uuid4(),
                    "email": "foreign@kse.org.ua",
                    "full_name": "Foreign",
                    "role": "student",
                    "group_id": other_group_id,
                },
            ],  # get_profiles_by_emails
            [],  # get_preassigned_by_emails
            [{"norm_email": "invited@gmail.com"}],  # get_whitelisted_emails
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/streams/{stream_id}/import-csv",
            files={"file": ("participants.csv", csv_bytes, "text/csv")},
            data={
                "dry_run": "true",
                "group_mapping": json.dumps({"Group Skip": "__skip__"}),
            },
        )

    assert res.status_code == 200
    body = res.json()
    assert body["dry_run"] is True
    # valid@kse.org.ua + invited@gmail.com + autocreate@kse.org.ua (auto-default create)
    assert body["valid_rows"] == 3
    assert body["created_count"] == 3
    detected_actions = {dg["csv_name"]: dg["action"] for dg in body["detected_groups"]}
    assert detected_actions["Group 99"] == "create"
    assert detected_actions["Group Skip"] == "skip"
    issue_codes = {item["code"] for item in body["issues"]}
    assert issue_codes == {
        "INVALID_EMAIL",
        "DUPLICATE_IN_CSV",
        "DISALLOWED_DOMAIN",
        "NON_STUDENT_ACCOUNT",
        "FOREIGN_STREAM",
        "MULTIPLE_GROUPS",
        "MISSING_GROUP",
        "UNMAPPED_GROUP",
    }
    assert not any(
        q.lstrip().startswith(("INSERT", "UPDATE", "DELETE")) for q, _ in conn.executed
    )


def test_group_csv_commit_uses_batch_sql_and_is_idempotent() -> None:
    """Committing 20 students executes O(1) batch SQL queries (<= 8 total), not O(N)."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    group_id = uuid4()
    admin = _make_user("superadmin")
    app.dependency_overrides[get_current_user] = lambda: admin

    lines = ['"First name","Last name","Email address",Groups'] + [
        f'"Student","{i}","s{i}@kse.org.ua","BE-1"' for i in range(20)
    ]
    csv_bytes = _bom_csv("\n".join(lines))

    # First import: 20 new students
    conn = _FakeAsyncConnection(
        [
            {"stream_id": stream_id},  # get_group_stream_id
            [{"id": group_id, "name": "BE-1", "is_active": True}],  # list_stream_groups_minimal
            [],  # get_profiles_by_emails
            [],  # get_preassigned_by_emails
            None,  # bulk_upsert_preassigned_students
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/groups/{group_id}/import-csv",
            files={"file": ("group.csv", csv_bytes, "text/csv")},
            data={"dry_run": "false"},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["created_count"] == 20
    assert body["skipped_count"] == 0
    assert len(conn.executed) <= 8
    assert any("unnest(" in q for q, _ in conn.executed)

    # Second identical import: 20 unchanged (zero INSERT/UPDATE)
    preassigned_rows = [
        {
            "norm_email": f"s{i}@kse.org.ua",
            "email": f"s{i}@kse.org.ua",
            "full_name": f"Student {i}",
            "group_id": group_id,
        }
        for i in range(20)
    ]
    conn2 = _FakeAsyncConnection(
        [
            {"stream_id": stream_id},
            [{"id": group_id, "name": "BE-1", "is_active": True}],
            [],
            preassigned_rows,
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn2
    with TestClient(app) as client:
        res2 = client.post(
            f"/api/v1/groups/{group_id}/import-csv",
            files={"file": ("group.csv", csv_bytes, "text/csv")},
            data={"dry_run": "false"},
        )
    assert res2.status_code == 200
    assert res2.json()["unchanged_count"] == 20
    assert not any(q.lstrip().startswith(("INSERT", "UPDATE")) for q, _ in conn2.executed)


def test_stream_csv_create_mapping_links_teacher_and_skips_mapped_group() -> None:
    """Teacher with CSV_CREATE_GROUPS creates missing group once and links teacher_groups."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    new_group_id = uuid4()
    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher

    csv_bytes = _bom_csv(
        '"First name","Last name","Email address",Groups\n'
        '"A","One","a1@kse.org.ua","Group 1"\n'
        '"B","Two","b2@kse.org.ua","Group 2"\n'
    )
    conn = _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],  # ensure_stream_access
            {"exists": True},  # stream_exists
            [],  # list_stream_groups_minimal
            [{"stream_id": stream_id}],  # get_accessible_group_ids: stream_ids
            [],  # get_accessible_group_ids: groups in stream
            [],  # get_profiles_by_emails
            [],  # get_preassigned_by_emails
            None,  # create_group_if_missing: SELECT existing (none)
            {"id": new_group_id},  # create_group_if_missing: INSERT group RETURNING id
            None,  # create_group_if_missing: INSERT teacher_groups
            None,  # bulk_upsert_preassigned_students
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    mapping = json.dumps({"Group 1": "__create__", "Group 2": "__skip__"})
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/streams/{stream_id}/import-csv",
            files={"file": ("stream.csv", csv_bytes, "text/csv")},
            data={"dry_run": "false", "group_mapping": mapping},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["created_groups"] == ["Group 1"]
    assert body["created_count"] == 1
    assert body["skipped_count"] == 1
    assert any("INSERT INTO public.teacher_groups" in q for q, _ in conn.executed)


# ---------------------------------------------------------------------------
# 4. Bulk-Detach Endpoint
# ---------------------------------------------------------------------------


def test_bulk_detach_group_students_and_non_student_guard() -> None:
    """bulk-detach updates multiple students in 2 batch queries and guards non-students."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    group_id = uuid4()
    admin = _make_user("superadmin")
    app.dependency_overrides[get_current_user] = lambda: admin

    conn = _FakeAsyncConnection(
        [
            {"stream_id": stream_id},  # group exists
            [
                {
                    "norm_email": "s1@kse.org.ua",
                    "id": uuid4(),
                    "email": "s1@kse.org.ua",
                    "full_name": "S1",
                    "role": "student",
                    "group_id": group_id,
                }
            ],  # get_profiles_by_emails
            [{"norm_email": "s1@kse.org.ua"}],  # UPDATE profiles RETURNING
            [{"norm_email": "s2@kse.org.ua"}],  # DELETE preassigned RETURNING
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/groups/{group_id}/students/bulk-detach",
            json={"emails": ["S1@kse.org.ua", "s2@kse.org.ua", "missing@kse.org.ua"]},
        )

    assert res.status_code == 200
    assert res.json() == {
        "detached_count": 2,
        "not_found_emails": ["missing@kse.org.ua"],
    }

    # Superadmin trying to detach a teacher profile in group -> 409 CONFLICT
    conn2 = _FakeAsyncConnection(
        [
            {"stream_id": stream_id},
            [
                {
                    "norm_email": "t@kse.org.ua",
                    "id": uuid4(),
                    "email": "t@kse.org.ua",
                    "full_name": "T",
                    "role": "teacher",
                    "group_id": group_id,
                }
            ],
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn2
    with TestClient(app) as client:
        conflict_res = client.post(
            f"/api/v1/groups/{group_id}/students/bulk-detach",
            json={"emails": ["t@kse.org.ua"]},
        )
    assert conflict_res.status_code == 409


# ---------------------------------------------------------------------------
# 5. Audit Regression Tests
# ---------------------------------------------------------------------------


def test_bulk_assign_profiles_sql_guards_student_role() -> None:
    """bulk_assign_profiles_to_groups must restrict UPDATE to role = 'student' (TOCTOU guard)."""
    conn = _FakeAsyncConnection([])
    asyncio.run(
        roster_repo.bulk_assign_profiles_to_groups(
            conn,  # type: ignore[arg-type]
            [(uuid4(), uuid4(), "Student One")],
        )
    )
    assert len(conn.executed) == 1
    query, _ = conn.executed[0]
    assert "UPDATE public.profiles AS p" in query
    assert "AND p.role = 'student'" in query


def test_bulk_upsert_preassigned_scopes_update_when_accessible_groups_set() -> None:
    """bulk_upsert_preassigned_students guards DO UPDATE against out-of-scope moves."""
    group_id = uuid4()
    scoped_ids = {group_id}

    conn_scoped = _FakeAsyncConnection([])
    asyncio.run(
        roster_repo.bulk_upsert_preassigned_students(
            conn_scoped,  # type: ignore[arg-type]
            [("student@kse.org.ua", "Student One", group_id)],
            accessible_group_ids=scoped_ids,
        )
    )
    assert len(conn_scoped.executed) == 1
    query_scoped, params_scoped = conn_scoped.executed[0]
    assert "ON CONFLICT (email) DO UPDATE SET" in query_scoped
    assert "WHERE public.preassigned_students.group_id IS NULL" in query_scoped
    assert "OR public.preassigned_students.group_id = ANY(%s)" in query_scoped
    assert params_scoped[3] == [group_id]

    conn_admin = _FakeAsyncConnection([])
    asyncio.run(
        roster_repo.bulk_upsert_preassigned_students(
            conn_admin,  # type: ignore[arg-type]
            [("student@kse.org.ua", "Student One", group_id)],
            accessible_group_ids=None,
        )
    )
    assert len(conn_admin.executed) == 1
    query_admin, params_admin = conn_admin.executed[0]
    assert "WHERE public.preassigned_students.group_id" not in query_admin
    assert len(params_admin) == 3


def test_stream_csv_skips_creating_empty_orphaned_group() -> None:
    """A __create__ group whose rows all fail validation must NOT be created in DB."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    group_a_id = uuid4()
    teacher = _make_user("teacher")
    app.dependency_overrides[get_current_user] = lambda: teacher

    csv_bytes = _bom_csv(
        '"First name","Last name","Email address",Groups\n'
        '"Valid","A","valid@kse.org.ua","Group A"\n'
        '"Bad","B","not-an-email","Group B"\n'
        '"Ext","B","guest@gmail.com","Group B"\n'
    )
    conn = _FakeAsyncConnection(
        [
            [{"stream_id": stream_id}],  # ensure_stream_access
            {"exists": True},  # stream_exists
            [],  # list_stream_groups_minimal
            [{"stream_id": stream_id}],  # get_accessible_group_ids: stream_ids
            [],  # get_accessible_group_ids: groups in stream
            [],  # get_profiles_by_emails
            [],  # get_preassigned_by_emails
            [],  # get_whitelisted_emails
            None,  # create_group_if_missing(Group A): SELECT existing (none)
            {"id": group_a_id},  # create_group_if_missing(Group A): INSERT group RETURNING id
            None,  # create_group_if_missing(Group A): INSERT teacher_groups
            None,  # bulk_upsert_preassigned_students
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    mapping = json.dumps({"Group A": "__create__", "Group B": "__create__"})
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/streams/{stream_id}/import-csv",
            files={"file": ("stream.csv", csv_bytes, "text/csv")},
            data={"dry_run": "false", "group_mapping": mapping},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["created_groups"] == ["Group A"]
    assert body["created_count"] == 1
    assert body["skipped_count"] == 2
    insert_group_params = [
        params for q, params in conn.executed if "INSERT INTO public.groups" in q
    ]
    assert len(insert_group_params) == 1
    assert insert_group_params[0] == (stream_id, "Group A")


def test_stream_csv_flags_email_with_embedded_whitespace() -> None:
    """Emails containing embedded whitespace (e.g. from \\t/\\n -> space) fail validation."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    group_id = uuid4()
    admin = _make_user("superadmin")
    app.dependency_overrides[get_current_user] = lambda: admin

    csv_bytes = _bom_csv(
        '"First name","Last name","Email address",Groups\n'
        '"Space","Mail","a b@kse.org.ua","BE-1"\n'
    )
    conn = _FakeAsyncConnection(
        [
            {"exists": True},  # stream_exists
            [{"id": group_id, "name": "BE-1", "is_active": True}],  # list_stream_groups_minimal
            [],  # get_profiles_by_emails
            [],  # get_preassigned_by_emails
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/streams/{stream_id}/import-csv",
            files={"file": ("ws.csv", csv_bytes, "text/csv")},
            data={"dry_run": "true"},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["valid_rows"] == 0
    assert body["skipped_count"] == 1
    assert [item["code"] for item in body["issues"]] == ["INVALID_EMAIL"]


def test_stream_csv_reports_non_student_before_missing_group() -> None:
    """Existing superadmin/teacher rows with empty Groups must report NON_STUDENT_ACCOUNT."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    group_id = uuid4()
    admin = _make_user("superadmin")
    app.dependency_overrides[get_current_user] = lambda: admin

    csv_bytes = _bom_csv(
        '"First name","Last name","Email address",Groups\n'
        '"Admin","One","admin@kse.org.ua",""\n'
        '"Teacher","Two","teacher@kse.org.ua",""\n'
        '"Student","NoGroup","student@kse.org.ua",""\n'
    )
    conn = _FakeAsyncConnection(
        [
            {"exists": True},  # stream_exists
            [{"id": group_id, "name": "BE-1", "is_active": True}],  # list_stream_groups_minimal
            [
                {
                    "norm_email": "admin@kse.org.ua",
                    "id": uuid4(),
                    "email": "admin@kse.org.ua",
                    "full_name": "Admin One",
                    "role": "superadmin",
                    "group_id": None,
                },
                {
                    "norm_email": "teacher@kse.org.ua",
                    "id": uuid4(),
                    "email": "teacher@kse.org.ua",
                    "full_name": "Teacher Two",
                    "role": "teacher",
                    "group_id": None,
                },
            ],  # get_profiles_by_emails
            [],  # get_preassigned_by_emails
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/streams/{stream_id}/import-csv",
            files={"file": ("staff.csv", csv_bytes, "text/csv")},
            data={"dry_run": "true"},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["valid_rows"] == 0
    assert body["skipped_count"] == 3
    by_email = {item["email"]: item["code"] for item in body["issues"]}
    assert by_email == {
        "admin@kse.org.ua": "NON_STUDENT_ACCOUNT",
        "teacher@kse.org.ua": "NON_STUDENT_ACCOUNT",
        "student@kse.org.ua": "MISSING_GROUP",
    }


def test_group_csv_filters_by_groups_column_when_present() -> None:
    """Group import respects populated Groups column, and still allows plain group-only CSVs."""
    app = create_app(settings=_make_settings())
    stream_id = uuid4()
    group_5_id = uuid4()
    group_1_id = uuid4()
    admin = _make_user("superadmin")
    app.dependency_overrides[get_current_user] = lambda: admin

    mixed_csv = _bom_csv(
        '"First name","Last name","Email address",Groups\n'
        '"Match","Five","match@kse.org.ua","Group 5"\n'
        '"Other","One","other@kse.org.ua","Group 1"\n'
        '"Ext","Other","guest@gmail.com","Group 1"\n'
        '"Empty","Row","empty@kse.org.ua",""\n'
        '"Multi","Row","multi@kse.org.ua","Group 1, Group 5"\n'
    )
    conn = _FakeAsyncConnection(
        [
            {"stream_id": stream_id},  # get_group_stream_id
            [
                {"id": group_5_id, "name": "Group 5", "is_active": True},
                {"id": group_1_id, "name": "Group 1", "is_active": True},
            ],  # list_stream_groups_minimal
            [],  # get_profiles_by_emails
            [],  # get_preassigned_by_emails
            [],  # get_whitelisted_emails
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/groups/{group_5_id}/import-csv",
            files={"file": ("mixed.csv", mixed_csv, "text/csv")},
            data={"dry_run": "true"},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["valid_rows"] == 1
    assert body["created_count"] == 1
    assert body["skipped_count"] == 4
    by_email = {item["email"]: item["code"] for item in body["issues"]}
    assert by_email == {
        "other@kse.org.ua": "GROUP_MISMATCH",
        "guest@gmail.com": "GROUP_MISMATCH",
        "empty@kse.org.ua": "MISSING_GROUP",
        "multi@kse.org.ua": "MULTIPLE_GROUPS",
    }

    # Plain CSV without populated Groups column still imports all rows into Group 5
    plain_csv = _bom_csv(
        '"First name","Last name","Email address"\n'
        '"A","One","a@kse.org.ua"\n'
        '"B","Two","b@kse.org.ua"\n'
    )
    conn2 = _FakeAsyncConnection(
        [
            {"stream_id": stream_id},
            [{"id": group_5_id, "name": "Group 5", "is_active": True}],
            [],
            [],
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn2

    with TestClient(app) as client:
        res2 = client.post(
            f"/api/v1/groups/{group_5_id}/import-csv",
            files={"file": ("plain.csv", plain_csv, "text/csv")},
            data={"dry_run": "true"},
        )

    assert res2.status_code == 200
    assert res2.json()["valid_rows"] == 2
    assert res2.json()["created_count"] == 2
    assert res2.json()["skipped_count"] == 0
