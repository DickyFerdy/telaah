from typing import Any

import httpx
import pytest
from app.core.ai_errors import AIServiceError
from app.core.config import VERTEX_AI_BASE_URL, settings
from app.llm.client import (
    generate_structured_json,
    generate_text_answer,
    stream_generate_answer,
)
from httpx import Request, Response


class _MockStreamResponse:
    def __init__(self, status_code: int, lines: list[str], url: str) -> None:
        self.status_code = status_code
        self._lines = lines
        self._request = Request("POST", url)

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise httpx.HTTPStatusError(
                f"HTTP {self.status_code}",
                request=self._request,
                response=Response(self.status_code, request=self._request),
            )

    async def aiter_lines(self):
        for line in self._lines:
            yield line


class _MockStreamContext:
    def __init__(self, response: _MockStreamResponse) -> None:
        self._response = response

    async def __aenter__(self) -> _MockStreamResponse:
        return self._response

    async def __aexit__(self, exc_type: object, exc: object, tb: object) -> None:
        return None


@pytest.mark.asyncio
async def test_stream_generate_answer_vertex_ai_and_retry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-vertex-key")
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "vertex_ai")
    monkeypatch.setattr(settings, "gemini_chat_model", "gemini-2.5-flash")

    async def no_sleep(_seconds: float) -> None:
        return None

    monkeypatch.setattr("app.llm.client.asyncio.sleep", no_sleep)

    attempts = 0
    captured: dict[str, Any] = {}

    def mock_stream(self, method, url, *args, **kwargs):
        nonlocal attempts
        attempts += 1
        captured["url"] = str(url)
        captured["headers"] = kwargs.get("headers", {})
        captured["json"] = kwargs.get("json", {})

        if attempts == 1:
            return _MockStreamContext(_MockStreamResponse(429, [], str(url)))

        sse_lines = [
            'data: {"candidates": [{"content": {"parts": [{"text": "Halo "}]}}], "usageMetadata": {"promptTokenCount": 42, "candidatesTokenCount": 3}}',
            'data: {"candidates": [{"content": {"parts": [{"text": "dunia [1]."}]}}], "usageMetadata": {"promptTokenCount": 42, "candidatesTokenCount": 7}}',
            "data: [DONE]",
        ]
        return _MockStreamContext(_MockStreamResponse(200, sse_lines, str(url)))

    monkeypatch.setattr("httpx.AsyncClient.stream", mock_stream)

    usage_out: dict[str, int] = {}
    tokens = [
        token
        async for token in stream_generate_answer(
            prompt="Apa inti paper ini?",
            system_instruction="Jawab berdasarkan konteks.",
            usage_out=usage_out,
        )
    ]

    assert attempts == 2
    assert "".join(tokens) == "Halo dunia [1]."
    assert usage_out == {"input_tokens": 42, "output_tokens": 7}
    assert (
        captured["url"]
        == f"{VERTEX_AI_BASE_URL}/gemini-2.5-flash:streamGenerateContent?alt=sse"
    )
    assert captured["headers"] == {
        "Content-Type": "application/json",
        "x-goog-api-key": "AQ.test-vertex-key",
    }
    assert captured["json"]["contents"][0]["role"] == "user"


@pytest.mark.asyncio
async def test_generate_structured_json_vertex_ai_and_retry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-vertex-key")
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "vertex_ai")
    monkeypatch.setattr(settings, "gemini_chat_model", "gemini-2.5-flash")

    async def no_sleep(_seconds: float) -> None:
        return None

    monkeypatch.setattr("app.llm.client.asyncio.sleep", no_sleep)

    attempts = 0
    captured: dict[str, Any] = {}

    async def mock_post(self, url, *args, **kwargs):
        nonlocal attempts
        attempts += 1
        captured["url"] = str(url)
        captured["headers"] = kwargs.get("headers", {})
        captured["json"] = kwargs.get("json", {})
        req = Request("POST", str(url))
        if attempts == 1:
            return Response(503, json={"error": {"message": "unavailable"}}, request=req)
        return Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"text": '```json\n{"tldr": "Ringkasan uji"}\n```'}
                            ]
                        }
                    }
                ]
            },
            request=req,
        )

    monkeypatch.setattr("httpx.AsyncClient.post", mock_post)

    result = await generate_structured_json(
        prompt="Ringkas paper",
        system_instruction="Hasilkan JSON.",
    )

    assert attempts == 2
    assert result == {"tldr": "Ringkasan uji"}
    assert captured["url"] == f"{VERTEX_AI_BASE_URL}/gemini-2.5-flash:generateContent"
    assert captured["headers"] == {
        "Content-Type": "application/json",
        "x-goog-api-key": "AQ.test-vertex-key",
    }
    assert captured["json"]["contents"][0]["role"] == "user"


@pytest.mark.asyncio
async def test_generate_text_answer_vertex_ai(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-vertex-key")
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "vertex_ai")
    monkeypatch.setattr(settings, "gemini_chat_model", "gemini-2.5-flash")

    captured: dict[str, Any] = {}

    async def mock_post(self, url, *args, **kwargs):
        captured["url"] = str(url)
        captured["headers"] = kwargs.get("headers", {})
        captured["json"] = kwargs.get("json", {})
        req = Request("POST", str(url))
        return Response(
            200,
            json={
                "candidates": [
                    {"content": {"parts": [{"text": "Attention adalah mekanisme bobot."}]}}
                ]
            },
            request=req,
        )

    monkeypatch.setattr("httpx.AsyncClient.post", mock_post)

    ans = await generate_text_answer(
        prompt="Jelaskan attention",
        system_instruction="Jelaskan singkat.",
    )
    assert ans == "Attention adalah mekanisme bobot."
    assert captured["url"] == f"{VERTEX_AI_BASE_URL}/gemini-2.5-flash:generateContent"
    assert captured["headers"]["x-goog-api-key"] == "AQ.test-vertex-key"
    assert captured["json"]["contents"][0]["role"] == "user"


@pytest.mark.asyncio
async def test_generate_text_answer_403_fails_fast(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-vertex-key")
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "vertex_ai")

    attempts = 0

    async def mock_post(self, url, *args, **kwargs):
        nonlocal attempts
        attempts += 1
        req = Request("POST", str(url))
        return Response(403, json={"error": {"message": "Billing required"}}, request=req)

    monkeypatch.setattr("httpx.AsyncClient.post", mock_post)

    with pytest.raises(AIServiceError) as exc_info:
        await generate_text_answer(
            prompt="Jelaskan attention",
            system_instruction="Jelaskan singkat.",
        )

    assert attempts == 1
    assert exc_info.value.code == "auth_error"
    assert exc_info.value.upstream_status == 403
