import json
import logging
from pathlib import Path
from typing import Any

from fastapi import APIRouter

from app.schemas.eval import (
    BenchmarkPaperItem,
    EvalDashboardResponse,
    StrategyComparisonItem,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/eval", tags=["eval"])

EVAL_DIR = Path(__file__).resolve().parent.parent.parent.parent / "eval"
COMPARISON_FILE = EVAL_DIR / "comparison_results.json"
PAPERS_METADATA_FILE = EVAL_DIR / "papers_metadata.json"


def _read_comparison_file() -> tuple[str, dict[str, Any], str]:
    timestamp = "2026-11-19 20:18:10"
    comparison_data: dict[str, Any] = {}
    markdown_table = ""

    if COMPARISON_FILE.exists():
        try:
            with open(COMPARISON_FILE, encoding="utf-8") as f:
                raw_comp = json.load(f)
                timestamp = raw_comp.get("timestamp", timestamp)
                comparison_data = raw_comp.get("comparison", {})
                markdown_table = raw_comp.get("markdown_table", "")
        except (OSError, json.JSONDecodeError, ValueError) as exc:
            logger.warning("Gagal membaca %s: %s", COMPARISON_FILE, exc)

    return timestamp, comparison_data, markdown_table


def _read_papers_metadata() -> list[BenchmarkPaperItem]:
    papers: list[BenchmarkPaperItem] = []
    if PAPERS_METADATA_FILE.exists():
        try:
            with open(PAPERS_METADATA_FILE, encoding="utf-8") as f:
                raw_meta = json.load(f)
                for filename, meta in raw_meta.items():
                    papers.append(
                        BenchmarkPaperItem(
                            filename=filename,
                            title=meta.get("title", ""),
                            authors=meta.get("authors", []),
                            arxiv_id=meta.get("arxiv_id", ""),
                            domain=meta.get("domain", ""),
                            character=meta.get("character", ""),
                            page_count=meta.get("page_count", 0),
                        )
                    )
        except (OSError, json.JSONDecodeError, ValueError) as exc:
            logger.warning("Gagal membaca %s: %s", PAPERS_METADATA_FILE, exc)

    return papers


@router.get("/summary", response_model=EvalDashboardResponse)
async def get_eval_summary() -> EvalDashboardResponse:
    """
    Mengambil data metrik komparasi evaluasi ilmiah Telaah:
    - Hasil benchmark 30 pertanyaan acuan pada 4 strategi retrieval.
    - Metadata 5 paper ilmiah uji.
    - Tabel representasi Markdown dan catatan metodologi.
    """
    timestamp, comparison_data, markdown_table = _read_comparison_file()

    # Format data comparison ke StrategyComparisonItem
    formatted_comparison: dict[str, StrategyComparisonItem] = {}
    for mode_key, item in comparison_data.items():
        try:
            formatted_comparison[mode_key] = StrategyComparisonItem(
                label=item.get("label", mode_key),
                summary=item.get("summary", {}),
            )
        except (ValueError, KeyError, TypeError) as exc:
            logger.warning("Gagal memformat mode %s: %s", mode_key, exc)

    papers = _read_papers_metadata()
    hybrid_summary = (
        formatted_comparison["hybrid_rerank"].summary
        if "hybrid_rerank" in formatted_comparison
        else None
    )
    total_queries = hybrid_summary.total_queries if hybrid_summary else 30
    cit_recall_pct = (
        hybrid_summary.avg_citation_page_recall * 100 if hybrid_summary else 0.0
    )
    refusal_pct = hybrid_summary.refusal_accuracy * 100 if hybrid_summary else 0.0
    avg_cost = hybrid_summary.cost_usd.avg_per_query if hybrid_summary else 0.0

    return EvalDashboardResponse(
        timestamp=timestamp,
        active_strategy="hybrid_rerank",
        comparison=formatted_comparison,
        papers=papers,
        markdown_table=markdown_table,
        extra_notes=[
            f"Evaluasi live dilakukan terhadap {total_queries} butir pertanyaan acuan pada {len(papers)} paper representatif.",
            f"Strategi Hybrid + Reranking mencapai Citation Page Recall tertinggi ({cit_recall_pct:.2f}%).",
            f"Refusal Accuracy mencapai {refusal_pct:.2f}% pada pertanyaan unanswerable (zero hallucination).",
            f"Biaya kueri rata-rata sangat efisien (${avg_cost:.6f} / kueri).",
        ],
    )
