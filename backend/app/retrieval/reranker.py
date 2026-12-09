import asyncio
import json
import logging
from collections.abc import Sequence

import httpx

from app.core.ai_errors import (
    AIServiceError,
    build_ai_http_error,
    missing_api_key_error,
)
from app.core.config import settings
from app.retrieval.vector import RetrievedChunk

logger = logging.getLogger(__name__)

RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}
CONFIG_ERROR_STATUS_CODES = {401, 403, 404}

RERANK_SNIPPET_CHARS = 1200
REFERENCE_SECTION_PENALTY = 0.25
REFERENCE_QUERY_KEYWORDS = (
    "referensi",
    "reference",
    "references",
    "daftar pustaka",
    "bibliography",
    "cited",
    "citation",
    "karya yang dikutip",
    "paper yang dikutip",
)


def is_reference_query(query: str) -> bool:
    """Mendeteksi apakah pertanyaan pengguna secara eksplisit menanyakan daftar pustaka/referensi."""
    lowered = query.lower()
    return any(kw in lowered for kw in REFERENCE_QUERY_KEYWORDS)


def _fallback_rerank(
    query: str, chunks: Sequence[RetrievedChunk], top_n: int
) -> list[RetrievedChunk]:
    """
    Fallback deterministik berbasis tumpang-tindih leksikal (lexical overlap),
    penalti section `references`, dan skor kemiripan awal saat mode testing atau error sementara.
    """
    query_terms = set(query.lower().split())
    penalize_refs = not is_reference_query(query)

    def score_chunk(c: RetrievedChunk) -> float:
        chunk_words = set(c.text.lower().replace(".", " ").replace(",", " ").split())
        overlap = len(query_terms.intersection(chunk_words))
        # Bobot overlap kata dinaikkan agar kata kunci spesifik lebih dominan dari skor awal
        base_score = overlap * 10.0 + (c.similarity_score or 0.0)
        if penalize_refs and (c.section or "").lower() == "references":
            base_score *= REFERENCE_SECTION_PENALTY
        return base_score

    sorted_chunks = sorted(chunks, key=score_chunk, reverse=True)
    return list(sorted_chunks[:top_n])


async def rerank_chunks(
    query: str,
    chunks: Sequence[RetrievedChunk],
    top_n: int = 8,
    timeout: float = 10.0,
    max_retries: int = 3,
    initial_delay: float = 0.5,
) -> list[RetrievedChunk]:
    """
    Melakukan pemeringkatan ulang (reranking) pada daftar kandidat chunk
    menggunakan model cepat AI Studio / Vertex AI untuk menilai interaksi mendalam antara query dan dokumen.

    Fitur (rerank-v2):
    - Mengirim cuplikan hingga 1200 karakter beserta label section dan halaman.
    - Menurunkan prioritas section `references` kecuali ditanyakan eksplisit.
    - Jika kandidat <= top_n, langsung kembalikan tanpa membebani LLM.
    - Fallback leksikal hanya langsung aktif pada `ENVIRONMENT=testing`.
    - Error autentikasi/model (401/403/404) atau key kosong di luar mode testing diangkat sebagai AIServiceError.
    - Error transien (429/5xx) melakukan retry exponential backoff; jika gagal sementara, fallback ke skor leksikal.
    """
    if not chunks:
        return []

    if len(chunks) <= top_n:
        return list(chunks)

    if settings.environment == "testing":
        logger.debug("Mode testing aktif. Menggunakan fallback reranking leksikal.")
        return _fallback_rerank(query, chunks, top_n)

    api_key = settings.gemini_api_key.strip()
    if not api_key:
        raise missing_api_key_error()

    # Siapkan prompt evaluasi relevansi dengan konteks hingga 1200 karakter + metadata section & halaman
    candidates_text = ""
    for idx, c in enumerate(chunks):
        section_label = (c.section or "other").upper()
        page_label = f"hlm. {c.page_start}" if c.page_start else "hlm. -"
        snippet = c.text[:RERANK_SNIPPET_CHARS].replace("\n", " ")
        candidates_text += f"[{idx}] (Section: {section_label}, {page_label})\n{snippet}\n\n"

    system_instruction = (
        "Anda adalah sistem reranking paper ilmiah berkecepatan tinggi. "
        "Tugas Anda: menilai daftar kandidat dokumen berdasarkan relevansi langsung terhadap pertanyaan pengguna "
        "(termasuk angka metrik, baris tabel, detail metode, dan hasil eksperimen). "
        "Turunkan prioritas kandidat dari bagian REFERENCES kecuali pengguna secara eksplisit menanyakan daftar pustaka atau sitasi paper. "
        "Kembalikan HANYA array JSON berisi indeks integer dokumen terbaik yang diurutkan dari yang paling relevan, "
        f"maksimal {top_n} item. Contoh format: [2, 0, 4]"
    )

    prompt = f"Pertanyaan: \"{query}\"\n\nKandidat Dokumen:\n{candidates_text}\n\nArray JSON indeks terurut:"

    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [{"text": prompt}],
            }
        ],
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "generationConfig": {
            "temperature": 0.0,
            "responseMimeType": "application/json",
        },
    }
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    url = settings.build_gemini_model_url(settings.gemini_rerank_model, "generateContent")
    delay = initial_delay

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            for attempt in range(max_retries):
                resp = await client.post(url, json=payload, headers=headers)

                if resp.status_code in CONFIG_ERROR_STATUS_CODES:
                    raise build_ai_http_error(
                        resp.status_code,
                        settings.gemini_provider,
                        settings.gemini_rerank_model,
                    )

                if resp.status_code in RETRYABLE_STATUS_CODES:
                    if attempt == max_retries - 1:
                        resp.raise_for_status()
                    logger.warning(
                        "[Reranker] HTTP %s. Menunggu %.1f detik (percobaan %d/%d)...",
                        resp.status_code,
                        delay,
                        attempt + 1,
                        max_retries,
                    )
                    await asyncio.sleep(delay)
                    delay *= 2
                    continue

                resp.raise_for_status()
                data = resp.json()

                # Parse array JSON dari hasil generasi
                candidates = data.get("candidates", [])
                if candidates and "content" in candidates[0]:
                    raw_text = candidates[0]["content"]["parts"][0]["text"].strip()
                    ranked_indices = json.loads(raw_text)

                    if isinstance(ranked_indices, list):
                        reranked: list[RetrievedChunk] = []
                        seen_indices = set()

                        for idx in ranked_indices:
                            if (
                                isinstance(idx, int)
                                and 0 <= idx < len(chunks)
                                and idx not in seen_indices
                            ):
                                reranked.append(chunks[idx])
                                seen_indices.add(idx)

                        # Jika ada slot yang tersisa dari top_n, lengkapi dengan urutan semula
                        for idx, c in enumerate(chunks):
                            if len(reranked) >= top_n:
                                break
                            if idx not in seen_indices:
                                reranked.append(c)
                                seen_indices.add(idx)

                        return reranked[:top_n]
                break

    except AIServiceError:
        raise
    except (httpx.HTTPError, json.JSONDecodeError, KeyError, IndexError, ValueError) as exc:
        logger.warning(
            "[Reranker] Gagal memanggil LLM reranker: %s. Menggunakan fallback reranking.",
            exc,
        )

    return _fallback_rerank(query, chunks, top_n)
