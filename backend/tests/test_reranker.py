import uuid

import pytest
from app.core.config import VERTEX_AI_BASE_URL, settings
from app.retrieval.reranker import rerank_chunks
from app.retrieval.vector import RetrievedChunk
from httpx import Request, Response


def make_chunk(
    text: str,
    score: float = 0.5,
    section: str = "experiments_results",
    page_start: int = 1,
) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=uuid.uuid4(),
        paper_id=uuid.uuid4(),
        section=section,
        page_start=page_start,
        page_end=page_start,
        text=text,
        bbox={},
        similarity_score=score,
    )


@pytest.mark.asyncio
async def test_rerank_chunks_few_items() -> None:
    chunks = [make_chunk("Chunk 1"), make_chunk("Chunk 2")]
    # Jika item <= top_n, langsung return
    res = await rerank_chunks("query", chunks, top_n=5)
    assert len(res) == 2


@pytest.mark.asyncio
async def test_rerank_chunks_fallback_lexical(monkeypatch: pytest.MonkeyPatch) -> None:
    # Set mode testing -> menguji fallback leksikal
    monkeypatch.setattr(settings, "environment", "testing")
    monkeypatch.setattr(settings, "gemini_api_key", "")

    chunks = [
        make_chunk("Irrelevant text about astronomy.", score=0.9),
        make_chunk("Highly relevant text discussing neural network optimization.", score=0.6),
        make_chunk("General introduction to mathematics.", score=0.5),
    ]

    res = await rerank_chunks("neural network optimization", chunks, top_n=2)
    assert len(res) == 2
    # Chunk ke-2 memiliki overlap kata terbanyak -> harus naik ke peringkat 1
    assert "neural network optimization" in res[0].text


@pytest.mark.asyncio
async def test_rerank_chunks_gemini_mock(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-vertex-key")
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "vertex_ai")
    monkeypatch.setattr(settings, "gemini_rerank_model", "gemini-2.5-flash")

    chunks = [
        make_chunk("Alpha chunk"),
        make_chunk("Beta chunk"),
        make_chunk("Gamma chunk"),
    ]

    mock_payload = {
        "candidates": [
            {
                "content": {
                    "parts": [{"text": "[2, 0]"}]
                }
            }
        ]
    }
    captured: dict[str, object] = {}

    async def mock_post(self, url, *args, **kwargs):
        captured["url"] = str(url)
        captured["headers"] = kwargs.get("headers", {})
        captured["json"] = kwargs.get("json", {})
        req = Request("POST", str(url))
        return Response(200, json=mock_payload, request=req)

    monkeypatch.setattr("httpx.AsyncClient.post", mock_post)

    res = await rerank_chunks("test query", chunks, top_n=2)
    assert len(res) == 2
    assert res[0].text == "Gamma chunk"
    assert res[1].text == "Alpha chunk"
    assert captured["url"] == f"{VERTEX_AI_BASE_URL}/gemini-2.5-flash:generateContent"
    assert captured["headers"] == {
        "Content-Type": "application/json",
        "x-goog-api-key": "AQ.test-vertex-key",
    }
    assert captured["json"]["contents"][0]["role"] == "user"


@pytest.mark.asyncio
async def test_rerank_chunks_retry_on_429_then_success(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-vertex-key")
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "vertex_ai")
    monkeypatch.setattr(settings, "gemini_rerank_model", "gemini-2.5-flash")

    async def no_sleep(_seconds: float) -> None:
        return None

    monkeypatch.setattr("app.retrieval.reranker.asyncio.sleep", no_sleep)

    chunks = [
        make_chunk("Alpha chunk"),
        make_chunk("Beta chunk"),
        make_chunk("Gamma chunk"),
    ]

    attempts = 0

    async def mock_post(self, url, *args, **kwargs):
        nonlocal attempts
        attempts += 1
        req = Request("POST", str(url))
        if attempts == 1:
            return Response(429, json={"error": {"message": "rate limit"}}, request=req)
        return Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "[1, 2]"}]}}]},
            request=req,
        )

    monkeypatch.setattr("httpx.AsyncClient.post", mock_post)

    res = await rerank_chunks("test query", chunks, top_n=2)
    assert attempts == 2
    assert [c.text for c in res] == ["Beta chunk", "Gamma chunk"]


@pytest.mark.asyncio
async def test_rerank_chunks_sends_expanded_snippet_and_metadata(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-vertex-key")
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "ai_studio")
    monkeypatch.setattr(settings, "gemini_rerank_model", "gemini-3.5-flash-lite")

    long_prefix = "A" * 650
    chunks = [
        make_chunk("Intro chunk.", section="introduction", page_start=1),
        make_chunk(
            f"{long_prefix} Our Transformer achieves BLEU 28.4 on WMT 2014.",
            section="experiments_results",
            page_start=4,
        ),
        make_chunk("Ref [1] Vaswani et al.", section="references", page_start=5),
    ]

    captured: dict[str, str] = {}

    async def mock_post(self, url, *args, **kwargs):
        captured["prompt"] = kwargs["json"]["contents"][0]["parts"][0]["text"]
        req = Request("POST", str(url))
        return Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "[1, 0]"}]}}]},
            request=req,
        )

    monkeypatch.setattr("httpx.AsyncClient.post", mock_post)

    res = await rerank_chunks("Berapa skor BLEU?", chunks, top_n=2)
    assert res[0].page_start == 4
    assert "BLEU 28.4" in captured["prompt"]
    assert "(Section: EXPERIMENTS_RESULTS, hlm. 4)" in captured["prompt"]


@pytest.mark.asyncio
async def test_fallback_rerank_penalizes_references_unless_explicitly_asked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "environment", "testing")

    chunks = [
        make_chunk(
            "BLEU score Transformer architecture cited in references.",
            score=0.9,
            section="references",
            page_start=5,
        ),
        make_chunk(
            "BLEU score Transformer evaluation results.",
            score=0.7,
            section="experiments_results",
            page_start=4,
        ),
        make_chunk(
            "General introduction.",
            score=0.5,
            section="introduction",
            page_start=1,
        ),
    ]

    res_normal = await rerank_chunks("BLEU score Transformer", chunks, top_n=2)
    assert res_normal[0].section == "experiments_results"

    res_ref = await rerank_chunks(
        "Apa daftar pustaka references BLEU score Transformer?",
        chunks,
        top_n=2,
    )
    assert res_ref[0].section == "references"
