import asyncio
import hashlib
import logging
import math
from typing import Any, Literal

import httpx

from app.core.ai_errors import (
    AIServiceError,
    build_ai_http_error,
    build_ai_network_error,
    missing_api_key_error,
)
from app.core.config import settings

logger = logging.getLogger(__name__)

EMBEDDING_DIM = 768
RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}

# Task type valid Gemini/Vertex AI: "RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY", "SEMANTIC_SIMILARITY", dll.
TaskType = Literal["RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY", "SEMANTIC_SIMILARITY"]


def _generate_synthetic_embedding(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """
    Fallback deterministik khusus untuk mode pengujian offline (ENVIRONMENT=testing).
    Menghasilkan vektor ternormalisasi berdimensi `dim`.
    """
    seed = int(hashlib.sha256(text.encode("utf-8")).hexdigest()[:8], 16)
    vector = []
    norm = 0.0
    for i in range(dim):
        val = math.sin(seed + i)
        vector.append(val)
        norm += val * val
    norm = math.sqrt(norm)
    return [round(v / norm, 6) for v in vector]


def _build_embed_request(
    batch: list[str],
    task: TaskType,
    dim: int,
) -> tuple[str, dict[str, Any]]:
    """Membangun URL dan payload JSON sesuai provider (`vertex_ai` atau `ai_studio`)."""
    model_name = settings.gemini_embedding_model.strip().removeprefix("models/")

    if settings.gemini_provider == "ai_studio":
        url = settings.build_gemini_model_url(model_name, "batchEmbedContents")
        payload: dict[str, Any] = {
            "requests": [
                {
                    "model": f"models/{model_name}",
                    "content": {"parts": [{"text": t}]},
                    "taskType": task,
                    "outputDimensionality": dim,
                }
                for t in batch
            ]
        }
        return url, payload

    url = settings.build_gemini_model_url(model_name, "predict")
    payload = {
        "instances": [
            {
                "content": t,
                "task_type": task,
            }
            for t in batch
        ],
        "parameters": {
            "outputDimensionality": dim,
            "autoTruncate": True,
        },
    }
    return url, payload


def _parse_embed_response(
    data: dict[str, Any],
    expected_count: int,
    dim: int,
) -> list[list[float]]:
    """Mengekstrak daftar vektor embedding dari respons Vertex AI atau AI Studio."""
    vectors: list[list[float]] = []

    if settings.gemini_provider == "ai_studio":
        raw_embeddings = data.get("embeddings", [])
        for item in raw_embeddings:
            values = item.get("values", [])
            if len(values) != dim:
                raise ValueError(
                    f"Dimensi embedding tidak sesuai: diharapkan {dim}, diterima {len(values)}"
                )
            vectors.append(values)
    else:
        predictions = data.get("predictions", [])
        for item in predictions:
            emb_obj = item.get("embeddings", {})
            values = emb_obj.get("values", []) if isinstance(emb_obj, dict) else []
            if len(values) != dim:
                raise ValueError(
                    f"Dimensi embedding tidak sesuai: diharapkan {dim}, diterima {len(values)}"
                )
            vectors.append(values)

    if len(vectors) != expected_count:
        raise ValueError(
            f"Jumlah vektor embedding tidak sesuai: diharapkan {expected_count}, diterima {len(vectors)}"
        )
    return vectors


async def embed(
    texts: list[str],
    task: TaskType = "RETRIEVAL_DOCUMENT",
    batch_size: int = 20,
    max_retries: int = 4,
) -> list[list[float]]:
    """
    Antarmuka tunggal untuk menghasilkan vektor embedding.

    Fitur:
    - Mendukung Vertex AI (`:predict`) maupun Google AI Studio (`:batchEmbedContents`).
    - Autentikasi via header `x-goog-api-key` (aman dari kebocoran kunci di log URL).
    - Batching otomatis dan exponential backoff untuk HTTP 429 / 5xx / transport error.
    - Fallback sintetis hanya aktif saat `ENVIRONMENT=testing`.
    """
    if not texts:
        return []

    dim = settings.gemini_embedding_dim
    if settings.environment == "testing":
        logger.debug("Mode testing aktif. Menggunakan synthetic embeddings.")
        return [_generate_synthetic_embedding(t, dim) for t in texts]

    api_key = settings.gemini_api_key.strip()
    if not api_key:
        raise missing_api_key_error()

    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    results: list[list[float]] = []

    async with httpx.AsyncClient(timeout=30.0) as client:
        for i in range(0, len(texts), batch_size):
            batch = texts[i : i + batch_size]
            url, payload = _build_embed_request(batch, task=task, dim=dim)
            delay = 2.0

            for attempt in range(max_retries):
                try:
                    resp = await client.post(url, json=payload, headers=headers)

                    if resp.status_code in RETRYABLE_STATUS_CODES:
                        if attempt == max_retries - 1:
                            raise build_ai_http_error(
                                resp.status_code,
                                settings.gemini_provider,
                                settings.gemini_embedding_model,
                            )
                        logger.warning(
                            "Embedding API mengembalikan HTTP %s. Menunggu %.1f detik (percobaan %d/%d)...",
                            resp.status_code,
                            delay,
                            attempt + 1,
                            max_retries,
                        )
                        await asyncio.sleep(delay)
                        delay *= 2
                        continue

                    if resp.status_code >= 400:
                        raise build_ai_http_error(
                            resp.status_code,
                            settings.gemini_provider,
                            settings.gemini_embedding_model,
                        )

                    data = resp.json()
                    batch_vectors = _parse_embed_response(
                        data,
                        expected_count=len(batch),
                        dim=dim,
                    )
                    results.extend(batch_vectors)
                    break

                except AIServiceError:
                    raise
                except httpx.TransportError as exc:
                    if attempt == max_retries - 1:
                        raise build_ai_network_error(exc) from exc
                    logger.warning(
                        "Gangguan koneksi Embedding API (%s). Menunggu %.1f detik (percobaan %d/%d)...",
                        type(exc).__name__,
                        delay,
                        attempt + 1,
                        max_retries,
                    )
                    await asyncio.sleep(delay)
                    delay *= 2

            # Jeda kecil antar batch untuk mencegah spike kuota rate-limit
            if i + batch_size < len(texts):
                await asyncio.sleep(0.5)

    return results
