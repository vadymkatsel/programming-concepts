"""FastAPI application factory, lifespan management, and root API wiring."""

import asyncio
import logging
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.infra.config import Settings, get_settings
from app.infra.db import create_db_pool
from app.infra.errors import (
    AppError,
    app_error_handler,
    unhandled_error_handler,
    validation_error_handler,
)
from app.modules.auth import router as auth_router
from app.modules.courses import router as courses_router
from app.modules.defenses import router as defenses_router
from app.modules.grading import router as grading_router
from app.modules.groups import router as groups_router
from app.modules.users import router as users_router

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())


class HealthResponse(BaseModel):
    """Response contract for GET /api/v1/health."""

    status: Literal["ok"]
    env: str
    db: Literal["connected", "not_configured", "error"]


class DefaultNoStoreCacheMiddleware:
    """Pure ASGI middleware setting private, no-store on /api/v1/* unless already specified."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith("/api/v1/"):
            await self.app(scope, receive, send)
            return

        async def _send_with_cache_control(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                if not any(k.lower() == b"cache-control" for k, _ in headers):
                    headers.append((b"cache-control", b"private, no-store"))
                    message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, _send_with_cache_control)


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    resolved_settings = settings or get_settings()
    # Prevent httpx/httpcore INFO logs from emitting query strings containing ?token= secrets.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        pool = create_db_pool(resolved_settings)
        application.state.db_pool = pool
        if pool is not None:
            await pool.open()
        try:
            yield
        finally:
            if pool is not None:
                await pool.close()

    disable_docs = resolved_settings.app_env in {"production", "staging"}

    application = FastAPI(
        title="Programming Concepts API",
        version="0.1.0",
        lifespan=lifespan,
        docs_url=None if disable_docs else "/docs",
        redoc_url=None if disable_docs else "/redoc",
        openapi_url=None if disable_docs else "/openapi.json",
        swagger_ui_parameters=None if disable_docs else {"persistAuthorization": True},
    )
    application.state.settings = resolved_settings
    application.state.db_pool = None

    application.add_middleware(DefaultNoStoreCacheMiddleware)

    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.add_exception_handler(AppError, app_error_handler)
    application.add_exception_handler(RequestValidationError, validation_error_handler)
    application.add_exception_handler(Exception, unhandled_error_handler)

    application.include_router(auth_router, prefix="/api/v1")
    application.include_router(courses_router, prefix="/api/v1")
    application.include_router(defenses_router, prefix="/api/v1")
    application.include_router(grading_router, prefix="/api/v1")
    application.include_router(groups_router, prefix="/api/v1")
    application.include_router(users_router, prefix="/api/v1")

    @application.get("/api/v1/health", response_model=HealthResponse, tags=["health"])
    async def health_check(request: Request) -> HealthResponse:
        pool = getattr(request.app.state, "db_pool", None)
        db_state: Literal["connected", "not_configured", "error"] = "not_configured"
        if pool is not None:
            try:
                async with pool.connection() as conn:
                    await conn.execute("SELECT 1")
                db_state = "connected"
            except Exception:
                db_state = "error"
        return HealthResponse(
            status="ok",
            env=resolved_settings.app_env,
            db=db_state,
        )

    return application


app = create_app()
