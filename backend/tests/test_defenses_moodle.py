"""Unit and API tests for Wave 3 Stage C (defenses Moodle sync & SSRF-safe proxy)."""

import logging
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from conftest import FakeAsyncConnection, make_settings, make_user, parse_update_sets
from fastapi.testclient import TestClient

from app.infra.auth import get_current_user
from app.infra.config import Settings
from app.infra.db import get_db_conn
from app.infra.errors import AppError, ErrorCode
from app.infra.moodle import MoodleClient
from app.main import create_app
from app.modules.defenses.services.moodle_sync import (
    compute_sync_status,
    parse_moodle_submission,
    validate_moodle_file_url,
)

_FakeAsyncConnection = FakeAsyncConnection
_make_user = make_user


def _make_settings() -> Settings:
    return make_settings(moodle_base_url="https://teaching.kse.org.ua")


def _session_row(
    *,
    session_id: UUID,
    teacher_id: UUID,
    stream_id: UUID,
    moodle_course_id: int | None = 4338,
) -> dict[str, Any]:
    now = datetime.now(UTC)
    return {
        "id": session_id,
        "teacher_id": teacher_id,
        "teacher_name": "Вадим Кацель",
        "stream_id": stream_id,
        "stream_code": "BE29",
        "stream_name": "BE Fall 2026",
        "moodle_course_id": moodle_course_id,
        "title": "Захист №1",
        "description": "",
        "location_or_link": "",
        "starts_at": now + timedelta(hours=1),
        "ends_at": now + timedelta(hours=3),
        "avg_duration_min": 10,
        "max_tickets": 10,
        "max_tickets_per_student": 2,
        "status": "open",
        "occupied_count": 2,
    }


def _table_row(
    *,
    booking_id: UUID,
    session_id: UUID,
    student_email: str,
    student_name: str = "Олена Коваленко",
    status: str = "completed",
    grade: float | None = 90.0,
    moodle_assignment_id: int | None = 15684,
    teacher_note: str = "",
    moodle_synced_grade: float | None = None,
) -> dict[str, Any]:
    now = datetime.now(UTC)
    return {
        "id": booking_id,
        "session_id": session_id,
        "queue_position": 1,
        "status": status,
        "student_id": uuid4(),
        "student_name": student_name,
        "student_email": student_email,
        "group_id": uuid4(),
        "group_name": "G1",
        "assignment_id": uuid4(),
        "work_type": "Assignment",
        "assignment_title": "Assignment 1",
        "max_grade": 100.0,
        "moodle_assignment_id": moodle_assignment_id,
        "grade": grade,
        "graded_at": now if grade is not None else None,
        "teacher_note": teacher_note,
        "moodle_synced_grade": moodle_synced_grade,
        "moodle_synced_at": now if moodle_synced_grade is not None else None,
        "created_at": now,
        "updated_at": now,
    }


def test_parse_moodle_submission_and_strips_file_token() -> None:
    """Submission parser classifies links, strips HTML, and removes token query params."""
    raw = {
        "status": "submitted",
        "timemodified": 1700000000,
        "plugins": [
            {
                "editorfields": [
                    {
                        "text": (
                            "<p>My doc: "
                            "https://docs.google.com/document/d/abc/edit "
                            "and https://colab.research.google.com/drive/xyz "
                            "and https://github.com/user/repo "
                            "and https://eolymp.com/en/submissions/12</p>"
                        )
                    }
                ],
                "fileareas": [
                    {
                        "files": [
                            {
                                "filename": "lab1.py",
                                "mimetype": "text/x-python",
                                "filesize": 512,
                                "fileurl": (
                                    "https://teaching.kse.org.ua/webservice/pluginfile.php/"
                                    "10/assignsubmission_file/submission_files/5/lab1.py"
                                    "?forcedownload=1&token=SECRET123"
                                ),
                            }
                        ]
                    }
                ],
            }
        ],
    }
    sub_status, submitted_at, links, files, text_preview = parse_moodle_submission(raw)
    assert sub_status == "submitted"
    assert submitted_at is not None
    assert [lnk.kind for lnk in links] == ["gdoc", "colab", "github", "eolymp"]
    assert "<p>" not in text_preview
    assert len(files) == 1
    assert "SECRET123" not in files[0].file_url
    assert "token=" not in files[0].file_url


def test_compute_sync_status_all_states() -> None:
    """Verify all 6 sync statuses behave cleanly."""
    assert (
        compute_sync_status(
            mapped=False, status="completed", local_grade=90, synced_grade=None, moodle_grade=None
        )
        == "not_linked"
    )
    assert (
        compute_sync_status(
            mapped=True, status="active", local_grade=None, synced_grade=None, moodle_grade=None
        )
        == "ungraded"
    )
    assert (
        compute_sync_status(
            mapped=True, status="completed", local_grade=90, synced_grade=None, moodle_grade=None
        )
        == "pending"
    )
    assert (
        compute_sync_status(
            mapped=True, status="completed", local_grade=90, synced_grade=80, moodle_grade=80
        )
        == "outdated"
    )
    assert (
        compute_sync_status(
            mapped=True, status="completed", local_grade=90, synced_grade=80, moodle_grade=90
        )
        == "synced"
    )
    assert (
        compute_sync_status(
            mapped=True, status="completed", local_grade=90, synced_grade=80, moodle_grade=75
        )
        == "conflict"
    )


def test_rbac_defenses_moodle_endpoints_block_students_and_foreign_teachers() -> None:
    """Students -> 403 on all Moodle defense routes; foreign teacher -> 403 on push/pull."""
    app = create_app(settings=_make_settings())
    session_id = uuid4()
    booking_id = uuid4()

    app.dependency_overrides[get_current_user] = lambda: _make_user("student")
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    with TestClient(app) as client:
        assert (
            client.post(
                f"/api/v1/defenses/sessions/{session_id}/moodle-push",
                json={"booking_ids": [str(booking_id)]},
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/v1/defenses/sessions/{session_id}/moodle-pull",
                json={"booking_ids": [str(booking_id)]},
            ).status_code
            == 403
        )
        assert (
            client.get(
                "/api/v1/defenses/moodle-file",
                params={"url": "https://teaching.kse.org.ua/webservice/pluginfile.php/1/a.py"},
            ).status_code
            == 403
        )

    foreign_session = _session_row(
        session_id=session_id,
        teacher_id=uuid4(),
        stream_id=uuid4(),
    )
    app.dependency_overrides[get_current_user] = lambda: _make_user("teacher")
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([foreign_session, []])
    with TestClient(app) as client:
        res_push = client.post(
            f"/api/v1/defenses/sessions/{session_id}/moodle-push",
            json={"booking_ids": [str(booking_id)]},
        )
    assert res_push.status_code == 403
    assert res_push.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE

    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([foreign_session, []])
    with TestClient(app) as client:
        res_pull = client.post(
            f"/api/v1/defenses/sessions/{session_id}/moodle-pull",
            json={"booking_ids": [str(booking_id)]},
        )
    assert res_pull.status_code == 403
    assert res_pull.json()["error"]["code"] == ErrorCode.FORBIDDEN_ROLE


def test_table_enrichment_and_graceful_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    """GET /table enriches rows in batch and falls back cleanly on Moodle upstream error."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    stream_id = uuid4()
    booking_id = uuid4()
    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    s_row = _session_row(session_id=session_id, teacher_id=teacher_id, stream_id=stream_id)
    t_row = _table_row(
        booking_id=booking_id,
        session_id=session_id,
        student_email="o.kovalenko@kse.org.ua",
        grade=90.0,
        moodle_assignment_id=15684,
    )

    async def _fake_users(self: MoodleClient, token: str, course_id: int) -> list[dict[str, Any]]:
        return [{"id": 701, "email": "o.kovalenko@kse.org.ua"}]

    async def _fake_subs(
        self: MoodleClient, token: str, assignment_ids: list[int]
    ) -> dict[int, list[dict[str, Any]]]:
        return {
            15684: [
                {
                    "userid": 701,
                    "status": "submitted",
                    "timemodified": 1700000000,
                    "plugins": [
                        {
                            "editorfields": [
                                {"text": "https://docs.google.com/document/d/demo/edit"}
                            ]
                        }
                    ],
                }
            ]
        }

    async def _fake_grades(
        self: MoodleClient, token: str, assignment_ids: list[int]
    ) -> dict[int, dict[int, float]]:
        return {15684: {701: 90.0}}

    async def _fake_assigns(self: MoodleClient, token: str, course_id: int) -> list[dict[str, Any]]:
        return [{"id": 15684, "cmid": 999, "name": "A1", "max_grade": 100.0, "duedate": None}]

    monkeypatch.setattr(MoodleClient, "get_enrolled_users", _fake_users)
    monkeypatch.setattr(MoodleClient, "get_submissions", _fake_subs)
    monkeypatch.setattr(MoodleClient, "get_grades", _fake_grades)
    monkeypatch.setattr(MoodleClient, "get_course_assignments", _fake_assigns)

    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([s_row, [], [t_row]])
    with TestClient(app) as client:
        res = client.get(
            f"/api/v1/defenses/sessions/{session_id}/table",
            headers={"X-Moodle-Token": "tok_valid_123456"},
        )
    assert res.status_code == 200
    assert res.headers["cache-control"] == "private, no-store"
    payload = res.json()
    assert payload["moodle_enriched"] is True
    assert payload["moodle_error"] is None
    moodle_info = payload["rows"][0]["moodle"]
    assert moodle_info["mapped"] is True
    assert moodle_info["sync_status"] == "synced"
    assert moodle_info["links"][0]["kind"] == "gdoc"
    assert "id=999&action=grader&userid=701" in moodle_info["grader_url"]

    # Upstream error -> graceful fallback (200 OK with moodle_enriched=False + moodle_error)
    async def _fail_users(self: MoodleClient, token: str, course_id: int) -> list[dict[str, Any]]:
        raise AppError(
            code=ErrorCode.MOODLE_UPSTREAM_ERROR,
            message="Moodle unavailable",
            status_code=502,
        )

    monkeypatch.setattr(MoodleClient, "get_enrolled_users", _fail_users)
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([s_row, [], [t_row]])
    with TestClient(app) as client:
        res_err = client.get(
            f"/api/v1/defenses/sessions/{session_id}/table",
            headers={"X-Moodle-Token": "tok_valid_123456"},
        )
    assert res_err.status_code == 200
    assert res_err.json()["moodle_enriched"] is False
    assert res_err.json()["moodle_error"] == "Moodle unavailable"
    assert len(res_err.json()["rows"]) == 1


def test_moodle_push_skips_failed_and_conflicts_and_optional_comments(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Push skips failed rows & conflicts unless overwrite_conflicts=True; comments opt-in."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    stream_id = uuid4()
    b_ok, b_conflict, b_failed = uuid4(), uuid4(), uuid4()
    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    s_row = _session_row(session_id=session_id, teacher_id=teacher_id, stream_id=stream_id)
    rows = [
        _table_row(
            booking_id=b_ok,
            session_id=session_id,
            student_email="ok@kse.org.ua",
            student_name="OK Student",
            status="completed",
            grade=95.0,
            teacher_note="Чудовий захист",
        ),
        _table_row(
            booking_id=b_conflict,
            session_id=session_id,
            student_email="cf@kse.org.ua",
            student_name="Conflict Student",
            status="completed",
            grade=88.0,
            moodle_synced_grade=None,
        ),
        _table_row(
            booking_id=b_failed,
            session_id=session_id,
            student_email="fl@kse.org.ua",
            student_name="Failed Student",
            status="failed",
            grade=0.0,
        ),
    ]
    saved_calls: list[tuple[int, list[dict[str, Any]]]] = []

    async def _fake_users(self: MoodleClient, token: str, course_id: int) -> list[dict[str, Any]]:
        return [
            {"id": 1, "email": "ok@kse.org.ua"},
            {"id": 2, "email": "cf@kse.org.ua"},
            {"id": 3, "email": "fl@kse.org.ua"},
        ]

    async def _fake_grades(
        self: MoodleClient, token: str, assignment_ids: list[int]
    ) -> dict[int, dict[int, float]]:
        return {15684: {2: 70.0}}

    async def _fake_save(
        self: MoodleClient, token: str, assignment_id: int, grades: list[dict[str, Any]]
    ) -> None:
        saved_calls.append((assignment_id, grades))

    monkeypatch.setattr(MoodleClient, "get_enrolled_users", _fake_users)
    monkeypatch.setattr(MoodleClient, "get_grades", _fake_grades)
    monkeypatch.setattr(MoodleClient, "save_grades", _fake_save)

    # 1. Default: overwrite_conflicts=False, include_comments=False
    conn1 = _FakeAsyncConnection([s_row, [], rows, None])
    app.dependency_overrides[get_db_conn] = lambda: conn1
    with TestClient(app) as client:
        res1 = client.post(
            f"/api/v1/defenses/sessions/{session_id}/moodle-push",
            headers={"X-Moodle-Token": "tok_valid_123456"},
            json={"booking_ids": [str(b_ok), str(b_conflict), str(b_failed)]},
        )
    assert res1.status_code == 200
    p1 = res1.json()
    assert p1["pushed_booking_ids"] == [str(b_ok)]
    assert len(p1["skipped"]) == 2
    assert saved_calls == [(15684, [{"userid": 1, "grade": 95.0}])]
    assert conn1.tx_entries == 1
    sync_params_1 = [p for q, p in conn1.tx_writes if "defense_booking_moodle_sync" in q]
    assert sync_params_1 == [(b_ok, 95.0)]

    # 2. With overwrite_conflicts=True, include_comments=True
    saved_calls.clear()
    conn2 = _FakeAsyncConnection([s_row, [], rows, None, None])
    app.dependency_overrides[get_db_conn] = lambda: conn2
    with TestClient(app) as client:
        res2 = client.post(
            f"/api/v1/defenses/sessions/{session_id}/moodle-push",
            headers={"X-Moodle-Token": "tok_valid_123456"},
            json={
                "booking_ids": [str(b_ok), str(b_conflict)],
                "overwrite_conflicts": True,
                "include_comments": True,
            },
        )
    assert res2.status_code == 200
    assert res2.json()["pushed_count"] == 2
    assert saved_calls == [
        (
            15684,
            [
                {"userid": 1, "grade": 95.0, "comment": "Чудовий захист"},
                {"userid": 2, "grade": 88.0},
            ],
        )
    ]
    assert conn2.tx_entries == 1
    sync_params_2 = [p for q, p in conn2.tx_writes if "defense_booking_moodle_sync" in q]
    assert sync_params_2 == sorted(
        [(b_ok, 95.0), (b_conflict, 88.0)], key=lambda pair: str(pair[0])
    )


def test_moodle_pull_updates_booking_and_sync_table(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pull writes Moodle grade into defense_bookings, completes active rows, and logs sync."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    stream_id = uuid4()
    b_active = uuid4()
    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    s_row = _session_row(session_id=session_id, teacher_id=teacher_id, stream_id=stream_id)
    active_row = _table_row(
        booking_id=b_active,
        session_id=session_id,
        student_email="st@kse.org.ua",
        status="active",
        grade=None,
    )

    async def _fake_users(self: MoodleClient, token: str, course_id: int) -> list[dict[str, Any]]:
        return [{"id": 55, "email": "st@kse.org.ua"}]

    async def _fake_grades(
        self: MoodleClient, token: str, assignment_ids: list[int]
    ) -> dict[int, dict[int, float]]:
        return {15684: {55: 84.5}}

    monkeypatch.setattr(MoodleClient, "get_enrolled_users", _fake_users)
    monkeypatch.setattr(MoodleClient, "get_grades", _fake_grades)

    conn = _FakeAsyncConnection(
        [
            s_row,  # get_session_by_id
            [],  # _load_groups_for_sessions
            [active_row],  # list_session_table_rows
            {"id": session_id, "teacher_id": teacher_id},  # lock_session_for_update
            [{"id": b_active, "status": "active", "grade": None}],  # get_session_bookings_by_ids
            {"id": b_active},  # update_booking
            None,  # upsert_moodle_sync_records
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/defenses/sessions/{session_id}/moodle-pull",
            headers={"X-Moodle-Token": "tok_valid_123456"},
            json={"booking_ids": [str(b_active)]},
        )
    assert res.status_code == 200
    assert res.json()["pulled_count"] == 1
    assert conn.tx_entries == 1
    upd_sql, upd_params = next(
        (q, p) for q, p in conn.tx_writes if "UPDATE public.defense_bookings" in q
    )
    upd_sets = parse_update_sets(upd_sql, upd_params)
    assert upd_sets["grade"] == 84.5
    assert upd_sets["status"] == "completed"
    assert isinstance(upd_sets["graded_at"], datetime)
    assert upd_params[-1] == b_active
    sync_params = [p for q, p in conn.tx_writes if "defense_booking_moodle_sync" in q]
    assert sync_params == [(b_active, 84.5)]


def test_moodle_push_partial_failure_persists_succeeded_batch(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """When batch 2 fails in Moodle, batch 1 sync markers are persisted and returned in details."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    stream_id = uuid4()
    b1, b2 = uuid4(), uuid4()
    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    s_row = _session_row(session_id=session_id, teacher_id=teacher_id, stream_id=stream_id)
    rows = [
        _table_row(
            booking_id=b1,
            session_id=session_id,
            student_email="a@kse.org.ua",
            student_name="Alice",
            status="completed",
            grade=91.0,
            moodle_assignment_id=1001,
        ),
        _table_row(
            booking_id=b2,
            session_id=session_id,
            student_email="b@kse.org.ua",
            student_name="Bob",
            status="completed",
            grade=85.0,
            moodle_assignment_id=1002,
        ),
    ]

    async def _fake_users(self: MoodleClient, token: str, course_id: int) -> list[dict[str, Any]]:
        return [{"id": 11, "email": "a@kse.org.ua"}, {"id": 12, "email": "b@kse.org.ua"}]

    async def _fake_grades(
        self: MoodleClient, token: str, assignment_ids: list[int]
    ) -> dict[int, dict[int, float]]:
        return {}

    async def _partial_fail_save(
        self: MoodleClient, token: str, assignment_id: int, grades: list[dict[str, Any]]
    ) -> None:
        if assignment_id == 1002:
            raise AppError(
                code=ErrorCode.MOODLE_UPSTREAM_ERROR,
                message="Moodle timeout",
                status_code=502,
            )

    monkeypatch.setattr(MoodleClient, "get_enrolled_users", _fake_users)
    monkeypatch.setattr(MoodleClient, "get_grades", _fake_grades)
    monkeypatch.setattr(MoodleClient, "save_grades", _partial_fail_save)

    conn = _FakeAsyncConnection([s_row, [], rows, None])
    app.dependency_overrides[get_db_conn] = lambda: conn
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/defenses/sessions/{session_id}/moodle-push",
            headers={"X-Moodle-Token": "tok_valid_123456"},
            json={"booking_ids": [str(b1), str(b2)]},
        )
    assert res.status_code == 502
    details = res.json()["error"]["details"]
    assert details["failed_assignment_id"] == 1002
    assert details["pushed_booking_ids"] == [str(b1)]
    assert details["pushed_count"] == 1
    assert conn.tx_entries == 1
    sync_params = [p for q, p in conn.tx_writes if "defense_booking_moodle_sync" in q]
    assert sync_params == [(b1, 91.0)]


def test_moodle_pull_skips_cancelled_in_flight_toctou(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Pull re-reads live status under FOR UPDATE and skips rows cancelled mid-flight."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    stream_id = uuid4()
    b_active = uuid4()
    teacher = _make_user("teacher", user_id=teacher_id)
    app.dependency_overrides[get_current_user] = lambda: teacher

    s_row = _session_row(session_id=session_id, teacher_id=teacher_id, stream_id=stream_id)
    active_row = _table_row(
        booking_id=b_active,
        session_id=session_id,
        student_email="st@kse.org.ua",
        status="active",
        grade=None,
    )

    async def _fake_users(self: MoodleClient, token: str, course_id: int) -> list[dict[str, Any]]:
        return [{"id": 55, "email": "st@kse.org.ua"}]

    async def _fake_grades(
        self: MoodleClient, token: str, assignment_ids: list[int]
    ) -> dict[int, dict[int, float]]:
        return {15684: {55: 84.5}}

    monkeypatch.setattr(MoodleClient, "get_enrolled_users", _fake_users)
    monkeypatch.setattr(MoodleClient, "get_grades", _fake_grades)

    conn = _FakeAsyncConnection(
        [
            s_row,  # get_session_by_id
            [],  # _load_groups_for_sessions
            [active_row],  # list_session_table_rows (saw active before HTTP)
            {"id": session_id, "teacher_id": teacher_id},  # lock_session_for_update
            [{"id": b_active, "status": "cancelled", "grade": None}],  # cancelled in-flight!
        ]
    )
    app.dependency_overrides[get_db_conn] = lambda: conn
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/defenses/sessions/{session_id}/moodle-pull",
            headers={"X-Moodle-Token": "tok_valid_123456"},
            json={"booking_ids": [str(b_active)]},
        )
    assert res.status_code == 200
    payload = res.json()
    assert payload["pulled_count"] == 0
    assert payload["pulled_booking_ids"] == []
    assert len(payload["skipped"]) == 1
    assert not any("UPDATE public.defense_bookings" in q for q, _ in conn.executed)


def test_moodle_file_proxy_ssrf_guard(monkeypatch: pytest.MonkeyPatch) -> None:
    """File proxy blocks SSRF hosts/schemes/traversal, redirects, and >25 MB streams."""
    base = "https://teaching.kse.org.ua"
    for bad_url in (
        "http://169.254.169.254/latest/meta-data/",
        "https://evil.com/webservice/pluginfile.php/1/a.py",
        "https://user@teaching.kse.org.ua/webservice/pluginfile.php/1/a.py",
        "https://teaching.kse.org.ua/admin/index.php",
        "https://teaching.kse.org.ua/webservice/pluginfile.php/1/../secret.txt",
        "https://teaching.kse.org.ua/webservice/pluginfile.php/1/%2e%2e/secret.txt",
        "https://teaching.kse.org.ua/webservice/pluginfile.php/1/%252e%252e/secret.txt",
        "https://teaching.kse.org.ua/webservice/pluginfile.php/1/a%5cb.txt",
    ):
        with pytest.raises(AppError) as exc:
            validate_moodle_file_url(bad_url, base)
        assert exc.value.status_code == 400

    valid_url = (
        "https://teaching.kse.org.ua/webservice/pluginfile.php/"
        "10/assignsubmission_file/submission_files/5/report.html?forcedownload=1"
    )
    assert validate_moodle_file_url(valid_url, base) == valid_url

    def _make_fake_client(
        status_code: int,
        headers: dict[str, str],
        chunks: list[bytes],
    ) -> tuple[type, list[str]]:
        closed_events: list[str] = []

        class _FakeStreamResp:
            def __init__(self) -> None:
                self.status_code = status_code
                self.headers = headers

            async def aiter_bytes(self) -> AsyncIterator[bytes]:
                for ch in chunks:
                    yield ch

            async def aclose(self) -> None:
                closed_events.append("upstream")

        class _FakeAsyncClient:
            def __init__(self, **kwargs: Any) -> None:
                assert kwargs.get("follow_redirects") is False

            def build_request(self, method: str, url: str) -> tuple[str, str]:
                assert method == "GET"
                assert "token=my_secret_tok" in url
                return (method, url)

            async def send(
                self, request: tuple[str, str], *, stream: bool = False
            ) -> _FakeStreamResp:
                assert stream is True
                assert request[0] == "GET"
                return _FakeStreamResp()

            async def aclose(self) -> None:
                closed_events.append("client")

        return _FakeAsyncClient, closed_events

    app = create_app(settings=_make_settings())
    app.dependency_overrides[get_current_user] = lambda: _make_user("teacher")
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])

    # 1. Valid HTML submission -> coerced to octet-stream + nosniff + private, no-store
    fake_cls, closed_ok = _make_fake_client(
        200,
        {"content-type": "text/html; charset=utf-8", "content-length": "13"},
        [b"<h1>Test</h1>"],
    )
    monkeypatch.setattr(httpx, "AsyncClient", fake_cls)
    with TestClient(app) as client:
        res = client.get(
            "/api/v1/defenses/moodle-file",
            params={"url": valid_url},
            headers={"X-Moodle-Token": "my_secret_tok"},
        )
    assert res.status_code == 200
    assert res.content == b"<h1>Test</h1>"
    assert res.headers["content-type"] == "application/octet-stream"
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["cache-control"] == "private, no-store"
    assert 'filename="report.html"' in res.headers["content-disposition"]
    assert "my_secret_tok" not in str(res.headers)
    assert closed_ok == ["upstream", "client"]

    # 2. Upstream 302 redirect -> rejected with 502 and closes resources
    fake_cls, closed_redir = _make_fake_client(
        302, {"location": "https://evil.com/steal"}, []
    )
    monkeypatch.setattr(httpx, "AsyncClient", fake_cls)
    with TestClient(app) as client:
        res_redir = client.get(
            "/api/v1/defenses/moodle-file",
            params={"url": valid_url},
            headers={"X-Moodle-Token": "my_secret_tok"},
        )
    assert res_redir.status_code == 502
    assert closed_redir == ["upstream", "client"]

    # 3. Content-Length > 25 MB -> rejected with 502 before streaming and closes resources
    fake_cls, closed_cl = _make_fake_client(
        200,
        {"content-type": "application/octet-stream", "content-length": str(26 * 1024 * 1024)},
        [],
    )
    monkeypatch.setattr(httpx, "AsyncClient", fake_cls)
    with TestClient(app) as client:
        res_cl = client.get(
            "/api/v1/defenses/moodle-file",
            params={"url": valid_url},
            headers={"X-Moodle-Token": "my_secret_tok"},
        )
    assert res_cl.status_code == 502
    assert closed_cl == ["upstream", "client"]

    # 4. Stream exceeding 25 MB without Content-Length -> aborts mid-stream & closes resources
    fake_cls, closed_big = _make_fake_client(
        200,
        {"content-type": "application/octet-stream"},
        [b"x" * (13 * 1024 * 1024), b"y" * (13 * 1024 * 1024)],
    )
    monkeypatch.setattr(httpx, "AsyncClient", fake_cls)
    with TestClient(app) as client, pytest.raises(RuntimeError, match="25 MB"):
        client.get(
            "/api/v1/defenses/moodle-file",
            params={"url": valid_url},
            headers={"X-Moodle-Token": "my_secret_tok"},
        )
    assert closed_big == ["upstream", "client"]


def test_moodle_file_proxy_closes_client_when_upstream_aclose_raises(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """download_moodle_file must still close httpx.AsyncClient if upstream.aclose() raises."""
    valid_url = (
        "https://teaching.kse.org.ua/webservice/pluginfile.php/"
        "10/assignsubmission_file/submission_files/5/report.pdf"
    )
    closed_events: list[str] = []

    class _ExplodingUpstream:
        status_code = 200
        headers = {"content-type": "application/pdf", "content-length": "5"}

        async def aiter_bytes(self) -> AsyncIterator[bytes]:
            yield b"hello"

        async def aclose(self) -> None:
            closed_events.append("upstream_raise")
            raise OSError("broken pipe on close")

    class _TrackingClient:
        def __init__(self, **kwargs: Any) -> None:
            pass

        def build_request(self, method: str, url: str) -> tuple[str, str]:
            return (method, url)

        async def send(
            self, request: tuple[str, str], *, stream: bool = False
        ) -> _ExplodingUpstream:
            return _ExplodingUpstream()

        async def aclose(self) -> None:
            closed_events.append("client_closed")

    app = create_app(settings=_make_settings())
    app.dependency_overrides[get_current_user] = lambda: _make_user("teacher")
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    monkeypatch.setattr(httpx, "AsyncClient", _TrackingClient)

    with TestClient(app) as client, pytest.raises(OSError, match="broken pipe"):
        client.get(
            "/api/v1/defenses/moodle-file",
            params={"url": valid_url},
            headers={"X-Moodle-Token": "my_secret_tok"},
        )
    assert closed_events == ["upstream_raise", "client_closed"]

    # Also verify pre-stream error path (e.g. 302 redirect) still closes client.
    closed_events.clear()

    class _RedirectUpstream(_ExplodingUpstream):
        status_code = 302
        headers = {"location": "https://evil.example/file"}

    class _RedirectClient(_TrackingClient):
        async def send(
            self, request: tuple[str, str], *, stream: bool = False
        ) -> _RedirectUpstream:
            return _RedirectUpstream()

    monkeypatch.setattr(httpx, "AsyncClient", _RedirectClient)
    with TestClient(app) as client, pytest.raises(OSError, match="broken pipe"):
        client.get(
            "/api/v1/defenses/moodle-file",
            params={"url": valid_url},
            headers={"X-Moodle-Token": "my_secret_tok"},
        )
    assert closed_events == ["upstream_raise", "client_closed"]


def test_httpx_logger_clamped_and_moodle_file_does_not_leak_token(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """create_app clamps httpx/httpcore to WARNING so ?token= URLs are never logged at INFO."""
    secret_token = "tok_ultra_secret_file_proxy_99999"
    valid_url = (
        "https://teaching.kse.org.ua/webservice/pluginfile.php/"
        "10/assignsubmission_file/submission_files/5/report.pdf"
    )
    orig_client = httpx.AsyncClient

    def _mock_transport(request: httpx.Request) -> httpx.Response:
        assert secret_token in str(request.url)
        return httpx.Response(
            200,
            headers={"content-type": "application/pdf", "content-length": "5"},
            content=b"%PDF-",
        )

    def _patched_client(*args: Any, **kwargs: Any) -> httpx.AsyncClient:
        kwargs["transport"] = httpx.MockTransport(_mock_transport)
        return orig_client(*args, **kwargs)

    # Reset logger levels first to prove create_app() enforces WARNING itself.
    logging.getLogger("httpx").setLevel(logging.INFO)
    logging.getLogger("httpcore").setLevel(logging.INFO)
    app = create_app(settings=_make_settings())
    assert logging.getLogger("httpx").level >= logging.WARNING
    assert logging.getLogger("httpcore").level >= logging.WARNING

    app.dependency_overrides[get_current_user] = lambda: _make_user("teacher")
    app.dependency_overrides[get_db_conn] = lambda: _FakeAsyncConnection([])
    monkeypatch.setattr(httpx, "AsyncClient", _patched_client)

    with caplog.at_level(logging.INFO):
        with TestClient(app) as client:
            res = client.get(
                "/api/v1/defenses/moodle-file",
                params={"url": valid_url},
                headers={"X-Moodle-Token": secret_token},
            )
    assert res.status_code == 200
    assert res.content == b"%PDF-"
    assert secret_token not in caplog.text


def test_moodle_pull_skips_grade_exceeding_max_grade(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pull skips Moodle grades higher than the local assignment max_grade."""
    app = create_app(settings=_make_settings())
    teacher_id = uuid4()
    session_id = uuid4()
    stream_id = uuid4()
    b_active = uuid4()
    app.dependency_overrides[get_current_user] = lambda: _make_user("teacher", user_id=teacher_id)

    s_row = _session_row(session_id=session_id, teacher_id=teacher_id, stream_id=stream_id)
    active_row = _table_row(
        booking_id=b_active,
        session_id=session_id,
        student_email="st@kse.org.ua",
        status="active",
        grade=None,
    )
    active_row["max_grade"] = 50.0

    async def _fake_users(self: MoodleClient, token: str, course_id: int) -> list[dict[str, Any]]:
        return [{"id": 55, "email": "st@kse.org.ua"}]

    async def _fake_grades(
        self: MoodleClient, token: str, assignment_ids: list[int]
    ) -> dict[int, dict[int, float]]:
        return {15684: {55: 75.0}}

    monkeypatch.setattr(MoodleClient, "get_enrolled_users", _fake_users)
    monkeypatch.setattr(MoodleClient, "get_grades", _fake_grades)

    conn = _FakeAsyncConnection([s_row, [], [active_row]])
    app.dependency_overrides[get_db_conn] = lambda: conn
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/defenses/sessions/{session_id}/moodle-pull",
            headers={"X-Moodle-Token": "tok_valid_123456"},
            json={"booking_ids": [str(b_active)]},
        )
    assert res.status_code == 200
    payload = res.json()
    assert payload["pulled_count"] == 0
    assert payload["pulled_booking_ids"] == []
    assert len(payload["skipped"]) == 1
    assert payload["skipped"][0]["booking_id"] == str(b_active)
    assert not any("UPDATE public.defense_bookings" in q for q, _ in conn.executed)
