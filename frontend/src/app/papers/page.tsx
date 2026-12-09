"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FileText,
  Globe,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useAuth } from "@/contexts/AuthContext";
import { deletePaper, getPapers, importFromArxiv, Paper, uploadPaper } from "@/lib/api";

type StatusFilter = "all" | "ready" | "processing" | "failed";

function StatusBadge({ paper }: { paper: Paper }) {
  switch (paper.status) {
    case "ready":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          Siap Ditanya
        </span>
      );
    case "parsing":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
          Mengekstrak teks...
        </span>
      );
    case "embedding":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
          Membuat vektor...
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200">
          <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
          Gagal
        </span>
      );
    case "uploaded":
    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
          <Clock className="w-3.5 h-3.5 text-amber-600" />
          Diunggah
        </span>
      );
  }
}

export default function PapersPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();

  const [papers, setPapers] = useState<Paper[]>([]);
  const [isLoadingPapers, setIsLoadingPapers] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // arXiv import state
  const [arxivUrl, setArxivUrl] = useState("");
  const [isImportingArxiv, setIsImportingArxiv] = useState(false);
  const [arxivError, setArxivError] = useState<string | null>(null);

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  // Deletion modal & action error state
  const [paperToDelete, setPaperToDelete] = useState<Paper | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadPapers = useCallback(async (manual = false) => {
    if (manual) setIsRefreshing(true);
    try {
      const data = await getPapers();
      setPapers(data);
    } catch (err: unknown) {
      if (err instanceof Error) {
        console.error("Gagal memuat paper:", err.message);
      }
    } finally {
      setIsLoadingPapers(false);
      if (manual) setIsRefreshing(false);
    }
  }, []);

  // Redirect if not logged in and load papers asynchronously
  useEffect(() => {
    let isMounted = true;

    if (!authLoading && !user) {
      router.push("/login");
      return;
    }

    if (user) {
      getPapers()
        .then((data) => {
          if (isMounted) {
            setPapers(data);
            setIsLoadingPapers(false);
          }
        })
        .catch((err: unknown) => {
          if (isMounted) {
            console.error("Gagal memuat paper:", err);
            setIsLoadingPapers(false);
          }
        });
    }

    return () => {
      isMounted = false;
    };
  }, [authLoading, user, router]);

  // Polling for processing status updates
  useEffect(() => {
    const hasPending = papers.some((p) =>
      ["uploaded", "parsing", "embedding"].includes(p.status)
    );
    if (!hasPending) return;

    const interval = setInterval(() => {
      loadPapers();
    }, 4000);

    return () => clearInterval(interval);
  }, [papers, loadPapers]);

  // Close delete modal on Esc key
  useEffect(() => {
    if (!paperToDelete) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deletingId) {
        setPaperToDelete(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [paperToDelete, deletingId]);

  const counts = useMemo(() => {
    let ready = 0;
    let processing = 0;
    let failed = 0;
    for (const p of papers) {
      if (p.status === "ready") ready += 1;
      else if (p.status === "failed") failed += 1;
      else processing += 1;
    }
    return { total: papers.length, ready, processing, failed };
  }, [papers]);

  const filteredPapers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return papers.filter((p) => {
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "ready" && p.status === "ready") ||
        (statusFilter === "failed" && p.status === "failed") ||
        (statusFilter === "processing" &&
          ["uploaded", "parsing", "embedding"].includes(p.status));

      if (!matchesStatus) return false;
      if (!q) return true;

      const title = (p.title || "").toLowerCase();
      const sourceRef = (p.source_ref || "").toLowerCase();
      return title.includes(q) || sourceRef.includes(q);
    });
  }, [papers, searchQuery, statusFilter]);

  const handleFile = async (file: File) => {
    setUploadError(null);

    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setUploadError("Hanya file dengan ekstensi .pdf yang diperbolehkan.");
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      setUploadError("Ukuran file tidak boleh melebihi 20 MB.");
      return;
    }

    setIsUploading(true);
    try {
      await uploadPaper(file);
      await loadPapers();
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        setUploadError(err.message);
      } else {
        setUploadError("Gagal mengunggah file. Silakan coba lagi.");
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleArxivSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!arxivUrl.trim()) return;

    setIsImportingArxiv(true);
    setArxivError(null);
    try {
      await importFromArxiv(arxivUrl.trim());
      setArxivUrl("");
      await loadPapers();
    } catch (err: unknown) {
      if (err instanceof Error) {
        setArxivError(err.message);
      } else {
        setArxivError("Gagal mengimpor dari arXiv. Silakan coba lagi.");
      }
    } finally {
      setIsImportingArxiv(false);
    }
  };

  const confirmDeletePaper = async () => {
    if (!paperToDelete) return;
    const targetId = paperToDelete.id;
    setDeletingId(targetId);
    setActionError(null);
    try {
      await deletePaper(targetId);
      setPaperToDelete(null);
      await loadPapers();
    } catch (err: unknown) {
      setPaperToDelete(null);
      if (err instanceof Error) {
        setActionError(`Gagal menghapus paper: ${err.message}`);
      } else {
        setActionError("Gagal menghapus paper. Silakan coba lagi.");
      }
    } finally {
      setDeletingId(null);
    }
  };

  if (authLoading || (!user && authLoading)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-2 text-slate-500 text-sm font-medium">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
          <span>Memuat sesi...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between">
      <AppHeader activePage="papers" subtitle="Dashboard Paper" />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 flex-1 w-full space-y-8">
        {/* Global Action Error Banner */}
        {actionError && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-700 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="p-1 text-rose-500 hover:text-rose-800 rounded cursor-pointer"
              aria-label="Tutup pesan error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Upload & Import Options */}
        <section>
          <div className="mb-5">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Daftar Paper Ilmiah
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Unggah file PDF atau impor langsung dari arXiv untuk ditelaah dengan sitasi teks asli.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* 1. File Upload Dropzone */}
            <div className="flex flex-col">
              {uploadError && (
                <div className="mb-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{uploadError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUploadError(null)}
                    className="text-rose-500 hover:text-rose-800 p-0.5 cursor-pointer"
                    aria-label="Tutup error unggah"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div
                onDragEnter={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex-1 border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition flex flex-col items-center justify-center min-h-[188px] ${
                  dragActive
                    ? "border-indigo-500 bg-indigo-50/60"
                    : "border-slate-300 bg-white hover:border-indigo-300 hover:bg-slate-50/70"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleFile(e.target.files[0]);
                    }
                  }}
                />

                <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3">
                  <UploadCloud className="w-5 h-5" />
                </div>

                {isUploading ? (
                  <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Mengunggah file...</span>
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-semibold text-slate-700">
                      <span className="text-indigo-600 hover:underline">Unggah PDF</span> atau drag
                      &amp; drop
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      Format .pdf tervalidasi · Maksimal 20 MB
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* 2. arXiv Import Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between shadow-xs">
              <div>
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                    <Link2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Impor via arXiv</h2>
                    <p className="text-xs text-slate-500">
                      Masukkan link abstrak, PDF, atau arXiv ID
                    </p>
                  </div>
                </div>

                {arxivError && (
                  <div className="mb-3 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{arxivError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setArxivError(null)}
                      className="text-rose-500 hover:text-rose-800 p-0.5 cursor-pointer"
                      aria-label="Tutup error arXiv"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <form onSubmit={handleArxivSubmit} className="mt-3 space-y-3">
                <input
                  type="text"
                  value={arxivUrl}
                  onChange={(e) => setArxivUrl(e.target.value)}
                  placeholder="Contoh: 1706.03762 atau https://arxiv.org/abs/..."
                  disabled={isImportingArxiv}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 focus:bg-white transition"
                />
                <button
                  type="submit"
                  disabled={isImportingArxiv || !arxivUrl.trim()}
                  className="w-full py-2.5 px-4 text-xs sm:text-sm font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isImportingArxiv ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Mengunduh metadata &amp; PDF...</span>
                    </>
                  ) : (
                    <span>Impor Paper arXiv</span>
                  )}
                </button>
              </form>
            </div>
          </div>
        </section>

        {/* Papers List */}
        <section>
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            {/* Toolbar Header + Search + Status Filters */}
            <div className="px-5 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 className="font-bold text-slate-900 text-sm sm:text-base">
                    Riwayat Paper
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">
                    {counts.total}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => loadPapers(true)}
                  disabled={isRefreshing}
                  className="lg:hidden inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-indigo-600 px-2.5 py-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
                  <span>Segarkan</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                {/* Filter Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: "all", label: `Semua (${counts.total})` },
                      { key: "ready", label: `Siap (${counts.ready})` },
                      { key: "processing", label: `Diproses (${counts.processing})` },
                      { key: "failed", label: `Gagal (${counts.failed})` },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setStatusFilter(item.key)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                        statusFilter === item.key
                          ? "bg-indigo-600 text-white shadow-2xs"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Search Box */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari judul atau arXiv ID..."
                    className="w-full sm:w-56 pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => loadPapers(true)}
                  disabled={isRefreshing}
                  className="hidden lg:inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-indigo-600 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
                  <span>Segarkan</span>
                </button>
              </div>
            </div>

            {isLoadingPapers ? (
              <div className="divide-y divide-slate-100">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="p-5 flex items-center justify-between gap-4 animate-pulse">
                    <div className="flex items-center gap-3.5 flex-1">
                      <div className="w-10 h-10 rounded-xl bg-slate-200 shrink-0"></div>
                      <div className="space-y-2 flex-1 max-w-md">
                        <div className="h-4 bg-slate-200 rounded w-3/4"></div>
                        <div className="h-3 bg-slate-100 rounded w-1/2"></div>
                      </div>
                    </div>
                    <div className="h-7 w-24 bg-slate-200 rounded-full"></div>
                  </div>
                ))}
              </div>
            ) : papers.length === 0 ? (
              <div className="p-12 text-center">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                  <FileText className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-semibold text-slate-800">Belum ada paper</h3>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  Silakan unggah dokumen paper pertama Anda pada kotak di atas untuk memulai tanya
                  jawab.
                </p>
              </div>
            ) : filteredPapers.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700">
                  Tidak ada paper yang cocok
                </p>
                <p className="text-xs text-slate-500">
                  Coba ubah kata kunci pencarian atau pilih filter status &ldquo;Semua&rdquo;.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredPapers.map((p) => {
                  const displayTitle = p.title || p.source_ref || "Paper Tanpa Judul";
                  const isArxiv = p.source_type === "arxiv";
                  return (
                    <div
                      key={p.id}
                      className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/80 transition"
                    >
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                            isArxiv
                              ? "bg-indigo-50 text-indigo-600"
                              : "bg-rose-50 text-rose-600"
                          }`}
                          title={isArxiv ? "Impor arXiv" : "PDF Upload"}
                        >
                          {isArxiv ? (
                            <Globe className="w-5 h-5" />
                          ) : (
                            <FileText className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          {p.status === "ready" ? (
                            <Link
                              href={`/papers/${p.id}`}
                              className="text-sm font-bold text-slate-900 hover:text-indigo-600 transition-colors line-clamp-1"
                              title={displayTitle}
                            >
                              {displayTitle}
                            </Link>
                          ) : (
                            <h4
                              className="text-sm font-bold text-slate-900 line-clamp-1"
                              title={displayTitle}
                            >
                              {displayTitle}
                            </h4>
                          )}

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 mt-1">
                            <span>
                              {new Date(p.created_at).toLocaleDateString("id-ID", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                            <span>&bull;</span>
                            <span className="font-medium text-slate-600">
                              {isArxiv ? `arXiv: ${p.source_ref || "-"}` : "PDF Upload"}
                            </span>
                            {p.page_count && (
                              <>
                                <span>&bull;</span>
                                <span>{p.page_count} halaman</span>
                              </>
                            )}
                          </div>

                          {p.status === "failed" && p.error_message && (
                            <div className="mt-2 p-2 rounded-lg bg-rose-50 border border-rose-200/80 text-xs text-rose-700 flex items-start gap-1.5">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">{p.error_message}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                        <StatusBadge paper={p} />
                        {p.status === "ready" && (
                          <Link
                            href={`/papers/${p.id}`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 shadow-2xs transition"
                          >
                            <span>Buka Paper</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => setPaperToDelete(p)}
                          disabled={deletingId === p.id}
                          title="Hapus paper"
                          aria-label={`Hapus paper ${displayTitle}`}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition disabled:opacity-50 cursor-pointer"
                        >
                          {deletingId === p.id ? (
                            <Loader2 className="w-4 h-4 animate-spin text-rose-600" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 text-center text-xs text-slate-500">
          Telaah &copy; 2026 &mdash; Asisten Riset Paper Ilmiah dengan Sitasi Interaktif.
        </div>
      </footer>

      {/* Modal Konfirmasi Hapus Paper */}
      {paperToDelete && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingId) setPaperToDelete(null);
          }}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">Hapus Paper Permanen?</h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  Paper{" "}
                  <strong className="text-slate-900">
                    &ldquo;{paperToDelete.title || paperToDelete.source_ref || "Tanpa Judul"}&rdquo;
                  </strong>{" "}
                  beserta seluruh chunk teks, ringkasan, dan riwayat percakapannya akan dihapus.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setPaperToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition disabled:opacity-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={confirmDeletePaper}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 transition disabled:opacity-50 cursor-pointer"
              >
                {deletingId && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{deletingId ? "Menghapus..." : "Ya, Hapus Permanen"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
