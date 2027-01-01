"""Unit tests for standardized error envelopes, JWT verification, and RBAC guards."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Annotated
from uuid import uuid4

import jwt
import pytest
from conftest import (
    FakeAsyncConnection,
    make_hs256_jwt,
    make_settings,
    make_user,
)
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import Depends
from fastapi.testclient import TestClient
from jwt import PyJWKClient
from pydantic import BaseModel

from app.infra.auth import (
    CurrentUser,
    decode_supabase_jwt,
    get_current_user,
    is_email_domain_allowed,
    require_roles,
)
from app.infra.config import Settings, get_settings
from app.infra.db import get_db_conn
from app.infra.errors import AppError, ErrorCode, conflict
from app.main import create_app

_make_settings = make_settings


def test_app_error_standardized_envelope() -> None:
    """AppError is serialized into {'error': {'code', 'message', 'details'}}."""
    app = create_app(settings=_make_settings())

    @app.get("/api/v1/_test/conflict")
    async def raise_conflict() -> dict[str, str]:
        raise conflict(
            message="Ви вже захистили цю роботу раніше.",
            code=ErrorCode.ASSIGNMENT_ALREADY_COMPLETED,
            details={"assignment_id": "test-uuid"},
        )

    with TestClient(app) as client:
        response = client.get("/api/v1/_test/conflict")

    assert response.status_code == 409
    assert response.json() == {
        "error": {
            "code": "ASSIGNMENT_ALREADY_COMPLETED",
            "message": "Ви вже захистили цю роботу раніше.",
            "details": {"assignment_id": "test-uuid"},
        }
    }


def test_validation_error_standardized_envelope() -> None:
    """FastAPI 422 validation errors are normalized into the standardized error envelope."""
    app = create_app(settings=_make_settings())

    class SampleBody(BaseModel):
        count: int

    @app.post("/api/v1/_test/validate")
    async def validate_body(body: SampleBody) -> SampleBody:
        return body

    with TestClient(app) as client:
        response = client.post("/api/v1/_test/validate", json={"count": "not-an-int"})

    assert response.status_code == 422
    payload = response.json()
    assert payload["error"]["code"] == "VALIDATION_ERROR"
    assert payload["error"]["message"] == "Request validation failed."
    assert isinstance(payload["error"]["details"]["errors"], list)


def test_decode_supabase_jwt_valid_hs256() -> None:
    """Valid HS256 JWT returns typed JwtClaims."""
    user_id = uuid4()
    token = make_hs256_jwt(user_id, "student@kse.org.ua")

    claims = decode_supabase_jwt(token, _make_settings())

    assert claims.sub == user_id
    assert claims.email == "student@kse.org.ua"


def test_decode_supabase_jwt_rejects_expired_and_invalid_tokens() -> None:
    """Expired, wrong-secret, bad-aud, or malformed JWTs raise 401 UNAUTHORIZED."""
    settings = _make_settings()
    user_id = uuid4()

    expired_token = make_hs256_jwt(
        user_id, "student@kse.org.ua", exp_delta=timedelta(minutes=-5)
    )
    wrong_secret_token = make_hs256_jwt(
        user_id, "student@kse.org.ua", secret="completely-different-secret-key-32-bytes"
    )
    missing_aud_token = make_hs256_jwt(user_id, "student@kse.org.ua", aud=None)
    wrong_aud_token = make_hs256_jwt(user_id, "student@kse.org.ua", aud="anon")

    for bad_token in (
        expired_token,
        wrong_secret_token,
        missing_aud_token,
        wrong_aud_token,
        "not-a-jwt",
    ):
        with pytest.raises(AppError) as exc_info:
            decode_supabase_jwt(bad_token, settings)
        assert exc_info.value.status_code == 401
        assert exc_info.value.code == ErrorCode.UNAUTHORIZED


@pytest.mark.parametrize("env_name", ["production", "staging"])
def test_decode_supabase_jwt_rejects_hs256_in_prod_and_staging(env_name: str) -> None:
    """HS256 tokens are rejected in production and staging environments."""
    settings = make_settings(app_env=env_name)
    token = make_hs256_jwt(uuid4(), "student@kse.org.ua")
    with pytest.raises(AppError) as exc_info:
        decode_supabase_jwt(token, settings)
    assert exc_info.value.status_code == 401
    assert exc_info.value.code == ErrorCode.UNAUTHORIZED


def test_decode_supabase_jwt_production_jwks_es256(monkeypatch: pytest.MonkeyPatch) -> None:
    """Production ES256 verification exercises real asymmetric crypto, iss, and aud checks."""
    private_key = ec.generate_private_key(ec.SECP256R1())
    public_key = private_key.public_key()
    monkeypatch.setattr(
        PyJWKClient,
        "get_signing_key_from_jwt",
        lambda self, token: SimpleNamespace(key=public_key),
    )

    prod_settings = make_settings(app_env="production", supabase_jwt_secret="")
    user_id = uuid4()
    exp = datetime.now(UTC) + timedelta(minutes=15)

    valid_token = jwt.encode(
        {
            "sub": str(user_id),
            "email": "prof@kse.org.ua",
            "aud": "authenticated",
            "iss": "https://example.supabase.co/auth/v1",
            "exp": exp,
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "test-es256-kid"},
    )
    claims = decode_supabase_jwt(valid_token, prod_settings)
    assert claims.sub == user_id
    assert claims.email == "prof@kse.org.ua"

    wrong_iss_token = jwt.encode(
        {
            "sub": str(user_id),
            "email": "prof@kse.org.ua",
            "aud": "authenticated",
            "iss": "https://attacker.example/auth/v1",
            "exp": exp,
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "test-es256-kid"},
    )
    wrong_aud_token = jwt.encode(
        {
            "sub": str(user_id),
            "email": "prof@kse.org.ua",
            "aud": "service_role",
            "iss": "https://example.supabase.co/auth/v1",
            "exp": exp,
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "test-es256-kid"},
    )
    for bad_token in (wrong_iss_token, wrong_aud_token):
        with pytest.raises(AppError) as exc_info:
            decode_supabase_jwt(bad_token, prod_settings)
        assert exc_info.value.status_code == 401
        assert exc_info.value.code == ErrorCode.UNAUTHORIZED


def test_get_current_user_allows_whitelisted_external_email() -> None:
    """External non-kse.org.ua email present in allowed_emails passes domain guard."""
    settings = make_settings()
    app = create_app(settings=settings)
    user_id = uuid4()
    external_email = "Guest.Speaker@gmail.com"
    token = make_hs256_jwt(user_id, external_email)

    conn = FakeAsyncConnection(
        [
            {"is_allowed": True},
            {
                "id": user_id,
                "email": external_email.lower(),
                "full_name": "Guest Speaker",
                "avatar_url": None,
                "role": "student",
                "group_id": None,
            },
        ]
    )
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_db_conn] = lambda: conn

    @app.get("/api/v1/_test/me-check")
    async def me_check(
        user: Annotated[CurrentUser, Depends(get_current_user)],
    ) -> dict[str, str]:
        return {"id": str(user.id), "email": user.email, "role": user.role}

    with TestClient(app) as client:
        res = client.get(
            "/api/v1/_test/me-check",
            headers={"Authorization": f"Bearer {token}"},
        )

    assert res.status_code == 200
    assert res.json() == {"id": str(user_id), "email": "guest.speaker@gmail.com", "role": "student"}
    assert len(conn.executed) == 2
    assert "public.allowed_emails" in conn.executed[0][0]
    assert conn.executed[0][1] == ("guest.speaker@gmail.com",)
    assert "public.profiles" in conn.executed[1][0]
    assert conn.executed[1][1] == (user_id,)


def test_email_domain_guard() -> None:
    """Domain check accepts @kse.org.ua (case-insensitive) and rejects lookalike domains."""
    assert is_email_domain_allowed("student@kse.org.ua") is True
    assert is_email_domain_allowed("  TEACHER@KSE.ORG.UA ") is True
    assert is_email_domain_allowed("user@gmail.com") is False
    assert is_email_domain_allowed("user@notkse.org.ua") is False
    assert is_email_domain_allowed("@kse.org.ua") is False


def test_require_roles_enforces_rbac() -> None:
    """require_roles allows permitted roles and rejects others with 403 FORBIDDEN_ROLE."""
    app = create_app(settings=_make_settings())

    @app.get("/api/v1/_test/teacher-only")
    async def teacher_only(
        user: Annotated[CurrentUser, Depends(require_roles("teacher", "superadmin"))],
    ) -> dict[str, str]:
        return {"role": user.role}

    student_user = make_user("student", full_name="Test Student")
    teacher_user = make_user("teacher", full_name="Test Teacher")

    with TestClient(app) as client:
        app.dependency_overrides[get_current_user] = lambda: student_user
        denied = client.get("/api/v1/_test/teacher-only")
        assert denied.status_code == 403
        assert denied.json()["error"]["code"] == "FORBIDDEN_ROLE"

        app.dependency_overrides[get_current_user] = lambda: teacher_user
        allowed = client.get("/api/v1/_test/teacher-only")
        assert allowed.status_code == 200
        assert allowed.json() == {"role": "teacher"}


def test_create_db_pool_hardening_options() -> None:
    """Pool enables liveness checks, short idle rotation, and TCP keepalives."""
    from psycopg_pool import AsyncConnectionPool

    from app.infra.db import create_db_pool

    settings = Settings(
        _env_file=None,
        app_env="test",
        database_url="postgresql://user:pass@localhost:6543/db",
    )
    pool = create_db_pool(settings)
    assert pool is not None
    assert pool._check is AsyncConnectionPool.check_connection
    assert pool.max_idle == 60
    assert pool.max_lifetime == 300
    assert pool.kwargs["autocommit"] is True
    assert pool.kwargs["prepare_threshold"] is None
    assert pool.kwargs["keepalives"] == 1
    assert pool.kwargs["keepalives_idle"] == 30
    assert pool.kwargs["keepalives_interval"] == 10
    assert pool.kwargs["keepalives_count"] == 5


def test_unhandled_500_returns_error_envelope_with_cors_for_allowed_origin() -> None:
    """Unhandled exceptions emit standardized 500 JSON with CORS only for allowed origins."""
    app = create_app(settings=_make_settings())

    @app.get("/api/v1/_test/boom")
    async def boom() -> dict[str, str]:
        raise RuntimeError("sensitive db traceback details")

    with TestClient(app, raise_server_exceptions=False) as client:
        allowed_res = client.get(
            "/api/v1/_test/boom",
            headers={"Origin": "http://localhost:5173"},
        )
        assert allowed_res.status_code == 500
        assert allowed_res.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
        assert "sensitive db traceback" not in allowed_res.text
        assert allowed_res.headers.get("cache-control") == "private, no-store"
        assert allowed_res.headers.get("access-control-allow-origin") == "http://localhost:5173"
        assert allowed_res.headers.get("access-control-allow-credentials") == "true"

        evil_res = client.get(
            "/api/v1/_test/boom",
            headers={"Origin": "https://evil.example"},
        )
        assert evil_res.status_code == 500
        assert evil_res.headers.get("cache-control") == "private, no-store"
        assert "access-control-allow-origin" not in evil_res.headers


def test_cache_control_middleware_defaults_private_no_store_and_preserves_public() -> None:
    """Middleware sets private, no-store on /api/v1/* without overriding public course cache."""
    from collections.abc import AsyncIterator
    from contextlib import asynccontextmanager

    from app.infra.db import get_db_conn

    class _EmptyCursor:
        async def execute(self, *_args: object, **_kwargs: object) -> None:
            pass

        async def fetchone(self) -> None:
            return None

        async def fetchall(self) -> list[dict[str, object]]:
            return []

    class _EmptyConn:
        @asynccontextmanager
        async def cursor(self) -> AsyncIterator[_EmptyCursor]:
            yield _EmptyCursor()

    app = create_app(settings=_make_settings())
    admin = CurrentUser(
        id=uuid4(),
        email="admin@kse.org.ua",
        full_name="Admin",
        role="superadmin",
    )
    app.dependency_overrides[get_current_user] = lambda: admin
    app.dependency_overrides[get_db_conn] = lambda: _EmptyConn()

    with TestClient(app) as client:
        res_me = client.get("/api/v1/auth/me")
        res_users = client.get("/api/v1/users")
        res_courses = client.get("/api/v1/courses/be/modules")

    assert res_me.status_code == 200
    assert res_me.headers["cache-control"] == "private, no-store"
    assert res_users.status_code == 200
    assert res_users.headers["cache-control"] == "private, no-store"
    assert res_courses.status_code == 200
    assert (
        res_courses.headers["cache-control"]
        == "public, s-maxage=120, stale-while-revalidate=300"
    )
