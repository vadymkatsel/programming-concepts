"""Async PostgreSQL connection pool (psycopg3) for Supabase PgBouncer Transaction Mode."""

from collections.abc import AsyncIterator
from typing import Annotated, Any

from fastapi import Depends, Request, status
from psycopg import AsyncConnection
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.infra.config import Settings
from app.infra.errors import AppError, ErrorCode

DbConn = AsyncConnection[dict[str, Any]]


def create_db_pool(settings: Settings) -> AsyncConnectionPool[Any] | None:
    """Build an unopened AsyncConnectionPool compatible with Supabase PgBouncer.

    Returns None when DATABASE_URL is empty (e.g., isolated unit tests).
    """
    conninfo = settings.database_url.strip()
    if not conninfo:
        return None

    return AsyncConnectionPool(
        conninfo=conninfo,
        min_size=settings.db_pool_min_size,
        max_size=settings.db_pool_max_size,
        open=False,
        # Validate liveness before lending a pooled connection so stale Supavisor/NAT
        # sockets are discarded transparently instead of failing the user's request.
        check=AsyncConnectionPool.check_connection,
        max_idle=60,
        max_lifetime=300,
        kwargs={
            # Clean top-level transactions without idle-in-transaction during slow HTTP calls.
            "autocommit": True,
            # Required for Supabase PgBouncer Transaction Mode (port 6543):
            # disables server-side prepared statements across pooled connections.
            "prepare_threshold": None,
            "row_factory": dict_row,
            "keepalives": 1,
            "keepalives_idle": 30,
            "keepalives_interval": 10,
            "keepalives_count": 5,
        },
    )


async def get_db_conn(request: Request) -> AsyncIterator[DbConn]:
    """FastAPI dependency yielding an async psycopg connection from the app pool."""
    pool: AsyncConnectionPool[Any] | None = getattr(request.app.state, "db_pool", None)
    if pool is None:
        raise AppError(
            code=ErrorCode.INTERNAL_SERVER_ERROR,
            message="Database connection is not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    async with pool.connection() as conn:
        yield conn


DbConnDep = Annotated[DbConn, Depends(get_db_conn)]
