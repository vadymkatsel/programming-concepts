"""Unit and API tests for the grading slice (Wave 3 Stage A: Moodle token vault & lookups)."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from app.infra.auth import CurrentUser, get_current_user
from app.infra.config import Settings
from app.infra.crypto import decrypt_secret, encrypt_secret
from app.infra.db import get_db_conn
from app.infra.errors import AppError, ErrorCode
from app.infra.moodle import MoodleClient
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


def _make_settings(*, encryption_key: str = "") -> Settings:
    return Settings(
        _env_file=None,
        app_env="test",
        database_url="",
        supabase_jwt_secret="test-super-secret-jwt-key-with-at-least-32-bytes",
        supabase_url="https://example.supabase.co",
        allowed_email_domain="kse.org.ua",
        moodle_base_url="https://teaching.kse.org.ua",
        moodle_token_encryption_key=encryption_key,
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


def test_rbac_matrix_grading_endpoints_block_students() -> None:
    """Students must receive 403 FORBIDDEN_ROLE on every /api/v1/grading/* route."""
    key = Fernet.generate_key().decode("utf-8")
    app = create_app(settings=_make_settings(encryption_key=key))
    app.dependency_overrides[get_current_user] = lambda: _make_user("student")
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])

    with TestClient(app) as client:
        for method, path, kwargs in (
            ("GET", "/api/v1/grading/token/status", {}),
            ("POST", "/api/v1/grading/token/verify", {"headers": {"X-Moodle-Token": "tok123456"}}),
            (
                "POST",
                "/api/v1/grading/token",
                {"json": {"token": "tok123456", "consent_accepted": True}},
            ),
            ("DELETE", "/api/v1/grading/token", {}),
            ("GET", "/api/v1/grading/moodle/courses", {}),
            ("GET", "/api/v1/grading/moodle/courses/42/assignments", {}),
        ):
            res = client.request(method, path, **kwargs)
            assert res.status_code == 403, (
                f"Expected 403 for {method} {path}, got {res.status_code}"
            )
            assert res.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE


def test_crypto_fernet_roundtrip_and_errors() -> None:
    """Fernet roundtrip succeeds; missing key -> 503; tampered ciphertext -> 424."""
    key = Fernet.generate_key().decode("utf-8")
    raw_token = "moodle_secret_token_abc123"
    encrypted = encrypt_secret(raw_token, key)
    assert encrypted != raw_token
    assert raw_token not in encrypted
    assert decrypt_secret(encrypted, key) == raw_token

    with pytest.raises(AppError) as missing_exc:
        encrypt_secret(raw_token, "")
    assert missing_exc.value.status_code == 503

    with pytest.raises(AppError) as bad_key_exc:
        encrypt_secret(raw_token, "not-a-valid-fernet-key")
    assert bad_key_exc.value.status_code == 503

    other_key = Fernet.generate_key().decode("utf-8")
    with pytest.raises(AppError) as tampered_exc:
        decrypt_secret(encrypted, other_key)
    assert tampered_exc.value.status_code == 424
    assert tampered_exc.value.code == ErrorCode.MOODLE_TOKEN_REQUIRED
    assert raw_token not in tampered_exc.value.message


def test_save_token_requires_consent_and_encrypts(monkeypatch: pytest.MonkeyPatch) -> None:
    """consent_accepted=false fails with 422; valid save encrypts token and hides plaintext."""
    key = Fernet.generate_key().decode("utf-8")
    app = create_app(settings=_make_settings(encryption_key=key))
    teacher = _make_user("teacher")
    raw_token = "super_real_moodle_token_987654"
    now = datetime.now(UTC)

    async def _fake_site_info(self: MoodleClient, token: str) -> dict[str, Any]:
        assert token == raw_token
        return {
            "moodle_user_id": 77,
            "fullname": "Вадим Кацель",
            "username": "v.katsel",
            "sitename": "KSE Moodle",
        }

    monkeypatch.setattr(MoodleClient, "get_site_info", _fake_site_info)

    app.dependency_overrides[get_current_user] = lambda: teacher
    conn = _FakeAsyncConnection([{"consent_version": "v1", "updated_at": now}])
    app.dependency_overrides[get_db_conn] = lambda: conn

    with TestClient(app) as client:
        bad_res = client.post(
            "/api/v1/grading/token",
            json={"token": raw_token, "consent_accepted": False},
        )
        assert bad_res.status_code == 422

        res = client.post(
            "/api/v1/grading/token",
            json={"token": raw_token, "consent_accepted": True, "consent_version": "v1"},
        )

    assert res.status_code == 200
    assert res.headers.get("cache-control") == "no-store"
    assert raw_token not in res.text
    payload = res.json()
    assert payload["configured"] is True
    assert payload["moodle_user_id"] == 77
    assert payload["fullname"] == "Вадим Кацель"

    # Verify DB received encrypted ciphertext, never raw token
    insert_query, insert_params = conn.executed[0]
    assert "teacher_moodle_credentials" in insert_query
    stored_ciphertext = insert_params[1]
    assert stored_ciphertext != raw_token
    assert decrypt_secret(stored_ciphertext, key) == raw_token


def test_verify_token_header_and_saved_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    """Header overrides saved token; saved token is decrypted when header omitted; else 424."""
    key = Fernet.generate_key().decode("utf-8")
    app = create_app(settings=_make_settings(encryption_key=key))
    teacher = _make_user("teacher")
    saved_token = "saved_moodle_token_111111"
    header_token = "header_moodle_token_222222"
    encrypted_saved = encrypt_secret(saved_token, key)
    seen_tokens: list[str] = []

    async def _fake_site_info(self: MoodleClient, token: str) -> dict[str, Any]:
        seen_tokens.append(token)
        return {
            "moodle_user_id": 55,
            "fullname": "Викладач Тест",
            "username": "teacher",
            "sitename": "KSE Moodle",
        }

    monkeypatch.setattr(MoodleClient, "get_site_info", _fake_site_info)
    app.dependency_overrides[get_current_user] = lambda: teacher

    # 1. Header token takes priority without hitting DB
    conn_hdr = _FakeAsyncConnection([])
    app.dependency_overrides[get_db_conn] = lambda: conn_hdr
    with TestClient(app) as client:
        res_hdr = client.post(
            "/api/v1/grading/token/verify",
            headers={"X-Moodle-Token": header_token},
        )
    assert res_hdr.status_code == 200
    assert res_hdr.headers.get("cache-control") == "no-store"
    assert res_hdr.json()["source"] == "header"
    assert conn_hdr.executed == []

    # 2. Fallback to saved encrypted token
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection(
        [{"encrypted_token": encrypted_saved}]
    )
    with TestClient(app) as client:
        res_saved = client.post("/api/v1/grading/token/verify")
    assert res_saved.status_code == 200
    assert res_saved.json()["source"] == "saved"

    # 3. Missing both -> 424 MOODLE_TOKEN_REQUIRED
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([None])
    with TestClient(app) as client:
        res_missing = client.post("/api/v1/grading/token/verify")
    assert res_missing.status_code == 424
    assert res_missing.json()["error"]["code"] == ErrorCode.MOODLE_TOKEN_REQUIRED
    assert seen_tokens == [header_token, saved_token]


def test_delete_token_and_status() -> None:
    """GET /token/status exposes metadata only; DELETE /token returns 204 with no-store."""
    key = Fernet.generate_key().decode("utf-8")
    app = create_app(settings=_make_settings(encryption_key=key))
    teacher = _make_user("teacher")
    now = datetime.now(UTC)
    app.dependency_overrides[get_current_user] = lambda: teacher

    conn_status = _FakeAsyncConnection(
        [{"consent_version": "v1", "consent_accepted_at": now, "updated_at": now}]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn_status
    with TestClient(app) as client:
        res_status = client.get("/api/v1/grading/token/status")
    assert res_status.status_code == 200
    assert res_status.headers.get("cache-control") == "no-store"
    assert res_status.json()["configured"] is True
    assert res_status.json()["encryption_available"] is True
    assert "encrypted_token" not in conn_status.executed[0][0]

    conn_del = _FakeAsyncConnection([None])
    app.dependency_overrides[get_db_conn] = lambda: conn_del
    with TestClient(app) as client:
        res_del = client.delete("/api/v1/grading/token")
    assert res_del.status_code == 204
    assert res_del.headers.get("cache-control") == "no-store"
    assert "DELETE FROM public.teacher_moodle_credentials" in conn_del.executed[0][0]


def test_moodle_courses_and_assignments_endpoints(monkeypatch: pytest.MonkeyPatch) -> None:
    """Courses and assignments endpoints normalize data and never leak tokens on upstream error."""
    app = create_app(settings=_make_settings())
    teacher = _make_user("teacher")
    raw_token = "ephemeral_token_xyz789"
    app.dependency_overrides[get_current_user] = lambda: teacher
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])

    async def _fake_site_info(self: MoodleClient, token: str) -> dict[str, Any]:
        return {"moodle_user_id": 10, "fullname": "T", "username": "t", "sitename": "M"}

    async def _fake_courses(self: MoodleClient, token: str, moodle_user_id: int) -> list[Any]:
        assert moodle_user_id == 10
        return [{"id": 123, "shortname": "BE-2026", "fullname": "Programming BE", "visible": True}]

    async def _fake_assignments(self: MoodleClient, token: str, course_id: int) -> list[Any]:
        assert course_id == 123
        return [
            {
                "id": 501,
                "cmid": 9001,
                "name": "Practice 1",
                "max_grade": 10.0,
                "duedate": datetime(2026, 12, 30, 18, 0, tzinfo=UTC),
            }
        ]

    monkeypatch.setattr(MoodleClient, "get_site_info", _fake_site_info)
    monkeypatch.setattr(MoodleClient, "get_user_courses", _fake_courses)
    monkeypatch.setattr(MoodleClient, "get_course_assignments", _fake_assignments)

    with TestClient(app) as client:
        res_courses = client.get(
            "/api/v1/grading/moodle/courses",
            headers={"X-Moodle-Token": raw_token},
        )
        res_assigns = client.get(
            "/api/v1/grading/moodle/courses/123/assignments",
            headers={"X-Moodle-Token": raw_token},
        )

    assert res_courses.status_code == 200
    assert res_courses.json()["courses"][0]["id"] == 123
    assert res_assigns.status_code == 200
    assert res_assigns.json()["assignments"][0]["cmid"] == 9001

    async def _fake_error(self: MoodleClient, token: str, course_id: int) -> list[Any]:
        raise AppError(
            code=ErrorCode.MOODLE_UPSTREAM_ERROR,
            message="Invalid token",
            status_code=502,
            details={
                "wsfunction": "mod_assign_get_assignments",
                "moodle_errorcode": "invalidtoken",
            },
        )

    monkeypatch.setattr(MoodleClient, "get_course_assignments", _fake_error)
    with TestClient(app) as client:
        res_err = client.get(
            "/api/v1/grading/moodle/courses/123/assignments",
            headers={"X-Moodle-Token": raw_token},
        )
    assert res_err.status_code == 502
    assert res_err.json()["error"]["code"] == ErrorCode.MOODLE_UPSTREAM_ERROR
    assert raw_token not in res_err.text


async def test_moodle_client_get_grades_dedupes_and_ignores_negative_one(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """get_grades picks latest attempt/timestamp per student and drops Moodle grade == -1."""
    client = MoodleClient("https://teaching.kse.org.ua")

    async def _fake_call(
        self: MoodleClient,
        wsfunction: str,
        token: str,
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        assert wsfunction == "mod_assign_get_grades"
        assert params == {"assignmentids[0]": 501, "assignmentids[1]": 502}
        return {
            "assignments": [
                {
                    "assignmentid": 501,
                    "grades": [
                        {
                            "id": 1,
                            "userid": 100,
                            "grade": "70.00000",
                            "attemptnumber": 0,
                            "timemodified": 1000,
                        },
                        {
                            "id": 2,
                            "userid": 100,
                            "grade": "92.50000",
                            "attemptnumber": 0,
                            "timemodified": 2000,
                        },
                        {
                            "id": 3,
                            "userid": 101,
                            "grade": "-1.00000",
                            "attemptnumber": 0,
                            "timemodified": 1500,
                        },
                    ],
                }
            ]
        }

    monkeypatch.setattr(MoodleClient, "call_function", _fake_call)
    grades = await client.get_grades("dummy", [501, 502])
    assert grades == {501: {100: 92.5}}
