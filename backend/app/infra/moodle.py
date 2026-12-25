"""Minimal async Moodle Web Services client wrapper (P1 foundation).

Security invariant: Moodle tokens MUST NEVER be logged, serialized into error details,
or persisted without explicit opt-in consent and server-side encryption.
"""

from typing import Any

import httpx
from fastapi import status

from app.infra.errors import AppError, ErrorCode


def require_moodle_token(x_moodle_token: str | None) -> str:
    """Validate that a non-empty X-Moodle-Token header value was provided."""
    token = (x_moodle_token or "").strip()
    if not token:
        raise AppError(
            code=ErrorCode.MOODLE_TOKEN_REQUIRED,
            message="Moodle token is required in the X-Moodle-Token header.",
            status_code=status.HTTP_424_FAILED_DEPENDENCY,
        )
    return token


class MoodleClient:
    """Async httpx wrapper for KSE Moodle REST Web Services."""

    def __init__(self, base_url: str, timeout_seconds: float = 20.0) -> None:
        self._endpoint = f"{base_url.rstrip('/')}/webservice/rest/server.php"
        self._timeout = timeout_seconds

    async def call_function(
        self,
        wsfunction: str,
        token: str,
        params: dict[str, Any] | None = None,
    ) -> Any:
        """Invoke a Moodle Web Service function without ever logging or leaking the token."""
        payload: dict[str, Any] = {
            "wstoken": token,
            "wsfunction": wsfunction,
            "moodlewsrestformat": "json",
        }
        if params:
            payload.update(params)

        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.post(self._endpoint, data=payload)
                response.raise_for_status()
                data = response.json()
        except httpx.HTTPError as exc:
            raise AppError(
                code=ErrorCode.MOODLE_UPSTREAM_ERROR,
                message="Failed to communicate with Moodle API.",
                status_code=status.HTTP_502_BAD_GATEWAY,
                details={"wsfunction": wsfunction},
            ) from exc

        if isinstance(data, dict) and data.get("exception"):
            raise AppError(
                code=ErrorCode.MOODLE_UPSTREAM_ERROR,
                message=str(data.get("message") or "Moodle API returned an error."),
                status_code=status.HTTP_502_BAD_GATEWAY,
                details={
                    "wsfunction": wsfunction,
                    "moodle_errorcode": data.get("errorcode"),
                },
            )

        return data
