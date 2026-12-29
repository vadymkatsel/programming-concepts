"""Unit, validation, and RBAC tests for the courses vertical slice (P1-01 Lite/Beta)."""

from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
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
        self.rowcount: int = 0
        self.executed: list[tuple[str, Any]] = []
        self.executed_many: list[tuple[str, list[Any]]] = []

    async def execute(self, query: Any, params: Any = None) -> None:
        self.executed.append((str(query), params))
        item = self._script.pop(0) if self._script else None
        if isinstance(item, int):
            self.rowcount = item
            self._current = None
        else:
            self._current = item

    async def executemany(self, query: Any, params_seq: Sequence[Any]) -> None:
        params_list = list(params_seq)
        self.executed_many.append((str(query), params_list))
        self.rowcount = len(params_list)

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
        self.executed_many: list[tuple[str, list[Any]]] = []
        self.tx_entries: int = 0
        self.in_tx: bool = False
        self.tx_writes: list[tuple[str, bool]] = []

    @asynccontextmanager
    async def cursor(self) -> AsyncIterator[_FakeCursor]:
        cur = _FakeCursor(self._script)
        try:
            yield cur
        finally:
            for query, params in cur.executed:
                self.executed.append((query, params))
                if query.lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE")):
                    self.tx_writes.append((query, self.in_tx))
            for query, params_list in cur.executed_many:
                self.executed_many.append((query, params_list))
                self.tx_writes.append((query, self.in_tx))

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[None]:
        self.tx_entries += 1
        self.in_tx = True
        try:
            yield
        finally:
            self.in_tx = False


def _make_settings() -> Settings:
    return Settings(
        _env_file=None,
        app_env="test",
        database_url="",
        supabase_jwt_secret="test-super-secret-jwt-key-with-at-least-32-bytes",
        supabase_url="https://example.supabase.co",
        allowed_email_domain="kse.org.ua",
    )


def _make_user(role: str) -> CurrentUser:
    return CurrentUser(
        id=uuid4(),
        email=f"{role}@kse.org.ua",
        full_name=f"Test {role}",
        avatar_url=None,
        role=role,  # type: ignore[arg-type]
        group_id=None,
    )


def _override_row(slug: str, order_index: int, is_visible: bool = True) -> dict[str, Any]:
    return {
        "slug": slug,
        "order_index": order_index,
        "is_visible": is_visible,
        "updated_at": datetime(2026, 12, 29, 9, 0, tzinfo=UTC),
    }


def _make_client(conn: _FakeAsyncConnection, user: CurrentUser | None = None) -> TestClient:
    app = create_app(_make_settings())

    async def _db_override() -> AsyncIterator[_FakeAsyncConnection]:
        yield conn

    app.dependency_overrides[get_db_conn] = _db_override
    if user is not None:
        app.dependency_overrides[get_current_user] = lambda: user

    return TestClient(app)


def test_public_get_course_modules_returns_sorted_overrides_and_cache_header() -> None:
    rows = [
        _override_row("intro/welcome", 0, True),
        _override_row("loops/for-loops", 1, False),
    ]
    conn = _FakeAsyncConnection(script=[rows])

    with _make_client(conn) as client:
        res = client.get("/api/v1/courses/be/modules")

    assert res.status_code == 200
    assert res.headers["cache-control"] == "public, s-maxage=120, stale-while-revalidate=300"
    payload = res.json()
    assert payload["content_slug"] == "be"
    assert [item["slug"] for item in payload["overrides"]] == [
        "intro/welcome",
        "loops/for-loops",
    ]
    assert [item["order_index"] for item in payload["overrides"]] == [0, 1]
    assert [item["is_visible"] for item in payload["overrides"]] == [True, False]
    assert conn.tx_entries == 0
    assert len(conn.executed) == 1
    query, params = conn.executed[0]
    assert "WHERE content_slug = %s" in query
    assert "ORDER BY order_index ASC, slug ASC" in query
    assert params == ("be",)


def test_public_get_course_modules_empty_and_fresh_no_store() -> None:
    conn = _FakeAsyncConnection(script=[[]])

    with _make_client(conn) as client:
        res = client.get("/api/v1/courses/ebd/modules?fresh=true")

    assert res.status_code == 200
    assert res.headers["cache-control"] == "no-store"
    assert res.json() == {"content_slug": "ebd", "overrides": []}


@pytest.mark.parametrize("bad_slug", ["BE", "be space", "be%20space", "-be"])
def test_invalid_content_slug_returns_422(bad_slug: str) -> None:
    conn = _FakeAsyncConnection(script=[[]])
    with _make_client(conn) as client:
        res = client.get(f"/api/v1/courses/{bad_slug}/modules")
    assert res.status_code == 422
    assert res.json()["error"]["code"] == ErrorCode.VALIDATION_ERROR


def test_content_slug_with_slash_is_rejected() -> None:
    conn = _FakeAsyncConnection(script=[[]])
    with _make_client(conn) as client:
        res = client.get("/api/v1/courses/be/x/modules")
    assert res.status_code in {404, 422}
    assert conn.executed == []


def test_reorder_and_reset_require_auth() -> None:
    payload = {"items": [{"slug": "intro/welcome", "order_index": 0, "is_visible": True}]}
    with _make_client(_FakeAsyncConnection()) as client:
        patch_res = client.patch("/api/v1/courses/be/modules/reorder", json=payload)
        delete_res = client.delete("/api/v1/courses/be/modules/overrides")

    assert patch_res.status_code == 401
    assert patch_res.json()["error"]["code"] == ErrorCode.UNAUTHORIZED
    assert delete_res.status_code == 401
    assert delete_res.json()["error"]["code"] == ErrorCode.UNAUTHORIZED


def test_student_forbidden_on_reorder_and_reset() -> None:
    payload = {"items": [{"slug": "intro/welcome", "order_index": 0, "is_visible": True}]}
    student = _make_user("student")
    with _make_client(_FakeAsyncConnection(), user=student) as client:
        patch_res = client.patch("/api/v1/courses/be/modules/reorder", json=payload)
        delete_res = client.delete("/api/v1/courses/be/modules/overrides")

    assert patch_res.status_code == 403
    assert patch_res.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE
    assert delete_res.status_code == 403
    assert delete_res.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE


def test_teacher_forbidden_on_foreign_course() -> None:
    payload = {"items": [{"slug": "intro/welcome", "order_index": 0, "is_visible": True}]}
    teacher = _make_user("teacher")

    patch_conn = _FakeAsyncConnection(script=[None])
    with _make_client(patch_conn, user=teacher) as client:
        patch_res = client.patch("/api/v1/courses/math/modules/reorder", json=payload)

    assert patch_res.status_code == 403
    assert patch_res.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE
    assert patch_conn.tx_entries == 0
    assert patch_conn.executed_many == []
    scope_sql, scope_params = patch_conn.executed[0]
    assert "public.teacher_groups" in scope_sql
    assert "g.is_active = TRUE" in scope_sql
    assert "s.is_archived = FALSE" in scope_sql
    assert scope_params == (teacher.id, "math")

    delete_conn = _FakeAsyncConnection(script=[None])
    with _make_client(delete_conn, user=teacher) as client:
        delete_res = client.delete("/api/v1/courses/math/modules/overrides")

    assert delete_res.status_code == 403
    assert delete_res.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE
    assert delete_conn.tx_entries == 0


def test_teacher_allowed_on_own_course_reorder_and_reset() -> None:
    teacher = _make_user("teacher")
    payload = {
        "items": [
            {"slug": "loops/for-loops", "order_index": 0, "is_visible": True},
            {"slug": "intro/welcome", "order_index": 1, "is_visible": False},
        ]
    }
    updated_rows = [
        _override_row("loops/for-loops", 0, True),
        _override_row("intro/welcome", 1, False),
    ]

    patch_conn = _FakeAsyncConnection(script=[{"?column?": 1}, updated_rows])
    with _make_client(patch_conn, user=teacher) as client:
        patch_res = client.patch("/api/v1/courses/be/modules/reorder", json=payload)

    assert patch_res.status_code == 200
    assert patch_res.headers["cache-control"] == "no-store"
    assert patch_res.json()["content_slug"] == "be"
    assert [row["slug"] for row in patch_res.json()["overrides"]] == [
        "loops/for-loops",
        "intro/welcome",
    ]
    assert patch_conn.tx_entries == 1
    assert len(patch_conn.tx_writes) == 1
    assert patch_conn.tx_writes[0][1] is True
    upsert_sql, upsert_params = patch_conn.executed_many[0]
    assert "INSERT INTO public.course_modules" in upsert_sql
    assert "ON CONFLICT (content_slug, slug) DO UPDATE" in upsert_sql
    assert "intro/welcome" not in upsert_sql
    assert upsert_params == [
        ("be", "intro/welcome", "intro/welcome", "be/intro/welcome.md", 1, False),
        ("be", "loops/for-loops", "loops/for-loops", "be/loops/for-loops.md", 0, True),
    ]

    delete_conn = _FakeAsyncConnection(script=[{"?column?": 1}, 2])
    with _make_client(delete_conn, user=teacher) as client:
        delete_res = client.delete("/api/v1/courses/be/modules/overrides")

    assert delete_res.status_code == 204
    assert delete_res.headers["cache-control"] == "no-store"
    assert delete_res.content == b""
    assert delete_conn.tx_entries == 1
    assert len(delete_conn.tx_writes) == 1
    assert delete_conn.tx_writes[0][1] is True
    delete_sql, delete_params = delete_conn.executed[-1]
    assert delete_sql == "DELETE FROM public.course_modules WHERE content_slug = %s"
    assert delete_params == ("be",)


def test_superadmin_allowed_on_any_course_without_teacher_groups_check() -> None:
    admin = _make_user("superadmin")
    payload = {"items": [{"slug": "math/vectors", "order_index": 2, "is_visible": True}]}
    updated_rows = [_override_row("math/vectors", 2, True)]

    patch_conn = _FakeAsyncConnection(script=[updated_rows])
    with _make_client(patch_conn, user=admin) as client:
        patch_res = client.patch("/api/v1/courses/math/modules/reorder", json=payload)

    assert patch_res.status_code == 200
    assert patch_res.headers["cache-control"] == "no-store"
    assert not any("teacher_groups" in sql for sql, _ in patch_conn.executed)
    assert patch_conn.tx_entries == 1

    delete_conn = _FakeAsyncConnection(script=[1])
    with _make_client(delete_conn, user=admin) as client:
        delete_res = client.delete("/api/v1/courses/math/modules/overrides")

    assert delete_res.status_code == 204
    assert not any("teacher_groups" in sql for sql, _ in delete_conn.executed)
    assert delete_conn.tx_entries == 1


@pytest.mark.parametrize(
    "bad_body",
    [
        {"items": []},
        {
            "items": [
                {"slug": "intro/welcome", "order_index": 0, "is_visible": True},
                {"slug": "  intro/welcome  ", "order_index": 1, "is_visible": False},
            ]
        },
        {"items": [{"slug": "../secret", "order_index": 0, "is_visible": True}]},
        {"items": [{"slug": "loops/../intro", "order_index": 0, "is_visible": True}]},
        {"items": [{"slug": "loops/..", "order_index": 0, "is_visible": True}]},
        {"items": [{"slug": "a..b", "order_index": 0, "is_visible": True}]},
        {"items": [{"slug": "/loops/intro", "order_index": 0, "is_visible": True}]},
        {"items": [{"slug": "loops/intro/", "order_index": 0, "is_visible": True}]},
        {"items": [{"slug": "loops//intro", "order_index": 0, "is_visible": True}]},
        {"items": [{"slug": "intro/welcome", "order_index": -1, "is_visible": True}]},
        {"items": [{"slug": "intro/welcome", "order_index": 10001, "is_visible": True}]},
    ],
)
def test_reorder_validation_errors_return_422(bad_body: dict[str, Any]) -> None:
    admin = _make_user("superadmin")
    conn = _FakeAsyncConnection()
    with _make_client(conn, user=admin) as client:
        res = client.patch("/api/v1/courses/be/modules/reorder", json=bad_body)

    assert res.status_code == 422
    assert res.json()["error"]["code"] == ErrorCode.VALIDATION_ERROR
    assert conn.tx_entries == 0
    assert conn.executed == []
    assert conn.executed_many == []
