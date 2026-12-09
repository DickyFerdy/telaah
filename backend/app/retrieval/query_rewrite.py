import logging
from dataclasses import dataclass, field

from app.core.ai_errors import AIServiceError
from app.core.config import settings
from app.llm.client import generate_structured_json
from app.llm.prompts import (
    QUERY_REWRITE_SYSTEM_PROMPT_V1,
    build_query_rewrite_prompt,
)

logger = logging.getLogger(__name__)

CONFIG_ERROR_CODES = {"missing_api_key", "auth_error", "model_not_found"}


@dataclass
class RewrittenQuery:
    """Hasil reformulasi kueri kontekstual beserta kata kunci teknis Bahasa Inggris."""

    standalone_query: str
    english_keywords: list[str] = field(default_factory=list)

    @property
    def keyword_query(self) -> str:
        """Menggabungkan keyword Inggris untuk keyword search, atau fallback ke standalone_query."""
        cleaned = [kw.strip() for kw in self.english_keywords if kw.strip()]
        if cleaned:
            return " ".join(cleaned)
        return self.standalone_query


async def rewrite_query(
    query: str,
    conversation_history: list[dict[str, str]] | None = None,
    timeout: float = 10.0,
) -> RewrittenQuery:
    """
    Mereformulasi pertanyaan lanjutan (follow-up) menjadi pertanyaan mandiri
    dan mengekstrak kata kunci teknis berbahasa Inggris untuk pencarian lintas bahasa.

    Pada `ENVIRONMENT=testing`, langsung mengembalikan query asli tanpa panggilan API.
    """
    cleaned_query = query.strip()
    if not cleaned_query:
        return RewrittenQuery(standalone_query="", english_keywords=[])

    if settings.environment == "testing":
        return RewrittenQuery(standalone_query=cleaned_query, english_keywords=[])

    prompt = build_query_rewrite_prompt(
        query=cleaned_query,
        conversation_history=conversation_history,
    )

    try:
        parsed = await generate_structured_json(
            prompt=prompt,
            system_instruction=QUERY_REWRITE_SYSTEM_PROMPT_V1,
            timeout=timeout,
        )
    except AIServiceError as exc:
        if exc.code in CONFIG_ERROR_CODES:
            raise
        logger.warning(
            "Query rewriting dilewati sementara karena gangguan layanan AI (%s). Menggunakan query asli.",
            exc.code,
        )
        return RewrittenQuery(standalone_query=cleaned_query, english_keywords=[])
    except (ValueError, TypeError, KeyError) as exc:
        logger.warning(
            "Output query rewriting tidak valid (%s). Menggunakan query asli.",
            exc,
        )
        return RewrittenQuery(standalone_query=cleaned_query, english_keywords=[])

    raw_standalone = parsed.get("standalone_query")
    standalone_query = (
        raw_standalone.strip()
        if isinstance(raw_standalone, str) and raw_standalone.strip()
        else cleaned_query
    )

    raw_keywords = parsed.get("english_keywords")
    english_keywords: list[str] = []
    if isinstance(raw_keywords, list):
        for item in raw_keywords:
            if isinstance(item, str) and item.strip():
                english_keywords.append(item.strip())
            if len(english_keywords) >= 6:
                break

    return RewrittenQuery(
        standalone_query=standalone_query,
        english_keywords=english_keywords,
    )
