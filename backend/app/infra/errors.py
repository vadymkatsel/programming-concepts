"""Standardized application exceptions and HTTP error response handlers."""

import logging
from enum import StrEnum
from typing import Any

from fastapi import Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel

logger = logging.getLogger(__name__)


class ErrorCode(StrEnum):
    """Standardized error codes matching docs/API_CONTRACTS.md."""

    BAD_REQUEST = "BAD_REQUEST"
    VALIDATION_ERROR = "VALIDATION_ERROR"
    UNAUTHORIZED = "UNAUTHORIZED"
    FORBIDDEN = "FORBIDDEN"
    FORBIDDEN_DOMAIN = "FORBIDDEN_DOMAIN"
    FORBIDDEN_ROLE = "FORBIDDEN_ROLE"
    GROUP_NOT_ALLOWED = "GROUP_NOT_ALLOWED"
    NOT_FOUND = "NOT_FOUND"
    CONFLICT = "CONFLICT"
    ALREADY_ONBOARDED = "ALREADY_ONBOARDED"
    SESSION_NOT_OPEN = "SESSION_NOT_OPEN"
    NOT_ENOUGH_TICKETS = "NOT_ENOUGH_TICKETS"
    STUDENT_SESSION_LIMIT_EXCEEDED = "STUDENT_SESSION_LIMIT_EXCEEDED"
    ASSIGNMENT_ALREADY_BOOKED = "ASSIGNMENT_ALREADY_BOOKED"
    ASSIGNMENT_ALREADY_COMPLETED = "ASSIGNMENT_ALREADY_COMPLETED"
    MOODLE_TOKEN_REQUIRED = "MOODLE_TOKEN_REQUIRED"
    MOODLE_UPSTREAM_ERROR = "MOODLE_UPSTREAM_ERROR"
    INTERNAL_SERVER_ERROR = "INTERNAL_SERVER_ERROR"


class ErrorDetail(BaseModel):
    """Structured error body inside the standardized error envelope."""

    code: str
    message: str
    details: dict[str, Any] | None = None


class ErrorResponse(BaseModel):
    """Top-level standardized error envelope."""

    error: ErrorDetail


class AppError(Exception):
    """Base application exception rendered into the standardized error JSON envelope."""

    def __init__(
        self,
        code: ErrorCode | str,
        message: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = str(code)
        self.message = message
        self.status_code = status_code
        self.details = details

    def to_payload(self) -> dict[str, Any]:
        """Serialize error to the exact API_CONTRACTS.md JSON structure."""
        return ErrorResponse(
            error=ErrorDetail(
                code=self.code,
                message=self.message,
                details=self.details,
            )
        ).model_dump()


def unauthorized(
    message: str = "Authentication required.",
    code: ErrorCode | str = ErrorCode.UNAUTHORIZED,
    details: dict[str, Any] | None = None,
) -> AppError:
    """Create a 401 Unauthorized AppError."""
    return AppError(
        code=code,
        message=message,
        status_code=status.HTTP_401_UNAUTHORIZED,
        details=details,
    )


def forbidden(
    message: str = "You do not have permission to perform this action.",
    code: ErrorCode | str = ErrorCode.FORBIDDEN,
    details: dict[str, Any] | None = None,
) -> AppError:
    """Create a 403 Forbidden AppError."""
    return AppError(
        code=code,
        message=message,
        status_code=status.HTTP_403_FORBIDDEN,
        details=details,
    )


def not_found(
    message: str = "Requested resource was not found.",
    code: ErrorCode | str = ErrorCode.NOT_FOUND,
    details: dict[str, Any] | None = None,
) -> AppError:
    """Create a 404 Not Found AppError."""
    return AppError(
        code=code,
        message=message,
        status_code=status.HTTP_404_NOT_FOUND,
        details=details,
    )


def conflict(
    message: str = "Request conflicts with the current state of the resource.",
    code: ErrorCode | str = ErrorCode.CONFLICT,
    details: dict[str, Any] | None = None,
) -> AppError:
    """Create a 409 Conflict AppError."""
    return AppError(
        code=code,
        message=message,
        status_code=status.HTTP_409_CONFLICT,
        details=details,
    )


def bad_request(
    message: str = "Invalid request.",
    code: ErrorCode | str = ErrorCode.BAD_REQUEST,
    details: dict[str, Any] | None = None,
) -> AppError:
    """Create a 400 Bad Request AppError."""
    return AppError(
        code=code,
        message=message,
        status_code=status.HTTP_400_BAD_REQUEST,
        details=details,
    )


async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
    """FastAPI exception handler for AppError (logs all 403 denials automatically)."""
    if exc.status_code == status.HTTP_403_FORBIDDEN:
        current_user = getattr(request.state, "current_user", None)
        auth_claims = getattr(request.state, "auth_claims", None)
        email = (
            getattr(current_user, "email", None)
            or getattr(auth_claims, "email", None)
            or "-"
        )
        user_id = (
            getattr(current_user, "id", None)
            or getattr(auth_claims, "sub", None)
        )
        role = getattr(current_user, "role", None) or "-"
        logger.warning(
            "Security 403 denied: email=%s user_id=%s role=%s method=%s path=%s code=%s",
            email,
            str(user_id) if user_id is not None else "-",
            role,
            request.method,
            request.url.path,
            exc.code,
        )
    return JSONResponse(status_code=exc.status_code, content=exc.to_payload())


async def validation_error_handler(
    _request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    """FastAPI exception handler normalizing 422 validation errors into ErrorResponse."""
    error = AppError(
        code=ErrorCode.VALIDATION_ERROR,
        message="Request validation failed.",
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        details={"errors": jsonable_encoder(exc.errors())},
    )
    return JSONResponse(status_code=error.status_code, content=error.to_payload())


async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """Return a standardized 500 JSON envelope with safe CORS headers on unhandled errors."""
    logger.exception(
        "Unhandled error on %s %s",
        request.method,
        request.url.path,
        exc_info=exc,
    )
    error = AppError(
        code=ErrorCode.INTERNAL_SERVER_ERROR,
        message="Internal server error.",
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )
    headers: dict[str, str] = {}
    if request.url.path.startswith("/api/v1/"):
        headers["Cache-Control"] = "private, no-store"
    origin = request.headers.get("origin")
    settings = getattr(request.app.state, "settings", None)
    allowed_origins: list[str] = getattr(settings, "cors_origins_list", [])
    if origin and origin in allowed_origins:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
        headers["Vary"] = "Origin"
    return JSONResponse(
        status_code=error.status_code,
        content=error.to_payload(),
        headers=headers,
    )
