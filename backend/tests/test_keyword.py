import uuid

import pytest
from app.core.security import hash_password
from app.db.models import Chunk, Paper, User
from app.retrieval.keyword import build_or_tsquery_string, search_keyword
from sqlalchemy import func

from tests.conftest import test_async_session_maker as session_maker


def test_build_or_tsquery_string_filters_stopwords_and_sanitizes() -> None:
    q1 = build_or_tsquery_string(
        "Bagaimana metode training model Transformer pada paper ini?"
    )
    assert q1 == "metode | training | model | transformer"

    q2 = build_or_tsquery_string("self-attention & O(n^2) | (BLEU!) 'test'?")
    assert q2 == "self | attention | bleu | test"
    for forbidden in ("&", "!", "(", ")", "'"):
        assert forbidden not in q2

    # Jika seluruh kata adalah stopword, fallback ke raw_tokens agar tidak kosong
    q3 = build_or_tsquery_string("apa ini pada paper?")
    assert q3 == "apa | ini | pada | paper"

    # Input hanya simbol atau kosong mengembalikan string kosong
    assert build_or_tsquery_string("   !!!   ") == ""


@pytest.mark.asyncio
async def test_search_keyword_postgres_indonesian_and_multikeyword() -> None:
    async with session_maker() as db:
        user = User(
            id=uuid.uuid4(),
            email=f"kw_test_{uuid.uuid4().hex[:8]}@example.com",
            password_hash=hash_password("password123"),
        )
        db.add(user)
        await db.commit()

        paper = Paper(
            id=uuid.uuid4(),
            user_id=user.id,
            title="Keyword Test Paper",
            source_type="upload",
            source_ref="kw.pdf",
            file_path="storage/kw.pdf",
            status="ready",
            page_count=3,
        )
        db.add(paper)
        await db.commit()

        texts = [
            (
                1,
                "The Transformer architecture achieves a BLEU score of 28.4 on WMT 2014 English-to-German translation.",
            ),
            (
                2,
                "BERT pre-trains deep bidirectional representations using Masked Language Model (MLM) and Next Sentence Prediction.",
            ),
            (
                3,
                "LoRA reduces GPU VRAM memory consumption by up to 3x via low-rank adaptation matrices.",
            ),
        ]

        chunk_ids: list[uuid.UUID] = []
        for page_no, txt in texts:
            cid = uuid.uuid4()
            db.add(
                Chunk(
                    id=cid,
                    paper_id=paper.id,
                    section="experiments_results",
                    page_start=page_no,
                    page_end=page_no,
                    text=txt,
                    bbox={"boxes": [], "bounds": [0, 0, 100, 100]},
                    tsv=func.to_tsvector("english", txt),
                    token_count=15,
                )
            )
            chunk_ids.append(cid)
        await db.commit()

        # 1. Pertanyaan Bahasa Indonesia murni
        res_id = await search_keyword(
            "Bagaimana skor BLEU arsitektur Transformer pada paper ini?",
            paper_id=paper.id,
            db=db,
        )
        assert len(res_id) >= 1
        assert res_id[0].chunk_id == chunk_ids[0]

        # 2. Gabungan keyword dari query_rewrite
        res_kw = await search_keyword(
            "LoRA VRAM savings GPU memory efficiency Low-Rank Adaptation",
            paper_id=paper.id,
            db=db,
        )
        assert len(res_kw) >= 1
        assert res_kw[0].chunk_id == chunk_ids[2]

        # 3. Query dengan simbol khusus tidak memicu SQL error
        res_sym = await search_keyword(
            "O(n^2) & (BLEU!) 'Transformer'?",
            paper_id=paper.id,
            db=db,
        )
        assert len(res_sym) >= 1
        assert res_sym[0].chunk_id == chunk_ids[0]
