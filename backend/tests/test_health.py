"""Unit tests for the /api/v1/health endpoint and CORS configuration."""

from fastapi.testclient import TestClient

from app.infra.config import Settings
from app.main import create_app


def test_health_without_database_url() -> None:
    """Health endpoint starts cleanly and reports db='not_configured' when DATABASE_URL is empty."""
    settings = Settings(
        app_env="test",
        database_url="",
        cors_origins="http://localhost:5173,https://vadymkatsel.github.io",
    )
    app = create_app(settings=settings)

    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "env": "test",
        "db": "not_configured",
    }


def test_health_cors_headers() -> None:
    """Configured frontend origins receive Access-Control-Allow-Origin headers."""
    settings = Settings(
        app_env="test",
        database_url="",
        cors_origins="http://localhost:5173,https://vadymkatsel.github.io",
    )
    app = create_app(settings=settings)

    with TestClient(app) as client:
        response = client.get(
            "/api/v1/health",
            headers={"Origin": "https://vadymkatsel.github.io"},
        )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "https://vadymkatsel.github.io"
