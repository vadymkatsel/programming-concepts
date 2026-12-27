"""Tests for environment-aware OpenAPI / Swagger UI / ReDoc availability (Option A)."""

import pytest
from fastapi.testclient import TestClient

from app.infra.config import Settings
from app.main import create_app


@pytest.mark.parametrize("env", ["development", "test"])
def test_docs_open_in_local_environments(env: str) -> None:
    """Swagger UI, ReDoc, and OpenAPI schema are available in development and test."""
    settings = Settings(_env_file=None, app_env=env, database_url="")
    app = create_app(settings=settings)

    with TestClient(app) as client:
        docs_res = client.get("/docs")
        redoc_res = client.get("/redoc")
        schema_res = client.get("/openapi.json")

    assert docs_res.status_code == 200
    assert "swagger-ui" in docs_res.text.lower()
    assert redoc_res.status_code == 200
    assert "redoc" in redoc_res.text.lower()
    assert schema_res.status_code == 200

    schema = schema_res.json()
    assert "/api/v1/health" in schema["paths"]
    assert "/api/v1/auth/me" in schema["paths"]
    assert "AuthMeResponse" in schema["components"]["schemas"]
    assert "HealthResponse" in schema["components"]["schemas"]


@pytest.mark.parametrize("env", ["production", "staging"])
def test_docs_disabled_in_deployed_environments(env: str) -> None:
    """Staging and production disable /docs, /redoc, and /openapi.json (404)."""
    settings = Settings(_env_file=None, app_env=env, database_url="")
    app = create_app(settings=settings)

    with TestClient(app) as client:
        assert client.get("/docs").status_code == 404
        assert client.get("/redoc").status_code == 404
        assert client.get("/openapi.json").status_code == 404

    offline_schema = app.openapi()
    assert "/api/v1/auth/me" in offline_schema["paths"]
    assert "/api/v1/health" in offline_schema["paths"]
