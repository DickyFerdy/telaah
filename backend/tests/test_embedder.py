import pytest
from app.core.ai_errors import AIServiceError
from app.core.config import VERTEX_AI_BASE_URL, settings
from app.ingest.embedder import EMBEDDING_DIM, embed
from httpx import Request, Response


@pytest.mark.asyncio
async def test_embed_synthetic_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    # Uji saat ENVIRONMENT=testing -> menggunakan synthetic embedding
    monkeypatch.setattr(settings, "environment", "testing")
    monkeypatch.setattr(settings, "gemini_api_key", "")

    texts = [
        "Attention is all you need for sequence transduction.",
        "Retrieval Augmented Generation combines pre-trained parametric memory.",
    ]
    vectors = await embed(texts, task="RETRIEVAL_DOCUMENT")

    assert len(vectors) == 2
    assert len(vectors[0]) == EMBEDDING_DIM
    assert len(vectors[1]) == EMBEDDING_DIM
    # Vektor harus ternormalisasi (~1.0 magnitude)
    norm = sum(v * v for v in vectors[0])
    assert pytest.approx(norm, rel=1e-2) == 1.0


@pytest.mark.asyncio
async def test_embed_empty_input() -> None:
    vectors = await embed([])
    assert vectors == []


@pytest.mark.asyncio
async def test_embed_vertex_ai_predict_mock(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-vertex-key")
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "vertex_ai")
    monkeypatch.setattr(settings, "gemini_embedding_model", "gemini-embedding-001")
    monkeypatch.setattr(settings, "gemini_embedding_dim", EMBEDDING_DIM)

    mock_values = [0.05] * EMBEDDING_DIM
    mock_payload = {
        "predictions": [
            {"embeddings": {"values": mock_values}},
            {"embeddings": {"values": mock_values}},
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

    texts = ["First query sentence", "Second query sentence"]
    vectors = await embed(texts, task="RETRIEVAL_QUERY", batch_size=2)

    assert len(vectors) == 2
    assert len(vectors[0]) == EMBEDDING_DIM
    assert vectors[0][0] == 0.05

    assert captured["url"] == f"{VERTEX_AI_BASE_URL}/gemini-embedding-001:predict"
    assert "key=" not in str(captured["url"])
    assert captured["headers"] == {
        "Content-Type": "application/json",
        "x-goog-api-key": "AQ.test-vertex-key",
    }
    assert captured["json"] == {
        "instances": [
            {"content": "First query sentence", "task_type": "RETRIEVAL_QUERY"},
            {"content": "Second query sentence", "task_type": "RETRIEVAL_QUERY"},
        ],
        "parameters": {"outputDimensionality": EMBEDDING_DIM, "autoTruncate": True},
    }


@pytest.mark.asyncio
async def test_embed_ai_studio_batch_mock(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "AIza-test-studio-key")
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "ai_studio")
    monkeypatch.setattr(settings, "gemini_embedding_model", "gemini-embedding-001")
    monkeypatch.setattr(settings, "gemini_embedding_dim", EMBEDDING_DIM)

    mock_values = [0.02] * EMBEDDING_DIM
    mock_payload = {"embeddings": [{"values": mock_values}]}
    captured: dict[str, object] = {}

    async def mock_post(self, url, *args, **kwargs):
        captured["url"] = str(url)
        captured["headers"] = kwargs.get("headers", {})
        req = Request("POST", str(url))
        return Response(200, json=mock_payload, request=req)

    monkeypatch.setattr("httpx.AsyncClient.post", mock_post)

    vectors = await embed(["Studio query"], task="RETRIEVAL_QUERY", batch_size=2)
    assert len(vectors) == 1
    assert vectors[0][0] == 0.02
    assert str(captured["url"]).endswith("/gemini-embedding-001:batchEmbedContents")
    assert captured["headers"] == {
        "Content-Type": "application/json",
        "x-goog-api-key": "AIza-test-studio-key",
    }


@pytest.mark.asyncio
async def test_embed_retry_on_429_then_success(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gemini_api_key", "AQ.test-vertex-key")
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "vertex_ai")

    async def no_sleep(_seconds: float) -> None:
        return None

    monkeypatch.setattr("app.ingest.embedder.asyncio.sleep", no_sleep)

    attempts = 0
    mock_values = [0.03] * EMBEDDING_DIM

    async def mock_post(self, url, *args, **kwargs):
        nonlocal attempts
        attempts += 1
        req = Request("POST", str(url))
        if attempts == 1:
            return Response(429, json={"error": {"message": "rate limited"}}, request=req)
        return Response(
            200,
            json={"predictions": [{"embeddings": {"values": mock_values}}]},
            request=req,
        )

    monkeypatch.setattr("httpx.AsyncClient.post", mock_post)

    vectors = await embed(["Retry sentence"], task="RETRIEVAL_DOCUMENT")
    assert attempts == 2
    assert len(vectors) == 1
    assert vectors[0][0] == 0.03


@pytest.mark.asyncio
async def test_embed_non_retryable_403_fails_fast(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    secret_key = "AQ.secret-should-not-leak"
    monkeypatch.setattr(settings, "gemini_api_key", secret_key)
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "gemini_provider", "vertex_ai")

    attempts = 0

    async def mock_post(self, url, *args, **kwargs):
        nonlocal attempts
        attempts += 1
        req = Request("POST", str(url))
        return Response(
            403,
            json={"error": {"code": 403, "message": "Billing disabled"}},
            request=req,
        )

    monkeypatch.setattr("httpx.AsyncClient.post", mock_post)

    with pytest.raises(AIServiceError) as exc_info:
        await embed(["Test sentence"], task="RETRIEVAL_QUERY")

    assert attempts == 1
    assert exc_info.value.code == "auth_error"
    assert exc_info.value.upstream_status == 403
    assert "403" in exc_info.value.user_message
    assert secret_key not in str(exc_info.value)
