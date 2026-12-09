import uuid

import pytest
from app.core.security import hash_password
from app.db.models import Chunk, Paper, User
from app.ingest.embedder import EMBEDDING_DIM
from app.ingest.reembed import reembed_all_chunks, reembed_paper_chunks
from sqlalchemy import select

from tests.conftest import test_async_session_maker as session_maker


async def _create_user_paper_with_chunks(
    email: str,
    texts: list[str],
    initial_val: float = 0.1,
    status: str = "ready",
) -> tuple[uuid.UUID, list[uuid.UUID]]:
    async with session_maker() as db:
        user = User(
            id=uuid.uuid4(),
            email=email,
            password_hash=hash_password("password123"),
        )
        db.add(user)
        await db.commit()

        paper = Paper(
            id=uuid.uuid4(),
            user_id=user.id,
            title=f"Paper {email}",
            source_type="upload",
            source_ref="test.pdf",
            file_path="storage/test.pdf",
            status=status,
            page_count=1,
        )
        db.add(paper)
        await db.commit()

        chunk_ids: list[uuid.UUID] = []
        for idx, text in enumerate(texts, start=1):
            cid = uuid.uuid4()
            chunk = Chunk(
                id=cid,
                paper_id=paper.id,
                section="abstract",
                page_start=idx,
                page_end=idx,
                text=text,
                bbox={"boxes": [], "bounds": [0, 0, 100, 100]},
                embedding=[initial_val] * EMBEDDING_DIM,
                token_count=10,
            )
            db.add(chunk)
            chunk_ids.append(cid)

        await db.commit()
        return paper.id, chunk_ids


@pytest.mark.asyncio
async def test_reembed_paper_chunks_updates_embeddings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    paper_id, _ = await _create_user_paper_with_chunks(
        email=f"reembed_upd_{uuid.uuid4().hex[:8]}@example.com",
        texts=["Chunk pertama tentang Transformer.", "Chunk kedua tentang Attention."],
        initial_val=0.1,
    )

    captured_tasks: list[str] = []

    async def fake_embed(texts: list[str], task: str = "RETRIEVAL_DOCUMENT", batch_size: int = 20):
        captured_tasks.append(task)
        return [
            [0.25] * EMBEDDING_DIM,
            [0.5] * EMBEDDING_DIM,
        ]

    monkeypatch.setattr("app.ingest.reembed.embed", fake_embed)

    async with session_maker() as db:
        updated = await reembed_paper_chunks(paper_id=paper_id, db=db)

    assert updated == 2
    assert captured_tasks == ["RETRIEVAL_DOCUMENT"]

    async with session_maker() as db:
        rows = (
            await db.execute(
                select(Chunk)
                .where(Chunk.paper_id == paper_id)
                .order_by(Chunk.page_start.asc())
            )
        ).scalars().all()
        assert len(rows) == 2
        assert pytest.approx(float(rows[0].embedding[0]), rel=1e-4) == 0.25
        assert pytest.approx(float(rows[1].embedding[0]), rel=1e-4) == 0.5


@pytest.mark.asyncio
async def test_reembed_paper_chunks_dry_run_does_not_call_embed_or_mutate(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    paper_id, _ = await _create_user_paper_with_chunks(
        email=f"reembed_dry_{uuid.uuid4().hex[:8]}@example.com",
        texts=["Chunk A", "Chunk B"],
        initial_val=0.1,
    )

    called = False

    async def should_not_be_called(*args, **kwargs):
        nonlocal called
        called = True
        return []

    monkeypatch.setattr("app.ingest.reembed.embed", should_not_be_called)

    async with session_maker() as db:
        count = await reembed_paper_chunks(paper_id=paper_id, db=db, dry_run=True)

    assert count == 2
    assert not called

    async with session_maker() as db:
        rows = (
            await db.execute(select(Chunk).where(Chunk.paper_id == paper_id))
        ).scalars().all()
        assert all(pytest.approx(float(r.embedding[0]), rel=1e-4) == 0.1 for r in rows)


@pytest.mark.asyncio
async def test_reembed_all_chunks_filters_by_user_email(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    email_a = f"reembed_a_{uuid.uuid4().hex[:8]}@example.com"
    email_b = f"reembed_b_{uuid.uuid4().hex[:8]}@example.com"

    paper_a, _ = await _create_user_paper_with_chunks(email_a, ["Teks A"], initial_val=0.1)
    paper_b, _ = await _create_user_paper_with_chunks(email_b, ["Teks B"], initial_val=0.1)

    async def fake_embed(texts: list[str], task: str = "RETRIEVAL_DOCUMENT", batch_size: int = 20):
        return [[0.75] * EMBEDDING_DIM for _ in texts]

    monkeypatch.setattr("app.ingest.reembed.embed", fake_embed)

    async with session_maker() as db:
        report = await reembed_all_chunks(db=db, user_email=email_a)

    assert report.papers_processed == 1
    assert report.papers_failed == 0
    assert report.chunks_updated == 1

    async with session_maker() as db:
        chunk_a = await db.scalar(select(Chunk).where(Chunk.paper_id == paper_a))
        chunk_b = await db.scalar(select(Chunk).where(Chunk.paper_id == paper_b))
        assert chunk_a is not None and chunk_b is not None
        assert pytest.approx(float(chunk_a.embedding[0]), rel=1e-4) == 0.75
        assert pytest.approx(float(chunk_b.embedding[0]), rel=1e-4) == 0.1


@pytest.mark.asyncio
async def test_reembed_paper_chunks_empty_returns_zero() -> None:
    paper_id, _ = await _create_user_paper_with_chunks(
        email=f"reembed_empty_{uuid.uuid4().hex[:8]}@example.com",
        texts=[],
    )

    async with session_maker() as db:
        count = await reembed_paper_chunks(paper_id=paper_id, db=db)

    assert count == 0
