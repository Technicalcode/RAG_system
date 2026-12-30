from io import BytesIO
from pypdf import PdfReader


def extract_and_chunk_pdf(file_bytes: bytes, chunk_size: int = 800, overlap: int = 150) -> tuple[int, list[dict]]:
    """
    Extract text page-by-page from PDF bytes and split it into chunks
    of `chunk_size` characters with `overlap` characters, keeping page_number.
    """
    reader = PdfReader(BytesIO(file_bytes))
    total_pages = len(reader.pages)
    chunks = []
    step = chunk_size - overlap

    for page_index, page in enumerate(reader.pages):
        page_number = page_index + 1
        text = (page.extract_text() or "").strip()
        if not text:
            continue

        start = 0
        while start < len(text):
            chunk_text = text[start : start + chunk_size].strip()
            if chunk_text:
                chunks.append({
                    "page_number": page_number,
                    "text": chunk_text,
                })
            if start + chunk_size >= len(text):
                break
            start += step

    return total_pages, chunks