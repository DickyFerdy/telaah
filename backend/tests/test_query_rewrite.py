import io
import json
import uuid

import pytest
from app.core.ai_errors import AIServiceError
from app.core.config import settings
from app.llm.prompts import build_qa_prompt as real_build_qa_prompt
from app.retrieval.hybrid import search_hybrid
from app.retrieval.query_rewrite import rewrite_query
from app.retrieval.vector import RetrievedChunk
from httpx import AsyncClient


def _make_chunk(text: str) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=uuid.uuid4(),
        paper_id=uuid.uuid4(),
        section="experiments_results",
        page_start=1,
        page_end=1,
        text=text,
        bbox={},
        similarity_score=0.8,
    )


@pytest.mark.asyncio
async def test_rewrite_query_testing_mode_returns_original(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "environment", "testing")

    called = False

    async def should_not_call(*args, **kwargs):
        nonlocal called
        called = True
        return {}

    monkeypatch.setattr("app.retrieval.query_rewrite.generate_structured_json", should_not_call)

    res = await rewrite_query(
        "  Apa hasil utama paper ini?  ",
        conversation_history=[{"role": "user", "content": "Halo"}],
    )
    assert not called
    assert res.standalone_query == "Apa hasil utama paper ini?"
    assert res.english_keywords == []
    assert res.keyword_query == "Apa hasil utama paper ini?"


@pytest.mark.asyncio
async def test_rewrite_query_resolves_followup_and_extracts_english_keywords(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "environment", "development")

    captured_prompt: dict[str, str] = {}

    async def fake_generate_json(prompt: str, system_instruction: str, timeout: float = 10.0):
        captured_prompt["prompt"] = prompt
        return {
            "standalone_query": "Berapa skor BLEU arsitektur Transformer pada dataset WMT 2014?",
            "english_keywords": [
                "Transformer",
                "BLEU score",
                "WMT 2014",
                "English-to-German",
            ],
        }

    monkeypatch.setattr("app.retrieval.query_rewrite.generate_structured_json", fake_generate_json)

    history = [
        {"role": "user", "content": "Apa arsitektur yang diusulkan?"},
        {"role": "assistant", "content": "Paper mengusulkan arsitektur Transformer [1]."},
    ]
    res = await rewrite_query("Berapa skor BLEU-nya?", conversation_history=history)

    assert "Transformer" in captured_prompt["prompt"]
    assert res.standalone_query == "Berapa skor BLEU arsitektur Transformer pada dataset WMT 2014?"
    assert res.english_keywords == [
        "Transformer",
        "BLEU score",
        "WMT 2014",
        "English-to-German",
    ]
    assert res.keyword_query == "Transformer BLEU score WMT 2014 English-to-German"


@pytest.mark.asyncio
async def test_rewrite_query_propagates_config_error_and_falls_back_on_bad_json(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "environment", "development")

    async def fail_auth(*args, **kwargs):
        raise AIServiceError("Auth ditolak", code="auth_error", status_code=502)

    monkeypatch.setattr("app.retrieval.query_rewrite.generate_structured_json", fail_auth)
    with pytest.raises(AIServiceError) as exc_info:
        await rewrite_query("Apa kesimpulannya?")
    assert exc_info.value.code == "auth_error"

    async def fail_bad_json(*args, **kwargs):
        raise ValueError("JSON rusak")

    monkeypatch.setattr("app.retrieval.query_rewrite.generate_structured_json", fail_bad_json)
    res_json = await rewrite_query("Apa kesimpulannya?")
    assert res_json.standalone_query == "Apa kesimpulannya?"
    assert res_json.english_keywords == []

    async def fail_rate_limit(*args, **kwargs):
        raise AIServiceError("Rate limit", code="rate_limit", status_code=429)

    monkeypatch.setattr("app.retrieval.query_rewrite.generate_structured_json", fail_rate_limit)
    res_rl = await rewrite_query("Apa kesimpulannya?")
    assert res_rl.standalone_query == "Apa kesimpulannya?"


@pytest.mark.asyncio
async def test_search_hybrid_forwards_keyword_query(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, str] = {}
    sample_chunk = _make_chunk("Transformer achieves 28.4 BLEU.")

    async def fake_vector(query: str, paper_id: uuid.UUID, db: object, top_k: int = 20):
        captured["vector_query"] = query
        return [sample_chunk]

    async def fake_keyword(query: str, paper_id: uuid.UUID, db: object, top_k: int = 20):
        captured["keyword_query"] = query
        return [sample_chunk]

    async def fake_rerank(query: str, chunks, top_n: int = 5):
        return list(chunks[:top_n])

    monkeypatch.setattr("app.retrieval.hybrid.search_vector", fake_vector)
    monkeypatch.setattr("app.retrieval.hybrid.search_keyword", fake_keyword)
    monkeypatch.setattr("app.retrieval.hybrid.rerank_chunks", fake_rerank)

    res = await search_hybrid(
        query="Bagaimana cara kerja attention?",
        paper_id=uuid.uuid4(),
        db=None,  # type: ignore[arg-type]
        top_k=5,
        keyword_query="multi-head self-attention",
    )

    assert len(res) == 1
    assert captured["vector_query"] == "Bagaimana cara kerja attention?"
    assert captured["keyword_query"] == "multi-head self-attention"


@pytest.mark.asyncio
async def test_chat_endpoint_excludes_current_user_message_from_history(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    email = f"hist_dedup_{uuid.uuid4().hex[:8]}@example.com"
    await client.post("/auth/register", json={"email": email, "password": "password123"})
    login_res = await client.post("/auth/login", json={"email": email, "password": "password123"})
    token = login_res.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    upload_res = await client.post(
        "/papers",
        headers=headers,
        files={"file": ("dedup.pdf", io.BytesIO(b"%PDF-1.4 sample"), "application/pdf")},
    )
    paper_id = upload_res.json()["id"]

    recorded_histories: list[list[dict[str, str]]] = []

    def spy_build_qa_prompt(query, chunks, conversation_history=None):
        recorded_histories.append(list(conversation_history or []))
        return real_build_qa_prompt(query, chunks, conversation_history)

    monkeypatch.setattr("app.api.chat.build_qa_prompt", spy_build_qa_prompt)

    # Turn 1
    res1 = await client.post(
        f"/papers/{paper_id}/chat",
        headers=headers,
        json={"message": "Pertanyaan pertama"},
    )
    assert res1.status_code == 200
    done_line1 = next(ln for ln in res1.text.splitlines() if ln.startswith("data: ") and "conversation_id" in ln)
    conv_id = json.loads(done_line1.removeprefix("data: "))["conversation_id"]

    # Turn 2
    res2 = await client.post(
        f"/papers/{paper_id}/chat",
        headers=headers,
        json={"message": "Pertanyaan kedua", "conversation_id": conv_id},
    )
    assert res2.status_code == 200

    assert len(recorded_histories) == 2
    assert recorded_histories[0] == []
    assert len(recorded_histories[1]) == 2
    assert recorded_histories[1][0] == {"role": "user", "content": "Pertanyaan pertama"}
    assert recorded_histories[1][1]["role"] == "assistant"
    assert all(m["content"] != "Pertanyaan kedua" for m in recorded_histories[1])
