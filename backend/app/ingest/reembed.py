import uuid
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ai_errors import AIServiceError
from app.db.models import Chunk, Paper, User
from app.ingest.chunker import format_chunk_for_embedding
from app.ingest.embedder import embed


@dataclass
class ReembedReport:
    """Ringkasan hasil proses re-embedding chunk paper."""

    papers_processed: int = 0
    papers_skipped: int = 0
    papers_failed: int = 0
    chunks_updated: int = 0
    errors: list[str] = field(default_factory=list)


async def reembed_paper_chunks(
    paper_id: uuid.UUID,
    db: AsyncSession,
    batch_size: int = 20,
    dry_run: bool = False,
) -> int:
    """
    Menghitung ulang vektor embedding seluruh chunk milik satu paper
    menggunakan `embed(..., task="RETRIEVAL_DOCUMENT")` dan memperbarui database.
    """
    stmt = (
        select(Chunk)
        .where(Chunk.paper_id == paper_id)
        .order_by(Chunk.page_start.asc(), Chunk.id.asc())
    )
    result = await db.execute(stmt)
    chunks = list(result.scalars().all())

    if not chunks:
        return 0

    if dry_run:
        return len(chunks)

    paper_title = await db.scalar(select(Paper.title).where(Paper.id == paper_id))
    texts = [
        format_chunk_for_embedding(
            chunk.text,
            paper_title=paper_title,
            section=chunk.section,
        )
        for chunk in chunks
    ]
    vectors = await embed(texts, task="RETRIEVAL_DOCUMENT", batch_size=batch_size)
    if len(vectors) != len(chunks):
        raise ValueError(
            f"Jumlah vektor ({len(vectors)}) tidak sama dengan jumlah chunk ({len(chunks)})."
        )

    for chunk, vector in zip(chunks, vectors, strict=True):
        chunk.embedding = vector

    await db.commit()
    return len(chunks)


async def reembed_all_chunks(
    db: AsyncSession,
    paper_id: uuid.UUID | None = None,
    user_email: str | None = None,
    batch_size: int = 20,
    dry_run: bool = False,
) -> ReembedReport:
    """
    Menjalankan re-embedding untuk semua paper `ready` (atau terfilter berdasarkan
    `paper_id` / `user_email`).
    """
    stmt = select(Paper).order_by(Paper.created_at.asc())

    if paper_id is not None:
        stmt = stmt.where(Paper.id == paper_id)
    else:
        stmt = stmt.where(Paper.status == "ready")

    if user_email is not None:
        stmt = stmt.join(User, Paper.user_id == User.id).where(
            User.email == user_email.strip()
        )

    result = await db.execute(stmt)
    papers = list(result.scalars().all())

    report = ReembedReport()

    for paper in papers:
        try:
            updated_count = await reembed_paper_chunks(
                paper_id=paper.id,
                db=db,
                batch_size=batch_size,
                dry_run=dry_run,
            )
            if updated_count == 0:
                report.papers_skipped += 1
            else:
                report.papers_processed += 1
                report.chunks_updated += updated_count
        except (AIServiceError, SQLAlchemyError, ValueError, RuntimeError) as exc:
            await db.rollback()
            report.papers_failed += 1
            report.errors.append(f"{paper.id}: {exc}")

    return report
