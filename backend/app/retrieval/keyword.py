import re
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Chunk
from app.retrieval.vector import RetrievedChunk

STOPWORDS: frozenset[str] = frozenset(
    {
        # Bahasa Indonesia
        "apa",
        "apakah",
        "bagaimana",
        "mengapa",
        "kenapa",
        "berapa",
        "siapa",
        "dimana",
        "kapan",
        "yang",
        "dan",
        "atau",
        "di",
        "ke",
        "dari",
        "pada",
        "untuk",
        "dengan",
        "ini",
        "itu",
        "tersebut",
        "adalah",
        "dalam",
        "sebagai",
        "oleh",
        "tentang",
        "secara",
        "bisa",
        "dapat",
        "paper",
        "dokumen",
        "jurnal",
        "penelitian",
        # Bahasa Inggris
        "the",
        "is",
        "are",
        "was",
        "were",
        "be",
        "of",
        "in",
        "to",
        "for",
        "on",
        "with",
        "at",
        "by",
        "from",
        "as",
        "and",
        "or",
        "this",
        "that",
        "these",
        "those",
        "what",
        "how",
        "why",
        "when",
        "where",
        "which",
        "who",
        "does",
        "do",
        "did",
        "can",
        "could",
        "about",
    }
)


def build_or_tsquery_string(query: str, max_terms: int = 15) -> str:
    """
    Membangun string query PostgreSQL `to_tsquery` berbasis operator OR (`|`)
    dari token alfanumerik aman setelah menyaring stopword ID/EN.

    Alasan desain:
    - `plainto_tsquery` menggabungkan semua kata dengan operator AND (`&`),
      sehingga pertanyaan Bahasa Indonesia terhadap paper Bahasa Inggris sering
      mengembalikan 0 hasil.
    - Operator OR (`|`) yang digabung dengan `ts_rank` tetap memprioritaskan
      chunk dengan jumlah kecocokan kata kunci terbanyak.
    """
    raw_tokens = re.findall(r"[a-zA-Z0-9]+", query.lower())
    if not raw_tokens:
        return ""

    filtered_tokens = [
        token for token in raw_tokens if len(token) >= 2 and token not in STOPWORDS
    ]
    selected_tokens = filtered_tokens if filtered_tokens else raw_tokens
    unique_terms = list(dict.fromkeys(selected_tokens))[:max_terms]
    return " | ".join(unique_terms)


async def search_keyword(
    query: str,
    paper_id: uuid.UUID,
    db: AsyncSession,
    top_k: int = 10,
) -> list[RetrievedChunk]:
    """
    Melakukan pencarian kata kunci (full-text search) menggunakan indeks GIN pada kolom `chunks.tsv`.

    Langkah:
    1. Mengubah query menjadi ekspresi `to_tsquery('english', 'term1 | term2 | ...')`.
    2. Menghitung peringkat relevansi menggunakan `ts_rank(chunks.tsv, query_ts)`.
    3. Mengurutkan hasil dari skor rank tertinggi dan membatasi `top_k`.
    """
    cleaned_query = query.strip()
    if not cleaned_query:
        return []

    or_query = build_or_tsquery_string(cleaned_query)
    if not or_query:
        return []

    ts_query = func.to_tsquery("english", or_query)
    rank_expr = func.ts_rank(Chunk.tsv, ts_query).label("rank")

    stmt = (
        select(Chunk, rank_expr)
        .where(
            Chunk.paper_id == paper_id,
            Chunk.tsv.op("@@")(ts_query),
        )
        .order_by(rank_expr.desc())
        .limit(top_k)
    )

    result = await db.execute(stmt)
    rows = result.all()

    retrieved: list[RetrievedChunk] = []
    for chunk, rank in rows:
        rank_val = float(rank) if rank is not None else 0.0
        retrieved.append(
            RetrievedChunk(
                chunk_id=chunk.id,
                paper_id=chunk.paper_id,
                section=chunk.section,
                page_start=chunk.page_start,
                page_end=chunk.page_end,
                text=chunk.text,
                bbox=chunk.bbox,
                similarity_score=round(rank_val, 4),
            )
        )

    return retrieved
