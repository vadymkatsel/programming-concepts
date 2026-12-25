"""FastAPI application factory, lifespan management, and root API wiring."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.infra.config import Settings, get_settings
from app.infra.db import create_db_pool
from app.infra.errors import AppError, app_error_handler, validation_error_handler


class HealthResponse(BaseModel):
    """Response contract for GET /api/v1/health."""

    status: Literal["ok"]
    env: str
    db: Literal["connected", "not_configured"]


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    resolved_settings = settings or get_settings()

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

    application = FastAPI(
        title="Programming Concepts API",
        version="0.1.0",
        lifespan=lifespan,
    )
    application.state.settings = resolved_settings
    application.state.db_pool = None

    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.add_exception_handler(AppError, app_error_handler)
    application.add_exception_handler(RequestValidationError, validation_error_handler)

    @application.get("/api/v1/health", response_model=HealthResponse, tags=["health"])
    async def health_check(request: Request) -> HealthResponse:
        pool = getattr(request.app.state, "db_pool", None)
        return HealthResponse(
            status="ok",
            env=resolved_settings.app_env,
            db="connected" if pool is not None else "not_configured",
        )

    return application


app = create_app()
