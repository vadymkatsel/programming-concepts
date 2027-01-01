"""Unit tests for MoodleClient transport behavior, XSS escaping, and token hygiene."""

import logging
from urllib.parse import parse_qs

import httpx
import pytest

from app.infra.errors import AppError, ErrorCode
from app.infra.moodle import MoodleClient

BASE_URL = "https://teaching.kse.org.ua"
SECRET_TOKEN = "super_secret_moodle_token_9f8e7d6c5b"


def _parse_form_body(request: httpx.Request) -> dict[str, str]:
    parsed = parse_qs(request.content.decode("utf-8"), keep_blank_values=True)
    return {k: v[0] for k, v in parsed.items()}


async def test_call_function_happy_path_and_no_token_in_logs(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """call_function posts form-encoded Moodle params and never logs the token."""
    captured: list[tuple[str, dict[str, str]]] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        captured.append((str(request.url), _parse_form_body(request)))
        return httpx.Response(200, json={"userid": 42, "fullname": "Ada Lovelace"})

    client = MoodleClient(BASE_URL, transport=httpx.MockTransport(_handler))
    with caplog.at_level(logging.DEBUG):
        data = await client.call_function(
            "core_webservice_get_site_info",
            SECRET_TOKEN,
            {"extra": "value"},
        )

    assert data == {"userid": 42, "fullname": "Ada Lovelace"}
    assert len(captured) == 1
    url, form = captured[0]
    assert url == f"{BASE_URL}/webservice/rest/server.php"
    assert form == {
        "wstoken": SECRET_TOKEN,
        "wsfunction": "core_webservice_get_site_info",
        "moodlewsrestformat": "json",
        "extra": "value",
    }
    assert SECRET_TOKEN not in caplog.text


@pytest.mark.parametrize(
    ("status_code", "response_kwargs", "expected_errorcode"),
    [
        (500, {"text": f"internal crash echoing {SECRET_TOKEN}"}, None),
        (
            200,
            {
                "json": {
                    "exception": "moodle_exception",
                    "errorcode": "invalidtoken",
                    "message": "Invalid token - token not found",
                }
            },
            "invalidtoken",
        ),
        (
            200,
            {
                "json": {
                    "exception": "moodle_exception",
                    "errorcode": "custom_echo",
                    "message": f"Upstream failed with wstoken={SECRET_TOKEN}",
                }
            },
            "custom_echo",
        ),
        (200, {"text": "<html>not json</html>"}, None),
    ],
)
async def test_call_function_errors_map_to_502_and_never_leak_token(
    caplog: pytest.LogCaptureFixture,
    status_code: int,
    response_kwargs: dict[str, object],
    expected_errorcode: str | None,
) -> None:
    """HTTP 500, Moodle exception JSON, and invalid JSON raise 502 without leaking token."""

    def _handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code, **response_kwargs)  # type: ignore[arg-type]

    client = MoodleClient(BASE_URL, transport=httpx.MockTransport(_handler))
    with caplog.at_level(logging.DEBUG):
        with pytest.raises(AppError) as exc_info:
            await client.call_function("mod_assign_get_grades", SECRET_TOKEN)

    exc = exc_info.value
    assert exc.status_code == 502
    assert exc.code == ErrorCode.MOODLE_UPSTREAM_ERROR
    assert exc.details is not None
    assert exc.details["wsfunction"] == "mod_assign_get_grades"
    if expected_errorcode is not None:
        assert exc.details["moodle_errorcode"] == expected_errorcode

    assert SECRET_TOKEN not in exc.message
    assert SECRET_TOKEN not in str(exc.details)
    assert SECRET_TOKEN not in caplog.text
    if expected_errorcode == "custom_echo":
        assert "[REDACTED]" in exc.message


async def test_save_grades_form_encoding_and_xss_sanitization(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """save_grades encodes form fields, escapes HTML/newlines, and keeps token out of logs."""
    captured: list[dict[str, str]] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        captured.append(_parse_form_body(request))
        return httpx.Response(200, text="null", headers={"content-type": "application/json"})

    client = MoodleClient(BASE_URL, transport=httpx.MockTransport(_handler))
    with caplog.at_level(logging.DEBUG):
        await client.save_grades(SECRET_TOKEN, 15684, [])
        assert captured == []

        await client.save_grades(
            SECRET_TOKEN,
            15684,
            [
                {
                    "userid": 101,
                    "grade": 92.5,
                    "comment": "<script>alert(1)</script>\nline2",
                },
                {
                    "userid": 202,
                    "grade": 80,
                },
            ],
        )

    assert len(captured) == 1
    form = captured[0]
    assert form["wstoken"] == SECRET_TOKEN
    assert form["wsfunction"] == "mod_assign_save_grades"
    assert form["moodlewsrestformat"] == "json"
    assert form["assignmentid"] == "15684"
    assert form["applytoall"] == "0"

    assert form["grades[0][userid]"] == "101"
    assert form["grades[0][grade]"] == "92.5"
    assert form["grades[0][attemptnumber]"] == "-1"
    assert form["grades[0][addattempt]"] == "0"
    assert form["grades[0][workflowstate]"] == ""
    assert (
        form["grades[0][plugindata][assignfeedbackcomments_editor][text]"]
        == "<p>&lt;script&gt;alert(1)&lt;/script&gt;<br>line2</p>"
    )
    assert form["grades[0][plugindata][assignfeedbackcomments_editor][format]"] == "1"

    assert form["grades[1][userid]"] == "202"
    assert form["grades[1][grade]"] == "80.0"
    assert "grades[1][plugindata][assignfeedbackcomments_editor][text]" not in form

    assert SECRET_TOKEN not in caplog.text
