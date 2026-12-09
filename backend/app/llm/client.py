import asyncio
import json
import logging
import re
from collections.abc import AsyncGenerator
from typing import Any

import httpx

from app.core.ai_errors import (
    AIServiceError,
    build_ai_http_error,
    build_ai_network_error,
    missing_api_key_error,
)
from app.core.config import settings

logger = logging.getLogger(__name__)

RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


def _build_headers(api_key: str) -> dict[str, str]:
    """Menyusun header autentikasi Vertex AI / AI Studio."""
    return {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }


def _build_generate_payload(
    prompt: str,
    system_instruction: str,
    generation_config: dict[str, Any],
) -> dict[str, Any]:
    """Menyusun payload generateContent yang kompatibel dengan Vertex AI & AI Studio."""
    return {
        "contents": [
            {
                "role": "user",
                "parts": [{"text": prompt}],
            }
        ],
        "systemInstruction": {
            "parts": [{"text": system_instruction}],
        },
        "generationConfig": generation_config,
    }


async def _post_json_with_retry(
    url: str,
    payload: dict[str, Any],
    headers: dict[str, str],
    timeout: float,
    max_retries: int = 3,
    initial_delay: float = 1.0,
) -> dict[str, Any]:
    """Mengirim POST JSON dengan exponential backoff untuk HTTP 429/5xx dan transport error."""
    delay = initial_delay

    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(max_retries):
            try:
                response = await client.post(url, json=payload, headers=headers)

                if response.status_code in RETRYABLE_STATUS_CODES:
                    if attempt == max_retries - 1:
                        raise build_ai_http_error(
                            response.status_code,
                            settings.gemini_provider,
                            settings.gemini_chat_model,
                        )
                    logger.warning(
                        "LLM API mengembalikan HTTP %s. Menunggu %.1f detik (percobaan %d/%d)...",
                        response.status_code,
                        delay,
                        attempt + 1,
                        max_retries,
                    )
                    await asyncio.sleep(delay)
                    delay *= 2
                    continue

                if response.status_code >= 400:
                    raise build_ai_http_error(
                        response.status_code,
                        settings.gemini_provider,
                        settings.gemini_chat_model,
                    )

                return response.json()

            except AIServiceError:
                raise
            except httpx.TransportError as exc:
                if attempt == max_retries - 1:
                    raise build_ai_network_error(exc) from exc
                logger.warning(
                    "Gangguan koneksi LLM API (%s). Menunggu %.1f detik (percobaan %d/%d)...",
                    type(exc).__name__,
                    delay,
                    attempt + 1,
                    max_retries,
                )
                await asyncio.sleep(delay)
                delay *= 2

    raise AIServiceError(
        user_message="Gagal memanggil layanan Gemini API setelah beberapa kali percobaan.",
        code="upstream_error",
        status_code=502,
    )


async def stream_generate_answer(
    prompt: str,
    system_instruction: str,
    timeout: float = 30.0,
    max_retries: int = 3,
    initial_delay: float = 1.0,
    usage_out: dict[str, int] | None = None,
) -> AsyncGenerator[str, None]:
    """
    Menghasilkan streaming token jawaban dari Vertex AI / Gemini API menggunakan SSE.
    Fallback sintetis hanya aktif saat `ENVIRONMENT=testing`.
    """
    if settings.environment == "testing":
        logger.debug("Mode testing aktif. Menggunakan streaming jawaban sintetis.")
        sample_response = (
            "Berdasarkan paper yang diunggah, metode yang digunakan menggabungkan "
            "ekstraksi teks presisi [1] dengan pencarian semantik hybrid [2]. "
            "Hasil pengujian menunjukkan akurasi yang konsisten pada data evaluasi [1]."
        )
        for word in sample_response.split(" "):
            await asyncio.sleep(0.04)
            yield word + " "
        return

    api_key = settings.gemini_api_key.strip()
    if not api_key:
        raise missing_api_key_error()

    payload = _build_generate_payload(
        prompt=prompt,
        system_instruction=system_instruction,
        generation_config={
            "temperature": 0.2,
            "maxOutputTokens": 1024,
        },
    )
    headers = _build_headers(api_key)
    url = f"{settings.build_gemini_model_url(settings.gemini_chat_model, 'streamGenerateContent')}?alt=sse"
    delay = initial_delay
    yielded_any = False

    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(max_retries):
            try:
                async with client.stream(
                    "POST",
                    url,
                    json=payload,
                    headers=headers,
                ) as response:
                    if (
                        response.status_code in RETRYABLE_STATUS_CODES
                        and not yielded_any
                        and attempt < max_retries - 1
                    ):
                        logger.warning(
                            "Streaming LLM mengembalikan HTTP %s. Menunggu %.1f detik (percobaan %d/%d)...",
                            response.status_code,
                            delay,
                            attempt + 1,
                            max_retries,
                        )
                        await asyncio.sleep(delay)
                        delay *= 2
                        continue

                    if response.status_code >= 400:
                        raise build_ai_http_error(
                            response.status_code,
                            settings.gemini_provider,
                            settings.gemini_chat_model,
                        )

                    async for line in response.aiter_lines():
                        line = line.strip()
                        if not line or not line.startswith("data: "):
                            continue

                        data_str = line[len("data: ") :].strip()
                        if data_str == "[DONE]":
                            break

                        try:
                            data = json.loads(data_str)
                            if usage_out is not None and isinstance(
                                data.get("usageMetadata"), dict
                            ):
                                usage = data["usageMetadata"]
                                if isinstance(usage.get("promptTokenCount"), int):
                                    usage_out["input_tokens"] = usage["promptTokenCount"]
                                if isinstance(usage.get("candidatesTokenCount"), int):
                                    usage_out["output_tokens"] = usage[
                                        "candidatesTokenCount"
                                    ]
                            candidates = data.get("candidates", [])
                            if candidates and "content" in candidates[0]:
                                parts = candidates[0]["content"].get("parts", [])
                                for part in parts:
                                    text_piece = part.get("text", "")
                                    if text_piece:
                                        yielded_any = True
                                        yield text_piece
                        except json.JSONDecodeError:
                            continue
                    return

            except AIServiceError:
                raise
            except httpx.TransportError as exc:
                if yielded_any or attempt == max_retries - 1:
                    raise build_ai_network_error(exc) from exc
                logger.warning(
                    "Gangguan koneksi streaming LLM (%s). Menunggu %.1f detik (percobaan %d/%d)...",
                    type(exc).__name__,
                    delay,
                    attempt + 1,
                    max_retries,
                )
                await asyncio.sleep(delay)
                delay *= 2


async def generate_structured_json(
    prompt: str,
    system_instruction: str,
    timeout: float = 30.0,
) -> dict[str, Any]:
    """
    Menghasilkan respons terstruktur JSON dari Vertex AI / Gemini API menggunakan responseMimeType='application/json'.
    Fallback sintetis hanya aktif saat `ENVIRONMENT=testing`.
    """
    if settings.environment == "testing":
        logger.debug("Mode testing aktif. Menggunakan JSON ringkasan terstruktur sintetis.")
        return {
            "tldr": (
                "Paper ini mengusulkan arsitektur jaringan berbasis mekanisme attention murni "
                "tanpa menggunakan rekursi atau konvolusi."
            ),
            "research_question": (
                "Bagaimana cara membangun model sequence transduction yang efisien dan "
                "berkinerja tinggi tanpa ketergantungan pada model berulang (RNN)?"
            ),
            "method": (
                "Menggunakan arsitektur Transformer yang sepenuhnya mengandalkan Scaled Dot-Product "
                "Attention dan Multi-Head Attention dengan tumpukan encoder dan decoder."
            ),
            "dataset": (
                "Dataset WMT 2014 English-to-German (4.5 juta pasang kalimat) dan WMT 2014 "
                "English-to-French (36 juta pasang kalimat)."
            ),
            "metrics": "BLEU score dan estimasi waktu komputasi pelatihan (FLOPs).",
            "results": (
                "Transformer mencapai skor BLEU 28.4 pada penerjemahan English-to-German, melampaui "
                "model terbaik sebelumnya dengan waktu pelatihan yang jauh lebih cepat."
            ),
            "limitations": (
                "Model membutuhkan memori komputasi signifikan untuk sequence yang sangat panjang "
                "akibat kompleksitas kuadratik attention O(n^2)."
            ),
        }

    api_key = settings.gemini_api_key.strip()
    if not api_key:
        raise missing_api_key_error()

    payload = _build_generate_payload(
        prompt=prompt,
        system_instruction=system_instruction,
        generation_config={
            "temperature": 0.1,
            "responseMimeType": "application/json",
            "maxOutputTokens": 2048,
        },
    )
    url = settings.build_gemini_model_url(settings.gemini_chat_model, "generateContent")
    data = await _post_json_with_retry(
        url=url,
        payload=payload,
        headers=_build_headers(api_key),
        timeout=timeout,
    )

    candidates = data.get("candidates", [])
    if not candidates or "content" not in candidates[0]:
        raise ValueError("Respons Gemini tidak memuat kandidat teks.")

    parts = candidates[0]["content"].get("parts", [])
    raw_text = "".join(p.get("text", "") for p in parts).strip()

    # Bersihkan format pembungkus markdown ```json ... ``` jika model menyertakannya
    cleaned_text = re.sub(
        r"^```(?:json)?\s*", "", raw_text, flags=re.IGNORECASE
    )
    cleaned_text = re.sub(r"\s*```$", "", cleaned_text).strip()

    try:
        parsed_json = json.loads(cleaned_text)
        if not isinstance(parsed_json, dict):
            raise TypeError("Format JSON hasil generasi bukan merupakan objek (dict).")
        return parsed_json
    except json.JSONDecodeError as err:
        logger.error("Gagal mendecode JSON dari Gemini: %s", raw_text)
        raise ValueError(f"Output model bukan JSON yang valid: {err}") from err


async def generate_text_answer(
    prompt: str,
    system_instruction: str,
    timeout: float = 30.0,
) -> str:
    """
    Menghasilkan respons teks non-streaming tunggal dari Vertex AI / Gemini API.
    Fallback sintetis hanya aktif saat `ENVIRONMENT=testing`.
    """
    if settings.environment == "testing":
        logger.debug("Mode testing aktif. Menggunakan teks penjelasan sintetis.")
        return (
            "Istilah ini mengacu pada konsep fundamental dalam komputasi dan arsitektur model, "
            "yang berfungsi mengoptimalkan representasi fitur secara efisien dan terukur."
        )

    api_key = settings.gemini_api_key.strip()
    if not api_key:
        raise missing_api_key_error()

    payload = _build_generate_payload(
        prompt=prompt,
        system_instruction=system_instruction,
        generation_config={
            "temperature": 0.2,
            "maxOutputTokens": 512,
        },
    )
    url = settings.build_gemini_model_url(settings.gemini_chat_model, "generateContent")
    data = await _post_json_with_retry(
        url=url,
        payload=payload,
        headers=_build_headers(api_key),
        timeout=timeout,
    )

    candidates = data.get("candidates", [])
    if not candidates or "content" not in candidates[0]:
        raise ValueError("Respons Gemini tidak memuat kandidat teks.")

    parts = candidates[0]["content"].get("parts", [])
    return "".join(p.get("text", "") for p in parts).strip()
