"""Shared test helpers and fake async psycopg connection stubs."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import jwt

from app.infra.auth import CurrentUser, UserRole
from app.infra.config import Settings

TEST_JWT_SECRET = "test-super-secret-jwt-key-with-at-least-32-bytes"
DEFAULT_SUPABASE_URL = "https://example.supabase.co"

QueryHandler = Callable[[str, Any], Any]


def make_settings(**overrides: Any) -> Settings:
    """Build isolated test Settings without reading local .env files."""
    base: dict[str, Any] = {
        "_env_file": None,
        "app_env": "test",
        "database_url": "",
        "supabase_jwt_secret": TEST_JWT_SECRET,
        "supabase_url": DEFAULT_SUPABASE_URL,
        "allowed_email_domain": "kse.org.ua",
    }
    base.update(overrides)
    return Settings(**base)


def make_user(
    role: UserRole = "student",
    *,
    user_id: UUID | None = None,
    email: str | None = None,
    full_name: str | None = None,
    avatar_url: str | None = None,
    group_id: UUID | None = None,
) -> CurrentUser:
    """Create a typed CurrentUser fixture for route and service tests."""
    return CurrentUser(
        id=user_id or uuid4(),
        email=email or f"{role}@kse.org.ua",
        full_name=full_name if full_name is not None else f"Test {role}",
        avatar_url=avatar_url,
        role=role,
        group_id=group_id,
    )


def make_hs256_jwt(
    user_id: UUID | str,
    email: str,
    *,
    aud: str | None = "authenticated",
    iss: str | None = f"{DEFAULT_SUPABASE_URL}/auth/v1",
    exp_delta: timedelta = timedelta(minutes=15),
    secret: str = TEST_JWT_SECRET,
) -> str:
    """Encode an HS256 Supabase-shaped JWT for non-production auth tests."""
    claims: dict[str, Any] = {
        "sub": str(user_id),
        "email": email,
        "exp": datetime.now(UTC) + exp_delta,
    }
    if aud is not None:
        claims["aud"] = aud
    if iss is not None:
        claims["iss"] = iss
    return jwt.encode(claims, secret, algorithm="HS256")


def render_sql(query: Any) -> str:
    """Render psycopg sql.Composable or plain SQL strings consistently."""
    if hasattr(query, "as_string"):
        return str(query.as_string(None))
    return str(query)


def parse_update_sets(sql_text: str, params: Any) -> dict[str, Any]:
    """Map `SET col = %s` clauses in an UPDATE statement to their bound parameter values."""
    match = re.search(r"\bSET\s+(.*?)\s+WHERE\b", sql_text, flags=re.IGNORECASE | re.DOTALL)
    if match is None:
        raise AssertionError(f"Could not find SET ... WHERE clause in SQL: {sql_text}")
    set_part = match.group(1)
    assignments = [part.strip() for part in set_part.split(",") if part.strip()]
    param_idx = 0
    result: dict[str, Any] = {}
    param_seq = tuple(params or ())
    for assignment in assignments:
        col_raw, _, expr_raw = assignment.partition("=")
        col = col_raw.strip().strip('"')
        expr = expr_raw.strip()
        if expr == "%s":
            result[col] = param_seq[param_idx]
            param_idx += 1
        else:
            result[col] = expr
    return result


class FakeCursor:
    """Async psycopg cursor stub recording SQL/params and serving queued or dynamic results."""

    def __init__(self, conn: "FakeAsyncConnection") -> None:
        self._conn = conn
        self._current: Any = None
        self.executed: list[tuple[str, Any]] = []

    async def execute(self, query: Any, params: Any = None) -> None:
        sql_text = render_sql(query)
        entry = (sql_text, params)
        self.executed.append(entry)
        self._conn.executed.append(entry)
        if self._conn._in_tx:
            self._conn.tx_writes.append(entry)
        if self._conn._handler is not None:
            self._current = self._conn._handler(sql_text, params)
        else:
            self._current = self._conn._script.pop(0) if self._conn._script else None

    async def fetchone(self) -> dict[str, Any] | None:
        assert self._current is None or isinstance(self._current, dict)
        return self._current

    async def fetchall(self) -> list[dict[str, Any]]:
        assert isinstance(self._current, list)
        return self._current


class FakeAsyncConnection:
    """Async psycopg connection stub with transaction tracking and rollback support."""

    def __init__(
        self,
        responses: list[Any] | QueryHandler | None = None,
    ) -> None:
        if callable(responses):
            self._script: list[Any] = []
            self._handler: QueryHandler | None = responses
        else:
            self._script = list(responses or [])
            self._handler = None
        self.executed: list[tuple[str, Any]] = []
        self.tx_entries: int = 0
        self.tx_rollbacks: int = 0
        self.tx_writes: list[tuple[str, Any]] = []
        self.rolled_back_writes: list[tuple[str, Any]] = []
        self._tx_depth: int = 0

    @property
    def _in_tx(self) -> bool:
        return self._tx_depth > 0

    @asynccontextmanager
    async def cursor(self) -> AsyncIterator[FakeCursor]:
        cur = FakeCursor(self)
        yield cur

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[None]:
        self.tx_entries += 1
        self._tx_depth += 1
        tx_writes_start = len(self.tx_writes)
        script_snapshot = list(self._script)
        try:
            yield
        except BaseException:
            self.tx_rollbacks += 1
            discarded = self.tx_writes[tx_writes_start:]
            self.rolled_back_writes.extend(discarded)
            del self.tx_writes[tx_writes_start:]
            if self._handler is None:
                self._script = script_snapshot
            raise
        finally:
            self._tx_depth -= 1
