# Telaah 🔍

> **Asisten Riset Cerdas untuk Paper Ilmiah**: Ajukan pertanyaan apa saja tentang paper Anda, dapatkan jawaban akurat berbasis konteks yang dilengkapi sitasi interaktif dan sorotan teks asli di PDF.

[![CI Status](https://github.com/DickyFerdy/telaah/actions/workflows/ci.yml/badge.svg)](https://github.com/DickyFerdy/telaah/actions)
![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Python](https://img.shields.io/badge/python-3.11%20%7C%203.12-blue)
![Next.js](https://img.shields.io/badge/next.js-16.4-black)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%20%2B%20pgvector-336791)

---

## 📌 Masalah yang Diselesaikan

Membaca dan membedah paper ilmiah berbahasa Inggris seringkali memakan waktu berjam-jam, terutama bagi akademisi, peneliti, dan mahasiswa. Penggunaan AI/LLM konvensional sering menimbulkan masalah:
1. **Halusinasi**: Model mengarang klaim angka atau kutipan yang tidak tercantum dalam paper.
2. **Sulit Diverifikasi**: Jawaban AI tidak menunjukkan di halaman atau kalimat mana klaim tersebut bersumber.
3. **Pencampuran Konteks**: Chunking teks biasa memotong teks secara kaku sehingga bagian *Abstrak*, *Metode*, dan *Daftar Pustaka* saling bercampur.

**Telaah** memecahkan masalah ini dengan pendekatan **Section-Aware Ingestion Pipeline**, **Hybrid Retrieval + Cross-Encoder Reranking**, dan **Interactive Citation Grounding**: setiap klaim jawaban wajib menyertakan nomor sitasi `[1]`, `[2]` yang dapat diklik untuk langsung melompat ke halaman PDF dan menyorot teks aslinya (*bounding box highlight*).

---

## ✨ Fitur Utama

- 📄 **Upload & Impor Fleksibel**: Unggah dokumen PDF lokal (validasi biner *magic bytes* `%PDF-`, batas 20 MB) atau impor langsung dari link/ID arXiv lengkap dengan metadata resmi (judul & daftar penulis).
- 🧩 **Parser & Bounding Box Presisi**: Menggunakan PyMuPDF untuk ekstraksi teks instan (>400 halaman/detik) sekaligus menyimpan koordinat piksel `(x0, y0, x1, y1)` per blok teks.
- 🏷️ **Deteksi Bagian Cerdas (*Section-Aware*)**: Heuristik regex IMRaD mengenali bagian *Abstract*, *Introduction*, *Methodology*, *Experiments/Results*, *Discussion*, hingga *References*.
- ✂️ **Chunking Sadar Bagian**: Teks tidak pernah dipotong melintasi batas bab; pemotongan terjadi secara alami per kalimat dengan batas token adaptif.
- 🔍 **Hybrid Retrieval + Reranking**: Menggabungkan pencarian semantik dense (`pgvector` HNSW 768-dimensi) dan pencarian kata kunci sparse (PostgreSQL `to_tsvector` English GIN) via **Reciprocal Rank Fusion (RRF)**, lalu diskor ulang menggunakan **Cross-Encoder Reranker**.
- 💬 **Streaming Chat dengan Sitasi Interaktif**: Jawaban dihasilkan secara streaming via Server-Sent Events (SSE). Klik sitasi `[1]` pada jawaban untuk langsung menggulir PDF dan menggambar sorotan kotak (*bounding box*) di posisi teks aslinya.
- 📋 **Structured Summary Cards**: Ekstraksi otomatis 7 elemen kunci paper ilmiah: *Research Question*, *Methodology*, *Dataset*, *Metrics*, *Results*, *Limitations*, dan *TL;DR*.
- 💡 **Penjelas Istilah Teks (*Explain Selection*)**: Sorot istilah teknis atau rumus apa pun pada viewer PDF untuk mendapatkan penjelasan kontekstual instan dari LLM.
- 🗂️ **Manajemen Sesi Obrolan**: Simpan riwayat percakapan dalam beberapa sesi obrolan mandiri per paper (*multi-session conversations*).
- 📊 **Dashboard Evaluasi Ilmiah (`/eval`)**: Evaluasi kualitas jawaban dan retrieval bawaan yang mengukur Token F1, ROUGE-L, Refusal Accuracy, Citation Recall, Latensi p50/p95, dan estimasi biaya per query.
- 🛡️ **Keamanan & Rate Limiting**: Proteksi multi-tenant penuh (tiap query difilter berdasarkan `user_id`), otentikasi JWT, validasi ekstensi/MIME/magic bytes, pembatasan ukuran payload, dan sliding-window rate limiting pada endpoint upload & chat.

---

## 🏗️ Arsitektur Sistem

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                         Frontend: Next.js 16 (App Router)                        │
│     Split-View Layout · PDF.js · Bounding Box Canvas · SSE Streaming Chat       │
└────────────────────────────────────────┬─────────────────────────────────────────┘
                                         │ REST API / SSE
┌────────────────────────────────────────▼─────────────────────────────────────────┐
│                          Backend: FastAPI (Python 3.11+)                         │
│                                                                                  │
│  ┌─────────────────────────── Ingestion Pipeline ─────────────────────────────┐  │
│  │ 1. Validator: Cek MIME application/pdf & Magic Bytes %PDF-                 │  │
│  │ 2. PyMuPDF Parser: Ekstrak teks, bacaan 2-kolom & bbox (x0, y0, x1, y1)    │  │
│  │ 3. Section Classifier: Deteksi IMRaD & hierarki heading                    │  │
│  │ 4. Section-Aware Chunker: Potong per kalimat + overlap & prefix konteks    │  │
│  │ 5. Batch Embedder: Gemini gemini-embedding-001 (768 dimensi)               │  │
│  └─────────────────────────────────────┬──────────────────────────────────────┘  │
│                                        │                                         │
│  ┌─────────────────────────── Retrieval & Generation ─────────────────────────┐  │
│  │ 1. Query Rewriter (query-rewrite-v1) & Query Embedder (RETRIEVAL_QUERY)    │  │
│  │ 2. Hybrid Search: Vector Cosine Similarity (pgvector) + BM25 (tsvector OR) │  │
│  │ 3. RRF (Reciprocal Rank Fusion): Gabungkan skor dense + sparse             │  │
│  │ 4. Reranker (rerank-v2): Skor ulang kandidat + penalti references          │  │
│  │ 5. Grounded Prompt & SSE Streamer: Gemini 3.5 Flash Lite                   │  │
│  └─────────────────────────────────────┬──────────────────────────────────────┘  │
└────────────────────────────────────────┼─────────────────────────────────────────┘
                                         │ Async SQLAlchemy + asyncpg
┌────────────────────────────────────────▼─────────────────────────────────────────┐
│                    PostgreSQL 16 + pgvector Database                             │
│                                                                                  │
│  • chunks.embedding : Vektor 768 dimensi (HNSW Cosine Distance Index)            │
│  • chunks.tsv       : to_tsvector('english') (PostgreSQL GIN Index)              │
│  • chunks.bbox      : JSONB koordinat kotak sorotan PDF                          │
│  • users, papers, conversations, messages, summaries : Multi-tenant isolated     │
└──────────────────────────────────────────────────────────────────────────────────┘
```

---

## 📊 Hasil Evaluasi & Benchmark Ilmiah

Berdasarkan pengujian live API Google AI Studio (`gemini-embedding-001` 768-dim & `gemini-3.5-flash-lite`) pada benchmark dataset ilmiah di [`eval/dataset.jsonl`](./eval/dataset.jsonl) (5 paper representatif: *Attention Is All You Need*, *BERT*, *LoRA*, *ResNet*, *Diffusion Models* dengan 30 pertanyaan acuan beranotasi sitasi), berikut perbandingan mode retrieval yang dicatat di [`EVAL.md`](./EVAL.md):

| Mode Retrieval | Token F1 | ROUGE-L | Refusal Acc (Anti-Halusinasi) | Citation Page Recall | Latency p50 | Latency p95 | Cost / Query |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Vector Saja** (Dense Cosine) | 61.41% | 57.30% | 100.00% | 93.33% | 3761.7 ms | 7454.9 ms | $0.000115 |
| **BM25 Saja** (PostgreSQL FTS) | **61.52%** | **57.79%** | 100.00% | 81.67% | **1904.3 ms** | **3431.7 ms** | **$0.000110** |
| **Hybrid RRF** (Dense + Sparse) | 53.48% | 49.72% | 100.00% | 93.33% | 2146.4 ms | 4968.2 ms | $0.000118 |
| **Hybrid + Reranker** *(Default)* | 60.58% | 56.96% | **100.00%** | **96.67%** | 2472.9 ms | 4414.7 ms | $0.000116 |

### Temuan Kunci:
1. **Cakupan Sitasi Tertinggi (*96.67% Citation Page Recall*)**: Mode *Hybrid + Reranking* mencapai **96.67%** Citation Recall (**100.00%** pada seluruh pertanyaan *factual*, *table_figure*, dan *reasoning*), unggul +3.3 poin dari Vector Saja dan +15.0 poin dari BM25 Saja.
2. **Nol Halusinasi (*100% Refusal Accuracy*)**: Pada pertanyaan yang sengaja dibuat tidak relevan atau tidak terdapat di paper, model secara konsisten menolak menjawab (*"Informasi tidak ditemukan dalam paper ini"*).
3. **Retrieval Sangat Cepat & Biaya Terjangkau**: Tahap retrieval lokal rata-rata hanya **3.7 ms** dengan latensi end-to-end p50 **2472.9 ms** (< 3 detik target MVP) dan biaya hanya **\$0.000116 / kueri** (~Rp 1,9 / kueri).

---

## 👤 Akun Demo & Data Sampel

Untuk mencoba langsung tanpa perlu mendaftar dari nol atau mengunduh paper manual, jalankan skrip seeding demo:

```bash
cd backend
python scripts/seed_demo.py
```

Skrip ini akan otomatis menyiapkan:
- **Email**: `demo@telaah.app`
- **Password**: `password123`
- **3 Paper Klasik Siap Tanya & Ringkas**:
  1. *Attention Is All You Need* (Vaswani et al., 2017)
  2. *BERT: Pre-training of Deep Bidirectional Transformers* (Devlin et al., 2018)
  3. *LoRA: Low-Rank Adaptation of Large Language Models* (Hu et al., 2021)

---

## 🛠️ Tech Stack

- **Frontend**: Next.js 16 (App Router), TypeScript (Strict Mode), Tailwind CSS, PDF.js (`pdfjs-dist`), Lucide React.
- **Backend**: FastAPI 0.115, Pydantic v2, PyMuPDF (Fitz), SQLAlchemy 2.0 (Async), Alembic, HTTPX.
- **Database**: PostgreSQL 16 dengan ekstensi `pgvector` & Full-Text Search GIN.
- **AI & Reranker**: Google AI Studio Gemini API (`gemini-embedding-001` 768-dim & `gemini-3.5-flash-lite`, mendukung opsi `vertex_ai`), Contextual Query Rewriting (`query-rewrite-v1`), dan Reranker (`rerank-v2`).
- **Evaluasi & Pengujian**: Custom evaluation suite (`eval/run_comparison.py`), Pytest Asyncio, Ruff.

---

## 🚀 Panduan Menjalankan Secara Lokal

### Prasyarat
- [Docker Desktop](https://www.docker.com/) (untuk PostgreSQL + pgvector)
- [Python 3.11+](https://www.python.org/)
- [Node.js 24+](https://nodejs.org/)

### 1. Klon Repositori & Persiapan Environment
```bash
git clone https://github.com/DickyFerdy/telaah.git
cd telaah

# Salin berkas konfigurasi environment
cp .env.example .env
```
> Pastikan mengisi `GEMINI_API_KEY` di berkas `.env` jika ingin menggunakan model live Gemini.

### 2. Jalankan Database (Docker)
```bash
docker compose up -d
```
Container `telaah-db` akan aktif di port `localhost:5432` dengan ekstensi pgvector terinisialisasi.

### 3. Jalankan Backend (FastAPI)
```bash
cd backend

# Buat virtual environment & install dependensi
python -m venv .venv
# Windows:
.\.venv\Scripts\activate
# Linux/macOS:
source .venv/bin/activate

pip install -r requirements.txt

# Jalankan migrasi database
alembic upgrade head

# (Opsional) Seeding akun demo & paper contoh
python scripts/seed_demo.py

# Jalankan server API
uvicorn app.main:app --reload --port 8000
```
Swagger UI interaktif dapat diakses di: [http://localhost:8000/docs](http://localhost:8000/docs)

### 4. Jalankan Frontend (Next.js)
Buka terminal baru di direktori root:
```bash
cd frontend
npm install
npm run dev
```
Aplikasi web siap digunakan di: [http://localhost:3000](http://localhost:3000)
- Login demo: `demo@telaah.app` / `password123`
- Dashboard Evaluasi Ilmiah: [http://localhost:3000/eval](http://localhost:3000/eval)

---

## 🧪 Menjalankan Pengujian & Evaluasi

### 1. Pengujian & Linting Backend
```bash
cd backend
python -m ruff check .
python -m pytest -v
```

### 2. Linting & Build Frontend
```bash
cd frontend
npm run lint
npm run build
```

### 3. Menjalankan Pipeline Benchmark Evaluasi & Re-embed
```bash
# Jalankan komparasi 4 strategi retrieval (live API sesuai .env)
python eval/run_comparison.py

# (Opsional) Re-embed seluruh chunk paper lokal jika mengganti model/provider embedding
python backend/scripts/reembed_chunks.py
```

---

## 🗺️ Roadmap Pengembangan

- [x] **Fase 0: Setup dasar** (Next.js, FastAPI, PostgreSQL + pgvector Docker, Alembic, CI/CD).
- [x] **Fase 1: Auth & Paper Management** (JWT auth, upload PDF magic bytes, import arXiv API, isolasi multi-tenant).
- [x] **Fase 2: Ingestion Pipeline** (PyMuPDF parser, IMRaD section detection, sentence chunking, Gemini embeddings, PostgreSQL GIN full-text index).
- [x] **Fase 3: Retrieval & Chat MVP** (Hybrid search RRF, reranking, SSE streaming chat, sitasi interaktif `[1]` dengan sorotan bounding box PDF, multi-session chat).
- [x] **Fase 4: Fitur Ekstraksi & Pendukung** (Structured summary cards 7 elemen ilmiah, seleksi teks "jelaskan istilah").
- [x] **Fase 5: Evaluasi & Benchmark** (Dataset 5 paper & 30 Q&A, skrip evaluasi otomatis, perbandingan 4 mode retrieval di `EVAL.md`, dashboard visual `/eval`).
- [x] **Fase 6: Hardening & Finalisasi** (Sliding-window rate limiter, security audit & input sanitization, akun demo + seed script, README akhir).
- [x] **Fase 7: Perbaikan Kualitas RAG & Integrasi Live API** (Google AI Studio `gemini-embedding-001` & `gemini-3.5-flash-lite`, Contextual Query Rewriting, BM25 lintas bahasa ID–EN, reading order 2-kolom + sentence overlap, pelacakan token/latensi, benchmark live API).
- [x] **Fase 8: Penyempurnaan UI/UX & Konsistensi Desain** (Light mode akademik Indigo–Slate terpadu, `lucide-react`, `AppHeader`, renderer Markdown+sitasi, switcher PDF/Asisten responsif mobile, sinkronisasi dashboard `/eval` dengan data live).
- [ ] **Deploy Production** *(Opsional / Fase Berikutnya)*: Deploy backend + pgvector di Railway/Fly.io dan frontend di Vercel.

---

## 📄 Lisensi & Kontribusi

Dilisensikan di bawah [MIT License](./LICENSE). Kontribusi dan saran perbaikan sangat dipersilakan melalui Pull Request atau Issue.
