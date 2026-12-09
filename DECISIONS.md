# DECISIONS.md

Catatan keputusan desain. Tambahkan entri baru di bawah setiap kali memilih antara beberapa opsi. Isi hasil uji dengan angka, karena ini bahan utama saat wawancara.

## Format entri

```
## D-XXX: Judul keputusan
- Tanggal:
- Status: diusulkan | diterima | diganti oleh D-YYY
- Konteks: masalah apa yang diselesaikan
- Opsi: A, B, C
- Keputusan: pilihan + alasan
- Bukti: hasil uji / angka
- Konsekuensi: trade-off yang diterima
```

---

## D-001: Backend dengan FastAPI (Python)
- Tanggal: 2026-11-06
- Status: diterima
- Konteks: butuh ekosistem parsing PDF, embedding, dan evaluasi yang matang.
- Opsi: FastAPI (Python), Next.js API routes (TypeScript penuh)
- Keputusan: FastAPI, karena pustaka PDF dan AI paling lengkap di Python.
- Konsekuensi: dua bahasa dalam satu repo (Python + TypeScript).

## D-002: MVP fokus pada satu paper
- Tanggal: 2026-11-06
- Status: diterima
- Konteks: scope harus kecil agar proyek benar-benar selesai dan dalam.
- Keputusan: multi-paper ditunda ke fase berikutnya.
- Konsekuensi: skema database sudah dibuat per paper, tetap bisa diperluas ke koleksi.

## D-003: Parser PDF
- Tanggal: 2026-11-19
- Status: diterima
- Konteks: Telaah membutuhkan ekstraksi teks paper ilmiah dengan hierarki bagian (section) dan koordinat bounding box (`bbox`) presisi per blok/kata untuk fitur penyorotan kutipan di PDF viewer. Parser harus dapat berjalan cepat dan andal pada container tanpa GPU.
- Opsi:
  1. **PyMuPDF (`pymupdf`)**: C-library MuPDF wrapper, ekstraksi teks & bounding box asli dari format PDF.
  2. **GROBID**: Parser Java berbasis CRF (Conditional Random Fields) khusus untuk struktur dokumen ilmiah dan TEI-XML.
  3. **Marker**: Pipeline Python berbasis model Deep Learning (Surya OCR, layout detection, LaTeX math conversion).
- Perbandingan Teknis:

| Metrik / Fitur | PyMuPDF (Dipilih) | GROBID | Marker |
| :--- | :--- | :--- | :--- |
| **Kecepatan** | **Sangat Cepat** (~2.5 ms/halaman, >400 hal/detik) | Sedang (~500–1200 ms/halaman) | Lambat (~1500–4000 ms/halaman) |
| **Kebutuhan Resource** | Sangat Ringan (RAM <50 MB, pure CPU) | Berat (Java JVM, RAM 2–4 GB) | Sangat Berat (PyTorch, VRAM GPU / RAM >4 GB) |
| **Ekstraksi BBox** | **Asli & Presisi** (`x0, y0, x1, y1`) | Parsial (koordinat via TEI XML koordinat) | Sulit (menghasilkan Markdown/LaTeX tanpa bbox langsung) |
| **Persamaan Matematika** | Teks biasa / simbol unicode | LaTeX parsial | Sangat baik (LaTeX penuh) |
| **Deployment** | Sederhana (`pip install pymupdf`) | Rumit (container Java terpisah) | Rumit (download model weights multi-GB) |

- Keputusan: Menggunakan **PyMuPDF** untuk MVP. PyMuPDF memberikan koordinat bounding box yang 100% presisi dan instan, serta tidak memerlukan resource berat sehingga sangat ramah untuk hosting gratis/hemat biaya (Railway/Fly.io/Vercel).
- Konsekuensi: Rumus matematika kompleks diekstrak sebagai teks simbol biasa (bukan format LaTeX murni), dan parsing tabel multi-kolom yang rumit memerlukan heuristik berbasis posisi layout blok. Jika di masa depan akurasi formula ilmiah menjadi prioritas utama, GROBID/Marker dapat diadopsi sebagai *microservice parser* terpisah.

## D-004: Strategi chunking
- Tanggal: 2026-12-09
- Status: diterima
- Konteks: Implementasi awal `chunker.py` memakai *section-aware chunking* tanpa overlap antar chunk, `clean_text()` di `parser.py` belum dipanggil sehingga tidak melakukan dehyphenation maupun penanganan urutan baca PDF 2 kolom, teks chunk belum menyertakan prefix konteks dokumen saat di-embed, dan section `references` ikut bersaing dengan bobot setara di retrieval.
- Opsi:
  - A: Section-aware tanpa overlap (implementasi awal).
  - B: Section-aware + sliding sentence overlap (1 kalimat) + contextual embedding prefix `[Title | Section]` + dehyphenation & urutan baca 2 kolom + penalti skor section `references`.
- Keputusan: Opsi B untuk menjaga keutuhan konteks di batas potongan chunk dan mencegah noise daftar pustaka mencuri slot `top_k`.
- Bukti: Pada benchmark live `EVAL.md` (2026-12-09), *Citation Page Recall* mencapai **96.67%** keseluruhan dan **100.00%** pada seluruh pertanyaan *factual*, *table_figure*, serta *reasoning*.
- Konsekuensi: sedikit menambah jumlah token per chunk akibat overlap 1 kalimat serta memerlukan proses ulang ingest/re-embed untuk paper lama (`backend/scripts/reembed_chunks.py`).

## D-005: Model embedding
- Tanggal: 2026-12-09
- Status: diterima
- Konteks: pertanyaan berbahasa Indonesia terhadap paper berbahasa Inggris (retrieval lintas bahasa), tanpa GPU di deployment, biaya harus rendah. Selain itu, model awal `text-embedding-004` sudah *deprecated/shut down*, dan fallback sintetis sebelumnya menghasilkan vektor sinus berbasis hash SHA-256 tanpa makna semantik. Google AI Studio (`generativelanguage.googleapis.com`) kini juga menerbitkan API key berawalan `AQ.` (selain `AIza...`) yang berjalan di tier gratis tanpa billing Google Cloud.
- Opsi: **`gemini-embedding-001`** (dimensi 768 via `outputDimensionality`, mendukung lintas bahasa Indonesia–Inggris), **`gemini-embedding-2`** (kandidat multimodal di masa depan), BGE-M3 (self-host), OpenAI `text-embedding-3-large`.
- Keputusan: Migrasi ke **`gemini-embedding-001`** (dimensi 768, endpoint `:batchEmbedContents`) dengan default provider **`ai_studio`** (`generativelanguage.googleapis.com/v1beta/models`), sambil tetap mendukung **`vertex_ai`** (`aiplatform.googleapis.com`, endpoint `:predict`) secara opsional lewat konfigurasi `.env`.
- Bukti: Uji live pada 30 pertanyaan Bahasa Indonesia terhadap 5 paper Bahasa Inggris (`EVAL.md`) menunjukkan mode *Vektor Saja* mencapai **93.33% Citation Page Recall** dan *Hybrid + Reranking* mencapai **96.67% Citation Page Recall** dengan **100% Refusal Accuracy**.
- Konsekuensi: terikat rate limit tier gratis (perlu batching dan exponential backoff); paper lama yang sempat memakai vektor sintetis di-re-embed melalui `backend/scripts/reembed_chunks.py`.

## D-006: Hybrid search dan reranking
- Tanggal: 2026-11-19
- Status: diterima
- Konteks: Retrieval untuk paper ilmiah memerlukan penemuan istilah teknis/angka presisi (seperti akronim metode, skor metrik BLEU, hyperparameter) sekaligus kemampuan semantik untuk menangkap parafrasa pertanyaan konseptual.
- Opsi:
  1. Dense Vector Saja (pgvector cosine similarity)
  2. Sparse Keyword Saja (PostgreSQL full-text search ts_rank)
  3. Hybrid (Dense + Sparse digabung dengan Reciprocal Rank Fusion)
  4. Hybrid + Reranking (Cross-Encoder Reranker pada kandidat RRF)
- Keputusan: Mengadopsi **Hybrid + Cross-Encoder Reranking**. RRF menggabungkan kandidat terbaik dari vektor dan kata kunci, lalu model reranker menyusun ulang 5-8 chunk terbaik ke prompt LLM.
- Bukti Kuantitatif (Evaluasi Live 30 Pertanyaan Uji pada 5 Paper Ilmiah di `EVAL.md`, 2026-12-09):

| Konfigurasi | Akurasi (F1) | ROUGE-L | Sitasi (Page Recall) | Penolakan Benar | p50 Latency | Biaya / Query |
|---|---|---|---|---|---|---|
| **Vektor Saja (Dense)** | 61.41% | 57.30% | 93.33% | 100.00% | 3761.7 ms | $0.000115 |
| **Kata Kunci Saja (BM25)** | **61.52%** | **57.79%** | 81.67% | 100.00% | **1904.3 ms** | **$0.000110** |
| **Vektor + BM25 (RRF)** | 53.48% | 49.72% | 93.33% | 100.00% | 2146.4 ms | $0.000118 |
| **Hybrid + Reranking (Telaah)** | 60.58% | 56.96% | **96.67%** | **100.00%** | 2472.9 ms | $0.000116 |

- Analisis Bukti: Hybrid + Reranking mencapai *Citation Page Recall* tertinggi sebesar **96.67%** (**100.00%** pada seluruh pertanyaan *factual*, *table_figure*, dan *reasoning*) serta **100.00% Refusal Accuracy** dengan biaya rata-rata ekonomis (\$0.000116 / kueri).
- Konsekuensi: Memerlukan dua indeks di PostgreSQL (`hnsw` untuk pgvector dan `gin` untuk `tsvector`), serta pemanggilan tahap reranking sebelum konteks dikirim ke LLM.

## D-007: Model generasi (Gemini)
- Tanggal: 2026-12-09
- Status: diterima
- Konteks: jawaban harus patuh pada konteks, menyertakan sitasi `[n]`, dan menolak saat info tidak ada. Model `gemini-1.5-flash` yang sebelumnya di-hardcode di `client.py` dan `reranker.py` sudah *deprecated/retired* (HTTP 404), dan `gemini-2.5-flash` juga tidak lagi tersedia untuk pengguna baru di Google AI Studio (HTTP 404). Sementara itu, endpoint Google AI Studio kini menerima API key baru berawalan `AQ.` (selain `AIza...`) di tier gratis tanpa billing Google Cloud, sedangkan Vertex AI (`aiplatform.googleapis.com`) mewajibkan billing aktif pada project Google Cloud.
- Opsi integrasi:
  - A: `httpx` langsung ke REST endpoint (`generativelanguage.googleapis.com` untuk `ai_studio` atau `aiplatform.googleapis.com` untuk `vertex_ai`) dengan header `x-goog-api-key` (tanpa menambah dependensi baru).
  - B: SDK resmi `google-genai` (memerlukan persetujuan penambahan dependensi sesuai `AGENTS.md`).
- Keputusan: Gunakan **`ai_studio`** (`generativelanguage.googleapis.com/v1beta/models`) sebagai provider default dengan model aktif **`gemini-3.5-flash-lite`** untuk chat & reranking (dikonfigurasi lewat `.env`), sambil tetap mempertahankan dukungan opsional **`vertex_ai`** untuk Google Cloud Enterprise/ber-billing, ditambah retry *exponential backoff* pada HTTP 429/5xx.
- Bukti: Benchmark live 30 pertanyaan di `EVAL.md` menghasilkan **96.67% Citation Page Recall**, **100.00% Refusal Accuracy**, p50 latency **2472.9 ms**, dan biaya **\$0.000116 / kueri**.
- Konsekuensi: prompt perlu diuji ulang jika model diganti di masa depan.

## D-008: Query Rewriting, Pencarian Lintas Bahasa, dan Perluasan Konteks Reranker
- Tanggal: 2026-12-09
- Status: diterima
- Konteks: Beberapa penyebab langsung melesetnya hasil retrieval di implementasi awal:
  1. `plainto_tsquery("english", ...)` memakai operator `AND` ketat sehingga pertanyaan berbahasa Indonesia pada paper berbahasa Inggris sering mengembalikan 0 hasil keyword.
  2. Pertanyaan lanjutan (*follow-up*) tidak membawa riwayat percakapan saat retrieval, dan `chat.py` menduplikasi pesan user terakhir di blok riwayat prompt.
  3. `reranker.py` memotong cuplikan chunk hanya 300 karakter pertama (dari total 1200–1800 karakter) dan `top_k=5` terlalu sempit untuk pertanyaan sintesis.
- Opsi:
  - A: Pertahankan query mentah dan potongan reranker 300 karakter.
  - B: Tambahkan tahap *Contextual Query Rewriting* (resolusi *follow-up* + ekstraksi keyword teknis Inggris), ubah query keyword menjadi berbasis `OR`/keyword terfilter, kecualikan pesan user aktif dari blok riwayat, perluas snippet reranker menjadi ~1200 karakter + metadata section/halaman, naikkan `top_k` default ke 8, dan beri penalti untuk section `references`.
- Keputusan: Opsi B.
- Bukti: Terverifikasi di benchmark live `EVAL.md`: *BM25 Saja* pada kueri Indonesia–Inggris mencapai **81.67% Citation Recall**, dan *Hybrid + Reranking* mencapai **96.67% Citation Recall** (**100%** pada kategori *factual*, *table_figure*, dan *reasoning*).
- Konsekuensi: menambah 1 panggilan ringan `query-rewrite-v1` per pertanyaan sebelum retrieval, dengan total p50 latency tetap di bawah 2.5 detik.

## D-009: Kebijakan Fallback Sintetis & Konfigurasi Environment
- Tanggal: 2026-12-07
- Status: diterima
- Konteks: `env_file=".env"` relatif gagal terbaca saat backend dijalankan dari direktori `backend/`, dan kondisi `if not api_key or api_key.startswith("AQ.")` membuat mode `development` diam-diam mengembalikan jawaban *hardcoded* serta embedding sintetis tanpa memberi sinyal error ke pengguna.
- Opsi:
  - A: Fallback diam-diam saat API key kosong atau tidak dikenali.
  - B: Flag opsional `ALLOW_OFFLINE_FALLBACK` di `.env`.
  - C: Batasi fallback sintetis khusus `ENVIRONMENT=testing` saja + tampilkan error API yang eksplisit di UI pada mode `development`/`production` + resolve path `.env` secara absolut ke root repo.
- Keputusan: Opsi C (dikonfirmasi pengguna pada 2026-12-07).
- Bukti: audit langsung `backend/app/core/config.py`, `client.py`, `embedder.py`, dan `reranker.py`.
- Konsekuensi: kegagalan autentikasi, model, atau kuota langsung terlihat jelas saat pengujian manual di UI, sementara suite `pytest` tetap berjalan cepat dan offline dengan `ENVIRONMENT=testing`.

## D-010: Sistem Desain UI Light-Mode, lucide-react, dan Renderer Markdown+Sitasi Ringan
- Tanggal: 2026-12-09
- Status: diterima
- Konteks: Halaman frontend sebelumnya memiliki beberapa inkonsistensi visual: konflik `@media (prefers-color-scheme: dark)` di `globals.css` dengan komponen terang, warna aksen terpecah antara `blue-600` dan `indigo-600`, ikon campuran SVG inline dan emoji mentah, panel PDF yang tersembunyi total di layar `< md`, serta jawaban LLM yang menampilkan sintaks Markdown mentah (`**bold**`, bullet list).
- Opsi:
  - A: Mempertahankan SVG inline kustom dan teks polos tanpa library ikon.
  - B: Menetapkan palet light-mode akademik Indigo–Slate yang seragam (`color-scheme: light`), menambahkan `lucide-react` untuk ikonografi konsisten, membuat komponen bersama `AppHeader` dan `MessageContent` (renderer Markdown + sitasi `[n]` aman tanpa `dangerouslySetInnerHTML`), serta menambahkan switcher PDF/Asisten di layar kecil.
- Keputusan: Opsi B (disetujui pengguna pada 2026-12-09, termasuk penambahan `lucide-react`, tema light-mode saja, dan tombol bantu isi akun demo di `/login`).
- Konsekuensi: Menambah satu dependensi UI ringan (`lucide-react`), namun menjaga ukuran bundle tetap kecil dan seluruh tampilan antar halaman seragam serta responsif di desktop maupun mobile.
