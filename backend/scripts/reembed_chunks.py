"""
Skrip CLI untuk menghitung ulang (re-embed) seluruh vektor chunk di database
menggunakan model embedding live yang dikonfigurasi di .env.

Contoh penggunaan:
  python backend/scripts/reembed_chunks.py --email demo@telaah.app --dry-run
  python backend/scripts/reembed_chunks.py --email demo@telaah.app
  python backend/scripts/reembed_chunks.py --paper-id <uuid>
"""

import argparse
import asyncio
import logging
import sys
import uuid
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = BASE_DIR / "backend"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings
from app.db.session import async_session_maker
from app.ingest.reembed import reembed_all_chunks


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Re-embed chunk paper di database Telaah dengan model embedding aktif."
    )
    parser.add_argument(
        "--email",
        type=str,
        default=None,
        help="Filter paper berdasarkan email pengguna (mis. demo@telaah.app).",
    )
    parser.add_argument(
        "--paper-id",
        type=str,
        default=None,
        help="Re-embed satu paper tertentu berdasarkan UUID.",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=20,
        help="Jumlah teks per batch ke API embedding (default: 20).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Pratinjau jumlah paper dan chunk tanpa memanggil API atau mengubah database.",
    )
    return parser.parse_args()


async def _run() -> int:
    # Hindari mencetak isi teks chunk dari SQLAlchemy echo ke output terminal
    logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)

    args = _parse_args()
    parsed_paper_id: uuid.UUID | None = None
    if args.paper_id:
        try:
            parsed_paper_id = uuid.UUID(args.paper_id)
        except ValueError:
            print(f"[ERROR] Format --paper-id tidak valid: {args.paper_id}")
            return 1

    print("=" * 70)
    print("RE-EMBED CHUNKS TELAAH")
    print("=" * 70)
    print(f"Environment : {settings.environment}")
    print(f"Provider    : {settings.gemini_provider}")
    print(f"Model       : {settings.gemini_embedding_model} ({settings.gemini_embedding_dim}-dim)")
    print(f"Mode        : {'DRY-RUN (tanpa ubah DB)' if args.dry_run else 'LIVE UPDATE'}")
    if args.email:
        print(f"Filter Email: {args.email}")
    if parsed_paper_id:
        print(f"Filter Paper: {parsed_paper_id}")

    async with async_session_maker() as db:
        report = await reembed_all_chunks(
            db=db,
            paper_id=parsed_paper_id,
            user_email=args.email,
            batch_size=args.batch_size,
            dry_run=args.dry_run,
        )

    print("-" * 70)
    print(f"Papers diproses : {report.papers_processed}")
    print(f"Papers dilewati : {report.papers_skipped}")
    print(f"Papers gagal    : {report.papers_failed}")
    print(f"Chunks terupdate: {report.chunks_updated}")
    if report.errors:
        print("Detail error:")
        for err in report.errors:
            print(f" - {err}")
    print("=" * 70)

    return 1 if report.papers_failed > 0 else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_run()))
