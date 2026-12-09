import re
from dataclasses import dataclass
from pathlib import Path

import pymupdf


@dataclass
class TextBlock:
    text: str
    bbox: tuple[float, float, float, float]  # (x0, y0, x1, y1)
    block_no: int


@dataclass
class PageData:
    page_number: int  # 1-indexed
    width: float
    height: float
    blocks: list[TextBlock]
    text: str


@dataclass
class ParsedDocument:
    total_pages: int
    pages: list[PageData]


def clean_text(text: str) -> str:
    """
    Membersihkan spasi horizontal berlebih dan menyambung kata yang terputus
    tanda hubung di ujung baris (dehyphenation, mis. "trans-\\nformer" -> "transformer").
    """
    dehyphenated = re.sub(r"([A-Za-z])-\s*\n\s*([a-z])", r"\1\2", text)
    lines = dehyphenated.splitlines()
    cleaned_lines = [re.sub(r"[ \t]+", " ", line).strip() for line in lines]
    return "\n".join(line for line in cleaned_lines if line)


def sort_blocks_reading_order(
    blocks: list[TextBlock],
    page_width: float,
) -> list[TextBlock]:
    """
    Mengurutkan blok teks sesuai urutan baca alami (mendukung layout 1 kolom & 2 kolom).

    Untuk halaman 2 kolom, blok yang melintasi tengah halaman (judul/abstrak/tabel lebar)
    berfungsi sebagai pembatas pita vertikal: setiap pita membaca seluruh kolom kiri
    terlebih dahulu dari atas ke bawah, baru kemudian seluruh kolom kanan.
    Koordinat `bbox` asli tetap dipertahankan utuh untuk sorotan PDF.
    """
    if len(blocks) <= 1 or page_width <= 0:
        return list(blocks)

    mid_x = page_width / 2.0
    left_blocks: list[TextBlock] = []
    right_blocks: list[TextBlock] = []
    full_blocks: list[TextBlock] = []

    for b in blocks:
        x0, _y0, x1, _y1 = b.bbox
        if x1 <= mid_x * 1.05:
            left_blocks.append(b)
        elif x0 >= mid_x * 0.95:
            right_blocks.append(b)
        else:
            full_blocks.append(b)

    # Jika hanya 1 kolom (tidak ada campuran kiri & kanan), urutkan biasa top-to-bottom
    if not left_blocks or not right_blocks:
        return sorted(blocks, key=lambda b: (round(b.bbox[1], 1), round(b.bbox[0], 1)))

    left_sorted = sorted(
        left_blocks, key=lambda b: (round(b.bbox[1], 1), round(b.bbox[0], 1))
    )
    right_sorted = sorted(
        right_blocks, key=lambda b: (round(b.bbox[1], 1), round(b.bbox[0], 1))
    )
    full_sorted = sorted(
        full_blocks, key=lambda b: (round(b.bbox[1], 1), round(b.bbox[0], 1))
    )

    ordered: list[TextBlock] = []
    left_idx = 0
    right_idx = 0

    for full_b in full_sorted:
        band_y = full_b.bbox[1]
        while left_idx < len(left_sorted) and left_sorted[left_idx].bbox[1] < band_y:
            ordered.append(left_sorted[left_idx])
            left_idx += 1
        while right_idx < len(right_sorted) and right_sorted[right_idx].bbox[1] < band_y:
            ordered.append(right_sorted[right_idx])
            right_idx += 1
        ordered.append(full_b)

    ordered.extend(left_sorted[left_idx:])
    ordered.extend(right_sorted[right_idx:])
    return ordered


def parse_pdf(file_path: str | Path) -> ParsedDocument:
    """
    Ekstrak teks bersih dan bounding box per halaman dari file PDF menggunakan PyMuPDF.

    Menghasilkan `ParsedDocument` yang berisi daftar halaman, ukuran halaman,
    blok-blok teks terurut sesuai urutan baca dengan koordinatnya, serta teks gabungan per halaman.
    """
    path_obj = Path(file_path)
    if not path_obj.exists():
        raise FileNotFoundError(f"File PDF tidak ditemukan: {file_path}")

    try:
        doc = pymupdf.open(str(path_obj))
    except Exception as exc:
        raise ValueError(f"Gagal membuka dokumen PDF: {exc!s}") from exc

    pages: list[PageData] = []

    for page_idx in range(len(doc)):
        page = doc[page_idx]
        rect = page.rect
        width = float(rect.width)
        height = float(rect.height)

        # page.get_text("blocks") returns tuples:
        # (x0, y0, x1, y1, "text", block_no, block_type)
        # block_type == 0 untuk teks, 1 untuk gambar
        raw_blocks = page.get_text("blocks")
        text_blocks: list[TextBlock] = []

        for b in raw_blocks:
            if len(b) >= 7 and b[6] == 0:  # Text block
                block_text = clean_text(str(b[4]))
                if block_text:
                    bbox = (float(b[0]), float(b[1]), float(b[2]), float(b[3]))
                    text_blocks.append(
                        TextBlock(
                            text=block_text,
                            bbox=bbox,
                            block_no=int(b[5]),
                        )
                    )

        ordered_blocks = sort_blocks_reading_order(text_blocks, width)
        full_page_text = "\n\n".join(tb.text for tb in ordered_blocks)
        pages.append(
            PageData(
                page_number=page_idx + 1,
                width=width,
                height=height,
                blocks=ordered_blocks,
                text=full_page_text,
            )
        )

    doc.close()

    return ParsedDocument(
        total_pages=len(pages),
        pages=pages,
    )
