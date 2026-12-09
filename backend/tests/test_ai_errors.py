import json
import uuid

import pytest
from app.core.ai_errors import AIServiceError, build_ai_http_error
from app.core.config import settings
from app.core.security import create_access_token, hash_password
from app.db.models import Chunk, Paper, User
from app.ingest.embedder import embed
from app.llm.client import (
    generate_structured_json,
    generate_text_answer,
    stream_generate_answer,
)
from app.retrieval.reranker import rerank_chunks
from app.retrieval.vector import RetrievedChunk
from httpx import AsyncClient

from tests.conftest import test_async_session_maker


def _make_chunk(text: str) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=uuid.uuid4(),
        paper_id=uuid.uuid4(),
        section="methodology",
        page_start=1,
        page_end=1,
        text=text,
        bbox={},
        similarity_score=0.5,
    )


@pytest.mark.asyncio
async def test_missing_api_key_raises_outside_testing_mode(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_api_key", "")

    with pytest.raises(AIServiceError) as emb_exc:
        await embed(["Test embedding"], task="RETRIEVAL_QUERY")
    assert emb_exc.value.code == "missing_api_key"
    assert emb_exc.value.status_code == 503

    with pytest.raises(AIServiceError) as stream_exc:
        async for _ in stream_generate_answer("Pertanyaan", "Sistem"):
            pass
    assert stream_exc.value.code == "missing_api_key"

    with pytest.raises(AIServiceError) as json_exc:
        await generate_structured_json("Ringkas", "Sistem")
    assert json_exc.value.code == "missing_api_key"

    with pytest.raises(AIServiceError) as text_exc:
        await generate_text_answer("Jelaskan", "Sistem")
    assert text_exc.value.code == "missing_api_key"

    with pytest.raises(AIServiceError) as rerank_exc:
        await rerank_chunks(
            "query",
            [_make_chunk("A"), _make_chunk("B"), _make_chunk("C")],
            top_n=2,
        )
    assert rerank_exc.value.code == "missing_api_key"


def test_build_ai_http_error_mapping() -> None:
    err_401 = build_ai_http_error(401, "ai_studio", "gemini-3.5-flash-lite")
    assert err_401.code == "auth_error"
    assert err_401.status_code == 502
    assert err_401.upstream_status == 401

    err_403 = build_ai_http_error(403, "vertex_ai", "gemini-2.5-flash")
    assert err_403.code == "auth_error"
    assert err_403.upstream_status == 403

    err_404 = build_ai_http_error(404, "ai_studio", "gemini-2.5-flash")
    assert err_404.code == "model_not_found"
    assert err_404.status_code == 502
    assert "gemini-2.5-flash" in err_404.user_message

    err_429 = build_ai_http_error(429, "ai_studio", "gemini-3.5-flash-lite")
    assert err_429.code == "rate_limit"
    assert err_429.status_code == 429

    err_503 = build_ai_http_error(503, "ai_studio", "gemini-3.5-flash-lite")
    assert err_503.code == "upstream_error"
    assert err_503.status_code == 502


@pytest.fixture
async def ready_paper_setup():
    async with test_async_session_maker() as db:
        user = User(
            id=uuid.uuid4(),
            email=f"ai_err_{uuid.uuid4().hex[:8]}@example.com",
            password_hash=hash_password("password123"),
        )
        db.add(user)
        await db.commit()

        paper = Paper(
            id=uuid.uuid4(),
            user_id=user.id,
            title="AI Error Handling Paper",
            source_type="upload",
            source_ref="err.pdf",
            file_path="storage/err.pdf",
            status="ready",
            page_count=1,
        )
        db.add(paper)
        await db.commit()

        chunk = Chunk(
            id=uuid.uuid4(),
            paper_id=paper.id,
            section="abstract",
            page_start=1,
            page_end=1,
            text="Transformer model menggunakan self-attention.",
            bbox={"boxes": [], "bounds": [0, 0, 100, 100]},
            token_count=8,
        )
        db.add(chunk)
        await db.commit()

        token = create_access_token({"sub": str(user.id), "email": user.email})
        return {"paper_id": str(paper.id), "token": token}


@pytest.mark.asyncio
async def test_chat_retrieval_ai_error_returns_http_json(
    client: AsyncClient,
    ready_paper_setup: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fail_search(*args, **kwargs):
        raise AIServiceError(
            user_message="Autentikasi Gemini API ditolak (HTTP 403).",
            code="auth_error",
            status_code=502,
            upstream_status=403,
        )

    monkeypatch.setattr("app.api.chat.search_hybrid", fail_search)

    res = await client.post(
        f"/papers/{ready_paper_setup['paper_id']}/chat",
        json={"message": "Apa metode paper ini?"},
        headers={"Authorization": f"Bearer {ready_paper_setup['token']}"},
    )
    assert res.status_code == 502
    assert res.json()["detail"] == "Autentikasi Gemini API ditolak (HTTP 403)."


@pytest.mark.asyncio
async def test_chat_streaming_ai_error_emits_sse_error_event(
    client: AsyncClient,
    ready_paper_setup: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def ok_search(*args, **kwargs):
        return [_make_chunk("Transformer model menggunakan self-attention.")]

    async def fail_stream(*args, **kwargs):
        raise AIServiceError(
            user_message="Batas permintaan atau kuota Gemini API sedang tercapai (HTTP 429).",
            code="rate_limit",
            status_code=429,
            upstream_status=429,
        )
        yield ""

    monkeypatch.setattr("app.api.chat.search_hybrid", ok_search)
    monkeypatch.setattr("app.api.chat.stream_generate_answer", fail_stream)

    res = await client.post(
        f"/papers/{ready_paper_setup['paper_id']}/chat",
        json={"message": "Apa metode paper ini?"},
        headers={"Authorization": f"Bearer {ready_paper_setup['token']}"},
    )
    assert res.status_code == 200
    assert "event: error" in res.text
    for block in res.text.split("\n\n"):
        if "event: error" in block:
            data_line = next(ln for ln in block.splitlines() if ln.startswith("data: "))
            payload = json.loads(data_line.removeprefix("data: "))
            assert payload["code"] == "rate_limit"
            assert "429" in payload["error"]


@pytest.mark.asyncio
async def test_summary_and_explain_ai_error_return_clean_http_detail(
    client: AsyncClient,
    ready_paper_setup: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fail_json(*args, **kwargs):
        raise AIServiceError(
            user_message="GEMINI_API_KEY belum dikonfigurasi di .env.",
            code="missing_api_key",
            status_code=503,
        )

    async def fail_text(*args, **kwargs):
        raise AIServiceError(
            user_message="Model Gemini 'x' tidak ditemukan (HTTP 404).",
            code="model_not_found",
            status_code=502,
            upstream_status=404,
        )

    monkeypatch.setattr("app.api.summary.generate_structured_json", fail_json)
    monkeypatch.setattr("app.api.explain.generate_text_answer", fail_text)

    headers = {"Authorization": f"Bearer {ready_paper_setup['token']}"}
    paper_id = ready_paper_setup["paper_id"]

    res_sum = await client.post(f"/papers/{paper_id}/summary", headers=headers)
    assert res_sum.status_code == 503
    assert "GEMINI_API_KEY" in res_sum.json()["detail"]

    res_exp = await client.post(
        f"/papers/{paper_id}/explain-term",
        json={"term": "self-attention"},
        headers=headers,
    )
    assert res_exp.status_code == 502
    assert "404" in res_exp.json()["detail"]
