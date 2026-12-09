"use client";

import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  CheckCircle2,
  FileSearch,
  FileSpreadsheet,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { useAuth } from "@/contexts/AuthContext";

export default function Home() {
  const { user, isLoading } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between">
      <AppHeader activePage="home" />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 flex-1 w-full">
        {/* Hero 2 Kolom */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-xs font-semibold text-indigo-700">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Asisten Riset Berbasis Sitasi Terverifikasi</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 leading-tight">
              Pahami Paper Ilmiah Lebih Cepat dan Tervalidasi.
            </h1>

            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
              Ajukan pertanyaan tentang paper ilmiah (PDF atau link arXiv) dan dapatkan jawaban
              berbasis teks asli yang dilengkapi sitasi interaktif langsung ke halaman dokumen.
            </p>

            <div className="flex flex-wrap gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Sitasi Berbasis Teks Asli
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                <ShieldCheck className="w-3.5 h-3.5" />
                Anti-Halusinasi (Strict Grounding)
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Ringkasan Terstruktur Otomatis
              </span>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              {!isLoading && user ? (
                <Link
                  href="/papers"
                  className="inline-flex items-center justify-center px-6 py-3 text-sm sm:text-base font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 shadow-sm transition gap-2"
                >
                  <span>Buka Dashboard Paper</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              ) : (
                <Link
                  href="/register"
                  className="inline-flex items-center justify-center px-6 py-3 text-sm sm:text-base font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 shadow-sm transition gap-2"
                >
                  <span>Mulai Sekarang &mdash; Gratis</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              )}

              <Link
                href="/eval"
                className="inline-flex items-center justify-center px-5 py-3 text-sm sm:text-base font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 transition gap-2"
              >
                <BarChart3 className="w-4 h-4 text-indigo-600" />
                <span>Lihat Hasil Evaluasi</span>
              </Link>
            </div>
          </div>

          {/* Pratinjau Interaktif Ilustrasi Sitasi */}
          <div className="lg:col-span-5">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-lg overflow-hidden">
              <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <BookOpenCheck className="w-4 h-4 text-indigo-300 shrink-0" />
                  <span className="text-xs font-semibold truncate">
                    Attention Is All You Need (arXiv:1706.03762)
                  </span>
                </div>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 shrink-0">
                  Terverifikasi
                </span>
              </div>

              <div className="p-5 space-y-4">
                <div className="flex justify-end">
                  <div className="bg-indigo-600 text-white text-xs px-3.5 py-2 rounded-2xl rounded-tr-none max-w-[85%] shadow-xs">
                    Berapa jumlah layer encoder dan decoder pada arsitektur Transformer?
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-2xl rounded-tl-none p-3.5 space-y-2.5">
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    Arsitektur Transformer menggunakan tumpukan{" "}
                    <strong className="font-semibold text-slate-900">N = 6 layer identik</strong>{" "}
                    pada bagian encoder maupun decoder{" "}
                    <span className="inline-flex items-center px-1.5 py-0.5 text-[11px] font-bold rounded bg-indigo-100 text-indigo-700 border border-indigo-300">
                      [1]
                    </span>
                    .
                  </p>

                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-1">
                    <div className="font-bold text-amber-800 flex items-center justify-between">
                      <span>Sorotan PDF · Sitasi [1]</span>
                      <span>Section: Architecture · Hal. 3</span>
                    </div>
                    <p className="italic text-amber-900/90 line-clamp-2">
                      &ldquo;The encoder is composed of a stack of N = 6 identical layers. Each
                      layer has two sub-layers...&rdquo;
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                  <span className="text-emerald-700">96.7% Citation Recall</span>
                  <span className="text-slate-300">&bull;</span>
                  <span className="text-indigo-700">100% Anti-Halusinasi</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 3 Kartu Alur Kerja */}
        <div className="mt-16 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 bg-white rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-shadow">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-4">
              <UploadCloud className="w-5 h-5" />
            </div>
            <h2 className="font-bold text-slate-900 text-base">1. Unggah Paper</h2>
            <p className="mt-2 text-sm text-slate-500 leading-relaxed">
              Unggah file PDF (maks. 20 MB) atau tempelkan link/ID arXiv untuk diekstrak per bagian
              secara asinkron.
            </p>
          </div>

          <div className="p-6 bg-white rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-shadow">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-4">
              <MessageSquareText className="w-5 h-5" />
            </div>
            <h2 className="font-bold text-slate-900 text-base">2. Tanya &amp; Streaming</h2>
            <p className="mt-2 text-sm text-slate-500 leading-relaxed">
              Ajukan pertanyaan dalam Bahasa Indonesia atau Inggris dan dapatkan jawaban mengalir
              dengan sitasi bernomor [1], [2].
            </p>
          </div>

          <div className="p-6 bg-white rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-shadow">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-4">
              <FileSearch className="w-5 h-5" />
            </div>
            <h2 className="font-bold text-slate-900 text-base">3. Sorot PDF &amp; Verifikasi</h2>
            <p className="mt-2 text-sm text-slate-500 leading-relaxed">
              Klik tanda sitasi untuk melompat langsung ke halaman dan menyorot posisi kalimat
              sumber di penampil PDF.
            </p>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            Telaah &copy; 2026 &mdash; Dibangun dengan Next.js, FastAPI, PostgreSQL + pgvector, dan
            Gemini.
          </span>
          <div className="flex items-center gap-4">
            <Link href="/eval" className="hover:text-indigo-600 transition-colors">
              Evaluasi Ilmiah
            </Link>
            <Link href="/papers" className="hover:text-indigo-600 transition-colors">
              Dashboard Paper
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
