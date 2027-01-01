"""Supabase JWT verification, domain guard, live profile loading, and RBAC dependencies."""

import logging
from collections.abc import Callable
from functools import lru_cache
from typing import Annotated, Any, Literal
from uuid import UUID

import jwt
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import InvalidTokenError, PyJWKClient, PyJWKClientError
from psycopg import AsyncConnection
from pydantic import BaseModel, ValidationError

from app.infra.config import Settings, get_settings
from app.infra.db import get_db_conn
from app.infra.errors import ErrorCode, forbidden, unauthorized

logger = logging.getLogger(__name__)

UserRole = Literal["student", "teacher", "superadmin"]

_bearer_scheme = HTTPBearer(auto_error=False)


class JwtClaims(BaseModel):
    """Minimal validated claims extracted from a Supabase access token."""

    sub: UUID
    email: str
    role: str | None = None


class CurrentUser(BaseModel):
    """Authenticated user with live role and group_id loaded from public.profiles."""

    id: UUID
    email: str
    full_name: str = ""
    avatar_url: str | None = None
    role: UserRole
    group_id: UUID | None = None


@lru_cache(maxsize=4)
def _get_jwks_client(jwks_url: str) -> PyJWKClient:
    """Return a cached JWKS client for ES256/RS256 Supabase token verification."""
    return PyJWKClient(
        jwks_url,
        cache_jwk_set=True,
        cache_keys=True,
        lifespan=300,
        timeout=10,
    )


def is_email_domain_allowed(email: str, allowed_domain: str = "kse.org.ua") -> bool:
    """Return True if email belongs to the allowed institutional domain."""
    normalized = email.strip().lower()
    suffix = f"@{allowed_domain.strip().lower()}"
    return normalized.endswith(suffix) and len(normalized) > len(suffix)


def decode_supabase_jwt(token: str, settings: Settings) -> JwtClaims:
    """Verify a Supabase JWT signature (HS256 or ES256/RS256 via JWKS) and return claims."""
    try:
        header = jwt.get_unverified_header(token)
    except InvalidTokenError as exc:
        raise unauthorized("Invalid authentication token.") from exc

    alg = str(header.get("alg", ""))
    payload: dict[str, Any]

    try:
        if alg == "HS256":
            if settings.app_env in {"production", "staging"}:
                raise unauthorized("HS256 tokens are disabled in this environment.")
            if not settings.supabase_jwt_secret:
                raise unauthorized("JWT verification secret is not configured.")
            decode_kwargs: dict[str, Any] = {
                "algorithms": ["HS256"],
                "audience": "authenticated",
                "leeway": 30,
            }
            base_url = settings.supabase_url.strip().rstrip("/")
            if base_url:
                decode_kwargs["issuer"] = f"{base_url}/auth/v1"
            payload = jwt.decode(
                token,
                settings.supabase_jwt_secret,
                **decode_kwargs,
            )
        elif alg in {"ES256", "RS256"}:
            base_url = settings.supabase_url.strip().rstrip("/")
            if not base_url:
                raise unauthorized("Supabase URL is not configured for JWKS verification.")
            jwks_url = f"{base_url}/auth/v1/.well-known/jwks.json"
            signing_key = _get_jwks_client(jwks_url).get_signing_key_from_jwt(token)
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=[alg],
                audience="authenticated",
                issuer=f"{base_url}/auth/v1",
                leeway=30,
            )
        else:
            raise unauthorized("Unsupported token signing algorithm.")
    except (InvalidTokenError, PyJWKClientError) as exc:
        logger.warning("Supabase JWT verification failed (%r): %s", alg, exc)
        raise unauthorized("Invalid or expired authentication token.") from exc

    try:
        return JwtClaims.model_validate(payload)
    except ValidationError as exc:
        raise unauthorized("Authentication token is missing required claims.") from exc


def get_jwt_claims(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> JwtClaims:
    """Extract and verify Bearer JWT claims before acquiring a database connection."""
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise unauthorized("Missing Bearer authentication token.")

    claims = decode_supabase_jwt(credentials.credentials, settings)
    request.state.auth_claims = claims
    return claims


async def get_current_user(
    request: Request,
    claims: Annotated[JwtClaims, Depends(get_jwt_claims)],
    conn: Annotated[AsyncConnection[dict[str, Any]], Depends(get_db_conn)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> CurrentUser:
    """Verify domain/whitelist guard and load live profile from Postgres."""
    normalized_email = claims.email.strip().lower()

    if not is_email_domain_allowed(normalized_email, settings.allowed_email_domain):
        async with conn.cursor() as cur:
            await cur.execute(
                "SELECT EXISTS ("
                "SELECT 1 FROM public.allowed_emails WHERE lower(trim(email)) = %s"
                ") AS is_allowed",
                (normalized_email,),
            )
            allowed_row = await cur.fetchone()

        if not allowed_row or not allowed_row["is_allowed"]:
            raise forbidden(
                "Access is restricted to @kse.org.ua accounts or approved emails.",
                code=ErrorCode.FORBIDDEN_DOMAIN,
            )

    async with conn.cursor() as cur:
        await cur.execute(
            "SELECT id, email, full_name, avatar_url, role, group_id "
            "FROM public.profiles "
            "WHERE id = %s",
            (claims.sub,),
        )
        profile_row = await cur.fetchone()

    if profile_row is None:
        raise unauthorized("User profile not found.")

    user = CurrentUser.model_validate(profile_row)
    request.state.current_user = user
    return user


def require_roles(*allowed_roles: UserRole) -> Callable[..., CurrentUser]:
    """Dependency factory enforcing that the authenticated user has one of the allowed roles."""

    async def _role_guard(
        request: Request,
        user: Annotated[CurrentUser, Depends(get_current_user)],
    ) -> CurrentUser:
        request.state.current_user = user
        if user.role not in allowed_roles:
            raise forbidden(
                "Insufficient permissions for this action.",
                code=ErrorCode.FORBIDDEN_ROLE,
            )
        return user

    return _role_guard
