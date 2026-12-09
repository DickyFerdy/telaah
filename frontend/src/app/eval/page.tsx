"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  Coins,
  ExternalLink,
  Gauge,
  Loader2,
  ShieldCheck,
  Target,
  Terminal,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { EvalDashboardResponse, getEvalSummary } from "@/lib/api";

function RecallProgressBar({
  ratio,
  barClass,
}: {
  ratio?: number;
  barClass: string;
}) {
  const pct = Math.min(100, Math.max(0, (ratio ?? 0) * 100));
  return (
    <div className="w-24 mx-auto bg-slate-100 rounded-full h-1.5 overflow-hidden mt-1.5">
      <div className={`${barClass} h-1.5 rounded-full`} style={{ width: `${pct}%` }}></div>
    </div>
  );
}

export default function EvalDashboardPage() {
  const [data, setData] = useState<EvalDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      try {
        setLoading(true);
        setError(null);
        const res = await getEvalSummary();
        setData(res);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Gagal memuat data evaluasi";
        setError(msg);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  const hybridRerank = data?.comparison?.hybrid_rerank?.summary;
  const vectorOnly = data?.comparison?.vector_only?.summary;
  const bm25Only = data?.comparison?.bm25_only?.summary;
  const hybridOnly = data?.comparison?.hybrid?.summary;

  const formatDeltaPts = (diffRatio: number): string => {
    const pts = diffRatio * 100;
    const sign = pts >= 0 ? "+" : "";
    return `${sign}${pts.toFixed(1)} poin`;
  };

  const citationDeltaVsVector =
    hybridRerank && vectorOnly
      ? formatDeltaPts(hybridRerank.avg_citation_page_recall - vectorOnly.avg_citation_page_recall)
      : null;
  const citationDeltaVsBm25 =
    hybridRerank && bm25Only
      ? formatDeltaPts(hybridRerank.avg_citation_page_recall - bm25Only.avg_citation_page_recall)
      : null;
  const estimatedIdr = hybridRerank
    ? (hybridRerank.cost_usd.avg_per_query * 16000).toFixed(1).replace(".", ",")
    : null;
  const hallucinationPct = hybridRerank
    ? ((1 - hybridRerank.refusal_accuracy) * 100).toFixed(0)
    : null;

  const factualCat = hybridRerank?.by_category?.factual;
  const tableFigureCat = hybridRerank?.by_category?.table_figure;
  const reasoningCat = hybridRerank?.by_category?.reasoning;
  const unanswerableCat = hybridRerank?.by_category?.unanswerable;
  const totalQueries = hybridRerank?.total_queries ?? 30;
  const totalPapers = data?.papers?.length ?? 5;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      <AppHeader
        activePage="eval"
        subtitle="Evaluasi & Benchmark"
        maxWidthClass="max-w-7xl"
      />

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Hero Section */}
        <div className="bg-gradient-to-r from-indigo-900 via-indigo-800 to-slate-900 rounded-2xl p-6 sm:p-8 text-white shadow-lg relative overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-700/60 border border-indigo-500/30 text-xs font-medium text-indigo-200">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>
                Bukti Kuantitatif Live API ({totalQueries} Pertanyaan Uji &amp; {totalPapers} Paper)
                {data?.timestamp ? ` · Diperbarui ${data.timestamp}` : ""}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Laporan Evaluasi Ilmiah &amp; Benchmark RAG
            </h1>
            <p className="text-sm sm:text-base text-indigo-200 leading-relaxed">
              Hasil pengujian akurasi jawaban, cakupan sitasi halaman dokumen, pencegahan
              halusinasi, profil latency, dan efisiensi biaya API per kueri pada pipeline Telaah.
            </p>
          </div>
          <div className="absolute right-6 bottom-6 opacity-10 pointer-events-none hidden sm:block">
            <CheckCircle2 className="w-40 h-40 text-white" />
          </div>
        </div>

        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center space-y-4">
            <Loader2 className="w-9 h-9 text-indigo-600 animate-spin" />
            <p className="text-sm text-slate-500 font-medium">Memuat data metrik evaluasi...</p>
          </div>
        ) : error || !data ? (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-center space-y-2">
            <div className="flex justify-center text-rose-600">
              <AlertCircle className="w-6 h-6" />
            </div>
            <p className="font-semibold text-rose-800">Gagal Memuat Hasil Evaluasi</p>
            <p className="text-sm text-rose-600">{error || "Data evaluasi belum tersedia."}</p>
          </div>
        ) : (
          <>
            {/* Top Stat Highlights */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              {/* Card 1: F1 */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1.5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Akurasi Jawaban
                  </span>
                  <Target className="w-4 h-4 text-indigo-500" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold text-indigo-600">
                    {hybridRerank ? `${(hybridRerank.avg_token_f1 * 100).toFixed(1)}%` : "-"}
                  </span>
                  <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                    Token F1
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {hybridRerank
                    ? `ROUGE-L ${(hybridRerank.avg_rouge_l * 100).toFixed(1)}% · Grounding ${(hybridRerank.avg_grounding_rate * 100).toFixed(1)}%`
                    : "-"}
                </p>
              </div>

              {/* Card 2: Citation Recall */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1.5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Cakupan Sitasi
                  </span>
                  <BookMarked className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold text-emerald-600">
                    {hybridRerank
                      ? `${(hybridRerank.avg_citation_page_recall * 100).toFixed(1)}%`
                      : "-"}
                  </span>
                  <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                    Page Recall
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {citationDeltaVsVector && citationDeltaVsBm25
                    ? `${citationDeltaVsVector} vs Vektor · ${citationDeltaVsBm25} vs BM25`
                    : "-"}
                </p>
              </div>

              {/* Card 3: Anti-Hallucination */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1.5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Anti-Halusinasi
                  </span>
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold text-indigo-600">
                    {hybridRerank ? `${(hybridRerank.refusal_accuracy * 100).toFixed(0)}%` : "-"}
                  </span>
                  <span className="text-xs font-medium text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                    Refusal Acc
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {hallucinationPct !== null
                    ? `${hallucinationPct}% halusinasi pada unanswerable`
                    : "-"}
                </p>
              </div>

              {/* Card 4: Latency */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1.5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Latency (p50)
                  </span>
                  <Gauge className="w-4 h-4 text-slate-600" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold text-slate-800">
                    {hybridRerank ? `${hybridRerank.latency_ms.p50.toFixed(1)}` : "-"}
                  </span>
                  <span className="text-xs text-slate-500">ms</span>
                </div>
                <p className="text-xs text-slate-500">
                  {hybridRerank
                    ? `Retrieval ${hybridRerank.latency_ms.retrieval_mean.toFixed(1)} ms · End-to-end ${hybridRerank.latency_ms.p50 < 3000 ? "< 3 dtk" : `${(hybridRerank.latency_ms.p50 / 1000).toFixed(1)} dtk`}`
                    : "-"}
                </p>
              </div>

              {/* Card 5: Cost */}
              <div className="col-span-2 lg:col-span-1 bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1.5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Biaya / Kueri
                  </span>
                  <Coins className="w-4 h-4 text-amber-600" />
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-extrabold text-slate-800">
                    {hybridRerank ? `$${hybridRerank.cost_usd.avg_per_query.toFixed(6)}` : "-"}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {estimatedIdr ? `~Rp ${estimatedIdr} / kueri (Gemini Live API)` : "-"}
                </p>
              </div>
            </div>

            {/* Strategy Comparison Matrix */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
              <div className="p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-800">
                    Matriks Perbandingan Strategi Retrieval
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Membandingkan 4 arsitektur pencarian teks pada {totalQueries} butir pertanyaan
                    ilmiah acuan
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  Strategi Aktif: Hybrid + Reranking
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 text-xs font-semibold uppercase tracking-wider border-b border-slate-200">
                      <th className="py-3.5 px-6">Konfigurasi Retrieval</th>
                      <th className="py-3.5 px-4 text-center">Token F1</th>
                      <th className="py-3.5 px-4 text-center">ROUGE-L</th>
                      <th className="py-3.5 px-4 text-center">Cakupan Sitasi (Recall)</th>
                      <th className="py-3.5 px-4 text-center">Penolakan Tepat</th>
                      <th className="py-3.5 px-4 text-center">Latency (p50)</th>
                      <th className="py-3.5 px-6 text-right">Biaya / Kueri</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {/* Row 1: Vector only */}
                    <tr className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-4 px-6 flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                        <span className="text-slate-800">Vektor Saja (Dense Baseline)</span>
                      </td>
                      <td className="py-4 px-4 text-center text-slate-700">
                        {vectorOnly ? `${(vectorOnly.avg_token_f1 * 100).toFixed(2)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-slate-700">
                        {vectorOnly ? `${(vectorOnly.avg_rouge_l * 100).toFixed(2)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-amber-600 font-semibold">
                        <div>
                          {vectorOnly
                            ? `${(vectorOnly.avg_citation_page_recall * 100).toFixed(2)}%`
                            : "-"}
                        </div>
                        {vectorOnly && (
                          <RecallProgressBar
                            ratio={vectorOnly.avg_citation_page_recall}
                            barClass="bg-amber-500"
                          />
                        )}
                      </td>
                      <td className="py-4 px-4 text-center text-emerald-600">
                        {vectorOnly ? `${(vectorOnly.refusal_accuracy * 100).toFixed(0)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-slate-500">
                        {vectorOnly ? `${vectorOnly.latency_ms.p50.toFixed(1)} ms` : "-"}
                      </td>
                      <td className="py-4 px-6 text-right text-slate-500 font-mono text-xs">
                        {vectorOnly ? `$${vectorOnly.cost_usd.avg_per_query.toFixed(6)}` : "-"}
                      </td>
                    </tr>

                    {/* Row 2: BM25 only */}
                    <tr className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-4 px-6 flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                        <span className="text-slate-800">Kata Kunci Saja (BM25 Sparse)</span>
                      </td>
                      <td className="py-4 px-4 text-center text-slate-700">
                        {bm25Only ? `${(bm25Only.avg_token_f1 * 100).toFixed(2)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-slate-700">
                        {bm25Only ? `${(bm25Only.avg_rouge_l * 100).toFixed(2)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-blue-600 font-semibold">
                        <div>
                          {bm25Only
                            ? `${(bm25Only.avg_citation_page_recall * 100).toFixed(2)}%`
                            : "-"}
                        </div>
                        {bm25Only && (
                          <RecallProgressBar
                            ratio={bm25Only.avg_citation_page_recall}
                            barClass="bg-blue-500"
                          />
                        )}
                      </td>
                      <td className="py-4 px-4 text-center text-emerald-600">
                        {bm25Only ? `${(bm25Only.refusal_accuracy * 100).toFixed(0)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-slate-500">
                        {bm25Only ? `${bm25Only.latency_ms.p50.toFixed(1)} ms` : "-"}
                      </td>
                      <td className="py-4 px-6 text-right text-slate-500 font-mono text-xs">
                        {bm25Only ? `$${bm25Only.cost_usd.avg_per_query.toFixed(6)}` : "-"}
                      </td>
                    </tr>

                    {/* Row 3: Hybrid RRF */}
                    <tr className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-4 px-6 flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-indigo-500"></span>
                        <span className="text-slate-800">Vektor + BM25 (RRF Fusion)</span>
                      </td>
                      <td className="py-4 px-4 text-center text-slate-700">
                        {hybridOnly ? `${(hybridOnly.avg_token_f1 * 100).toFixed(2)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-slate-700">
                        {hybridOnly ? `${(hybridOnly.avg_rouge_l * 100).toFixed(2)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-indigo-600 font-semibold">
                        <div>
                          {hybridOnly
                            ? `${(hybridOnly.avg_citation_page_recall * 100).toFixed(2)}%`
                            : "-"}
                        </div>
                        {hybridOnly && (
                          <RecallProgressBar
                            ratio={hybridOnly.avg_citation_page_recall}
                            barClass="bg-indigo-500"
                          />
                        )}
                      </td>
                      <td className="py-4 px-4 text-center text-emerald-600">
                        {hybridOnly ? `${(hybridOnly.refusal_accuracy * 100).toFixed(0)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-slate-500">
                        {hybridOnly ? `${hybridOnly.latency_ms.p50.toFixed(1)} ms` : "-"}
                      </td>
                      <td className="py-4 px-6 text-right text-slate-500 font-mono text-xs">
                        {hybridOnly ? `$${hybridOnly.cost_usd.avg_per_query.toFixed(6)}` : "-"}
                      </td>
                    </tr>

                    {/* Row 4: Hybrid + Reranking (WINNER) */}
                    <tr className="bg-emerald-50/40 hover:bg-emerald-50/70 transition-colors border-l-4 border-l-emerald-600 font-semibold">
                      <td className="py-4 px-6 flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-600"></span>
                        <span className="text-emerald-950 font-bold">
                          Hybrid + Reranking (Telaah)
                        </span>
                        <span className="px-2 py-0.5 text-[11px] rounded bg-emerald-600 text-white font-bold ml-1">
                          TERBAIK
                        </span>
                      </td>
                      <td className="py-4 px-4 text-center text-emerald-900 font-bold">
                        {hybridRerank ? `${(hybridRerank.avg_token_f1 * 100).toFixed(2)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-emerald-900 font-bold">
                        {hybridRerank ? `${(hybridRerank.avg_rouge_l * 100).toFixed(2)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-emerald-700 font-black text-base">
                        <div>
                          {hybridRerank
                            ? `${(hybridRerank.avg_citation_page_recall * 100).toFixed(2)}%`
                            : "-"}
                        </div>
                        {hybridRerank && (
                          <RecallProgressBar
                            ratio={hybridRerank.avg_citation_page_recall}
                            barClass="bg-emerald-600"
                          />
                        )}
                      </td>
                      <td className="py-4 px-4 text-center text-emerald-700 font-bold">
                        {hybridRerank ? `${(hybridRerank.refusal_accuracy * 100).toFixed(0)}%` : "-"}
                      </td>
                      <td className="py-4 px-4 text-center text-emerald-900 font-medium">
                        {hybridRerank ? `${hybridRerank.latency_ms.p50.toFixed(1)} ms` : "-"}
                      </td>
                      <td className="py-4 px-6 text-right text-emerald-900 font-mono text-xs font-semibold">
                        {hybridRerank ? `$${hybridRerank.cost_usd.avg_per_query.toFixed(6)}` : "-"}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Category Breakdown Grid */}
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-slate-800">
                Breakdown Kinerja Berdasarkan Kategori Pertanyaan
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Faktual */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">Faktual (Factual)</span>
                    <span className="px-2 py-0.5 rounded text-xs font-bold bg-blue-50 text-blue-700">
                      {factualCat?.count ?? "-"} butir
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Token F1:</span>
                      <span className="font-bold text-slate-800">
                        {factualCat ? `${(factualCat.avg_token_f1 * 100).toFixed(2)}%` : "-"}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>ROUGE-L:</span>
                      <span className="font-bold text-slate-800">
                        {factualCat ? `${(factualCat.avg_rouge_l * 100).toFixed(2)}%` : "-"}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Citation Recall:</span>
                      <span className="font-bold text-emerald-600">
                        {factualCat ? `${(factualCat.avg_citation_recall * 100).toFixed(2)}%` : "-"}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                      <div
                        className="bg-emerald-500 h-1.5 rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(0, (factualCat?.avg_citation_recall ?? 0) * 100))}%`,
                        }}
                      ></div>
                    </div>
                    <p className="text-[10px] text-slate-400">Progress Citation Recall</p>
                  </div>
                </div>

                {/* Tabel & Gambar */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">Tabel &amp; Gambar</span>
                    <span className="px-2 py-0.5 rounded text-xs font-bold bg-indigo-50 text-indigo-700">
                      {tableFigureCat?.count ?? "-"} butir
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Token F1:</span>
                      <span className="font-bold text-slate-800">
                        {tableFigureCat
                          ? `${(tableFigureCat.avg_token_f1 * 100).toFixed(2)}%`
                          : "-"}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>ROUGE-L:</span>
                      <span className="font-bold text-slate-800">
                        {tableFigureCat
                          ? `${(tableFigureCat.avg_rouge_l * 100).toFixed(2)}%`
                          : "-"}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Citation Recall:</span>
                      <span className="font-bold text-emerald-600">
                        {tableFigureCat
                          ? `${(tableFigureCat.avg_citation_recall * 100).toFixed(2)}%`
                          : "-"}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                      <div
                        className="bg-emerald-500 h-1.5 rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(0, (tableFigureCat?.avg_citation_recall ?? 0) * 100))}%`,
                        }}
                      ></div>
                    </div>
                    <p className="text-[10px] text-slate-400">Progress Citation Recall</p>
                  </div>
                </div>

                {/* Penalaran */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">Penalaran (Reasoning)</span>
                    <span className="px-2 py-0.5 rounded text-xs font-bold bg-purple-50 text-purple-700">
                      {reasoningCat?.count ?? "-"} butir
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Token F1:</span>
                      <span className="font-bold text-slate-800">
                        {reasoningCat ? `${(reasoningCat.avg_token_f1 * 100).toFixed(2)}%` : "-"}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>ROUGE-L:</span>
                      <span className="font-bold text-slate-800">
                        {reasoningCat ? `${(reasoningCat.avg_rouge_l * 100).toFixed(2)}%` : "-"}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Citation Recall:</span>
                      <span className="font-bold text-emerald-600">
                        {reasoningCat
                          ? `${(reasoningCat.avg_citation_recall * 100).toFixed(2)}%`
                          : "-"}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                      <div
                        className="bg-emerald-500 h-1.5 rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(0, (reasoningCat?.avg_citation_recall ?? 0) * 100))}%`,
                        }}
                      ></div>
                    </div>
                    <p className="text-[10px] text-slate-400">Progress Citation Recall</p>
                  </div>
                </div>

                {/* Unanswerable */}
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">Anti-Halusinasi</span>
                    <span className="px-2 py-0.5 rounded text-xs font-bold bg-emerald-50 text-emerald-700">
                      {unanswerableCat?.count ?? "-"} butir
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Refusal Acc:</span>
                      <span className="font-bold text-emerald-600">
                        {hybridRerank ? `${(hybridRerank.refusal_accuracy * 100).toFixed(2)}%` : "-"}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Token F1:</span>
                      <span className="font-bold text-slate-800">
                        {unanswerableCat
                          ? `${(unanswerableCat.avg_token_f1 * 100).toFixed(2)}%`
                          : "-"}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Citation Recall:</span>
                      <span className="font-bold text-emerald-600">
                        {unanswerableCat
                          ? `${(unanswerableCat.avg_citation_recall * 100).toFixed(2)}%`
                          : "-"}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                      <div
                        className="bg-indigo-600 h-1.5 rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(0, (hybridRerank?.refusal_accuracy ?? 0) * 100))}%`,
                        }}
                      ></div>
                    </div>
                    <p className="text-[10px] text-slate-400">Progress Refusal Accuracy</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Benchmark Papers Section */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-slate-800">
                    Dataset {totalPapers} Paper Ilmiah Benchmark
                  </h2>
                  <p className="text-xs text-slate-500">
                    Paper representatif dengan variasi rumus, grafik, arsitektur, dan tabel hasil
                    eksperimen
                  </p>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-mono">
                  eval/papers/
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
                {data.papers.map((p, idx) => (
                  <div
                    key={p.filename}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-indigo-200 transition space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-indigo-600">#{idx + 1}</span>
                      <a
                        href={`https://arxiv.org/abs/${p.arxiv_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-200/70 text-slate-700 hover:bg-indigo-100 hover:text-indigo-700 transition-colors"
                        title={`Buka arXiv:${p.arxiv_id} di tab baru`}
                      >
                        <span>arXiv: {p.arxiv_id}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <h3 className="font-bold text-sm text-slate-900 leading-snug">{p.title}</h3>
                    <p className="text-xs text-slate-500 line-clamp-2">{p.character}</p>
                    <div className="pt-2 flex items-center justify-between text-xs text-slate-400 border-t border-slate-200/60">
                      <span>{p.domain.split("/")[0]}</span>
                      <span>{p.page_count} Halaman</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Methodology & Notes */}
            <div className="bg-slate-100/80 rounded-2xl p-5 border border-slate-200 space-y-2 text-xs text-slate-600 leading-relaxed">
              <p className="font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-indigo-600" />
                <span>Catatan Metodologi &amp; Reproduktibilitas:</span>
              </p>
              <ul className="list-disc pl-5 space-y-1">
                {data.extra_notes.map((note, i) => (
                  <li key={i}>{note}</li>
                ))}
                <li>
                  Skrip dapat dijalankan ulang setiap saat melalui perintah CLI:{" "}
                  <code className="bg-white px-1.5 py-0.5 rounded border border-slate-300 text-indigo-700 font-mono">
                    python eval/run_comparison.py
                  </code>
                </li>
              </ul>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
