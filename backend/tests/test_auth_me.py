"""Unit tests for GET /api/v1/auth/me vertical slice."""

from uuid import uuid4

from conftest import FakeAsyncConnection, make_settings, make_user
from fastapi.testclient import TestClient

from app.infra.auth import get_current_user
from app.infra.db import get_db_conn
from app.main import create_app


def test_auth_me_requires_bearer_token() -> None:
    """GET /api/v1/auth/me returns 401 UNAUTHORIZED when no Bearer token is sent."""
    app = create_app(settings=make_settings())

    with TestClient(app) as client:
        response = client.get("/api/v1/auth/me")

    assert response.status_code == 401
    payload = response.json()
    assert payload["error"]["code"] == "UNAUTHORIZED"


def test_auth_me_student_without_group() -> None:
    """Student with group_id=None receives has_group=False and group=None."""
    app = create_app(settings=make_settings())
    student_id = uuid4()
    fake_conn = FakeAsyncConnection([])

    student_user = make_user(
        "student",
        user_id=student_id,
        email="listener@kse.org.ua",
        full_name="Іван Слухач",
        avatar_url="https://example.com/avatar.png",
        group_id=None,
    )

    app.dependency_overrides[get_current_user] = lambda: student_user
    app.dependency_overrides[get_db_conn] = lambda: fake_conn

    with TestClient(app) as client:
        response = client.get("/api/v1/auth/me")

    assert response.status_code == 200
    assert response.json() == {
        "id": str(student_id),
        "email": "listener@kse.org.ua",
        "full_name": "Іван Слухач",
        "avatar_url": "https://example.com/avatar.png",
        "role": "student",
        "group": None,
        "teacher_groups": [],
        "has_group": False,
        "has_active_group": False,
    }
    assert fake_conn.executed == []


def test_auth_me_student_with_group_and_teachers() -> None:
    """Student with group_id receives group summary, content_slug, teachers, and has_group=True."""
    app = create_app(settings=make_settings())
    student_id = uuid4()
    group_id = uuid4()
    stream_id = uuid4()
    teacher_id = uuid4()

    fake_conn = FakeAsyncConnection(
        [
            {
                "id": group_id,
                "name": "BE-1",
                "stream_id": stream_id,
                "stream_name": "Бізнес-економіка",
                "content_slug": "be",
                "is_archived": False,
            },
            [
                {"id": teacher_id, "full_name": "Вадим Кацель"},
            ],
        ]
    )

    student_user = make_user(
        "student",
        user_id=student_id,
        email="student@kse.org.ua",
        full_name="Олена Коваленко",
        avatar_url="https://example.com/olena.png",
        group_id=group_id,
    )

    app.dependency_overrides[get_current_user] = lambda: student_user
    app.dependency_overrides[get_db_conn] = lambda: fake_conn

    with TestClient(app) as client:
        response = client.get("/api/v1/auth/me")

    assert response.status_code == 200
    assert response.json() == {
        "id": str(student_id),
        "email": "student@kse.org.ua",
        "full_name": "Олена Коваленко",
        "avatar_url": "https://example.com/olena.png",
        "role": "student",
        "group": {
            "id": str(group_id),
            "name": "BE-1",
            "stream_id": str(stream_id),
            "stream_name": "Бізнес-економіка",
            "content_slug": "be",
            "is_archived": False,
            "teachers": [
                {"id": str(teacher_id), "full_name": "Вадим Кацель"},
            ],
        },
        "teacher_groups": [],
        "has_group": True,
        "has_active_group": True,
    }


def test_auth_me_archived_student_graduate() -> None:
    """Student in an archived stream gets has_group=True and has_active_group=False."""
    app = create_app(settings=make_settings())
    student_id = uuid4()
    group_id = uuid4()
    stream_id = uuid4()

    fake_conn = FakeAsyncConnection(
        [
            {
                "id": group_id,
                "name": "BE-1",
                "stream_id": stream_id,
                "stream_name": "Бізнес-економіка",
                "content_slug": "be",
                "is_archived": True,
            },
            [],
        ]
    )

    student_user = make_user(
        "student",
        user_id=student_id,
        email="grad@kse.org.ua",
        full_name="Марія Випускниця",
        avatar_url=None,
        group_id=group_id,
    )

    app.dependency_overrides[get_current_user] = lambda: student_user
    app.dependency_overrides[get_db_conn] = lambda: fake_conn

    with TestClient(app) as client:
        response = client.get("/api/v1/auth/me")

    assert response.status_code == 200
    body = response.json()
    assert body["has_group"] is True
    assert body["has_active_group"] is False
    assert body["group"]["is_archived"] is True
    assert body["group"]["stream_name"] == "Бізнес-економіка"


def test_auth_me_teacher_with_teacher_groups() -> None:
    """Teacher receives teacher_groups joined with streams & co-teachers, and has_group=True."""
    app = create_app(settings=make_settings())
    teacher_id = uuid4()
    co_teacher_id = uuid4()
    group_be1_id = uuid4()
    group_math1_id = uuid4()
    stream_be_id = uuid4()
    stream_math_id = uuid4()

    fake_conn = FakeAsyncConnection(
        [
            [
                {
                    "id": group_be1_id,
                    "name": "BE-1",
                    "stream_id": stream_be_id,
                    "stream_name": "Бізнес-економіка",
                    "content_slug": "be",
                    "is_archived": False,
                },
                {
                    "id": group_math1_id,
                    "name": "Math-1",
                    "stream_id": stream_math_id,
                    "stream_name": "Математичний аналіз",
                    "content_slug": "math",
                    "is_archived": False,
                },
            ],
            [
                {"group_id": group_be1_id, "id": teacher_id, "full_name": "Вадим Кацель"},
                {"group_id": group_be1_id, "id": co_teacher_id, "full_name": "Олександр Петренко"},
                {"group_id": group_math1_id, "id": teacher_id, "full_name": "Вадим Кацель"},
            ],
        ]
    )

    teacher_user = make_user(
        "teacher",
        user_id=teacher_id,
        email="vkatsel@kse.org.ua",
        full_name="Вадим Кацель",
        avatar_url=None,
        group_id=None,
    )

    app.dependency_overrides[get_current_user] = lambda: teacher_user
    app.dependency_overrides[get_db_conn] = lambda: fake_conn

    with TestClient(app) as client:
        response = client.get("/api/v1/auth/me")

    assert response.status_code == 200
    assert response.json() == {
        "id": str(teacher_id),
        "email": "vkatsel@kse.org.ua",
        "full_name": "Вадим Кацель",
        "avatar_url": None,
        "role": "teacher",
        "group": None,
        "teacher_groups": [
            {
                "id": str(group_be1_id),
                "name": "BE-1",
                "stream_id": str(stream_be_id),
                "stream_name": "Бізнес-економіка",
                "content_slug": "be",
                "is_archived": False,
                "teachers": [
                    {"id": str(teacher_id), "full_name": "Вадим Кацель"},
                    {"id": str(co_teacher_id), "full_name": "Олександр Петренко"},
                ],
            },
            {
                "id": str(group_math1_id),
                "name": "Math-1",
                "stream_id": str(stream_math_id),
                "stream_name": "Математичний аналіз",
                "content_slug": "math",
                "is_archived": False,
                "teachers": [
                    {"id": str(teacher_id), "full_name": "Вадим Кацель"},
                ],
            },
        ],
        "has_group": True,
        "has_active_group": True,
    }
