import csv
import re
from io import BytesIO, StringIO
from urllib.parse import parse_qs, urlparse

import httpx
from bs4 import BeautifulSoup
from docx import Document
from google.genai import types
from openpyxl import load_workbook
from pptx import Presentation
from pypdf import PdfReader

from rag_utils import GENERATION_MODEL, get_gemini_client

SUPPORTED_EXTENSIONS = (
    ".pdf",
    ".docx",
    ".pptx",
    ".txt",
    ".md",
    ".csv",
    ".xlsx",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
)


def chunk_pages(
    pages: list[tuple[int, str]], chunk_size: int = 800, overlap: int = 150
) -> tuple[int, list[dict]]:
    """Split (page_number, text) pairs into overlapping chunks."""
    chunks = []
    step = chunk_size - overlap

    for page_number, raw_text in pages:
        text = (raw_text or "").strip()
        if not text:
            continue

        start = 0
        while start < len(text):
            chunk_text = text[start : start + chunk_size].strip()
            if chunk_text:
                chunks.append({"page_number": page_number, "text": chunk_text})
            if start + chunk_size >= len(text):
                break
            start += step

    return len(pages), chunks


def ocr_bytes_with_gemini(file_bytes: bytes, mime_type: str) -> str:
    """Extract text from an image or scanned PDF using Gemini Vision."""
    client = get_gemini_client()
    response = client.models.generate_content(
        model=GENERATION_MODEL,
        contents=[
            types.Part.from_bytes(data=file_bytes, mime_type=mime_type),
            "Extract all readable text, headings, and bullet points from this image or document accurately. Return only the extracted text.",
        ],
    )
    return (response.text or "").strip()


def extract_file_chunks(filename: str, file_bytes: bytes) -> tuple[int, list[dict]]:
    """Extract text from PDF, DOCX, PPTX, TXT/MD, CSV, XLSX, or Image and chunk it."""
    lower = filename.lower()

    if lower.endswith(".pdf"):
        reader = PdfReader(BytesIO(file_bytes))
        pages = [(i + 1, p.extract_text() or "") for i, p in enumerate(reader.pages)]
        total_pages, chunks = chunk_pages(pages)
        if not chunks and len(file_bytes) <= 4 * 1024 * 1024:
            ocr_text = ocr_bytes_with_gemini(file_bytes, "application/pdf")
            if ocr_text:
                return chunk_pages([(1, ocr_text)])
        return total_pages, chunks

    if lower.endswith(".docx"):
        doc = Document(BytesIO(file_bytes))
        text = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
        return chunk_pages([(1, text)])

    if lower.endswith(".pptx"):
        prs = Presentation(BytesIO(file_bytes))
        pages = []
        for idx, slide in enumerate(prs.slides, start=1):
            parts = []
            for shape in slide.shapes:
                if shape.has_text_frame:
                    parts.append(shape.text_frame.text)
            pages.append((idx, "\n".join(parts)))
        return chunk_pages(pages)

    if lower.endswith(".xlsx"):
        wb = load_workbook(BytesIO(file_bytes), data_only=True)
        pages = []
        for idx, sheet in enumerate(wb.worksheets, start=1):
            rows = []
            for row in sheet.iter_rows(values_only=True):
                vals = [str(c) for c in row if c is not None]
                if vals:
                    rows.append(" | ".join(vals))
            pages.append((idx, f"Sheet: {sheet.title}\n" + "\n".join(rows)))
        return chunk_pages(pages)

    if lower.endswith(".csv"):
        decoded = file_bytes.decode("utf-8", errors="ignore")
        reader = csv.reader(StringIO(decoded))
        lines = [" | ".join(row) for row in reader if any(cell.strip() for cell in row)]
        return chunk_pages([(1, "\n".join(lines))])

    if lower.endswith((".txt", ".md")):
        text = file_bytes.decode("utf-8", errors="ignore")
        return chunk_pages([(1, text)])

    if lower.endswith((".png", ".jpg", ".jpeg", ".webp")):
        ext = lower.rsplit(".", 1)[-1]
        mime = "image/jpeg" if ext in ("jpg", "jpeg") else f"image/{ext}"
        text = ocr_bytes_with_gemini(file_bytes, mime)
        return chunk_pages([(1, text)])

    raise ValueError("Unsupported file format.")


def _extract_youtube_id(url: str) -> str | None:
    parsed = urlparse(url)
    host = parsed.netloc.lower()
    if "youtu.be" in host:
        return parsed.path.lstrip("/").split("/")[0] or None
    if "youtube.com" in host:
        if parsed.path == "/watch":
            return parse_qs(parsed.query).get("v", [None])[0]
        match = re.search(r"/(embed|shorts)/([^/?]+)", parsed.path)
        if match:
            return match.group(2)
    return None


def extract_url_chunks(url: str) -> tuple[str, int, list[dict]]:
    """Extract text from a Website, Public Google Doc, or YouTube video URL."""
    clean_url = url.strip()

    # 1. YouTube Transcript
    yt_id = _extract_youtube_id(clean_url)
    if yt_id:
        from youtube_transcript_api import YouTubeTranscriptApi

        ytt = YouTubeTranscriptApi()
        transcript = ytt.fetch(yt_id)
        text = " ".join(snippet.text for snippet in transcript)
        total_pages, chunks = chunk_pages([(1, text)])
        return f"YouTube ({yt_id})", total_pages, chunks

    # 2. Public Google Doc -> export as plain text
    gdoc_match = re.search(r"docs\.google\.com/document/d/([^/]+)", clean_url)
    if gdoc_match:
        doc_id = gdoc_match.group(1)
        export_url = f"https://docs.google.com/document/d/{doc_id}/export?format=txt"
        resp = httpx.get(export_url, follow_redirects=True, timeout=15)
        resp.raise_for_status()
        total_pages, chunks = chunk_pages([(1, resp.text)])
        return f"Google Doc ({doc_id[:8]})", total_pages, chunks

    # 3. General Website / Blog / Wikipedia / Docs
    headers = {"User-Agent": "Mozilla/5.0 (compatible; StudyMateBot/1.0)"}
    resp = httpx.get(clean_url, headers=headers, follow_redirects=True, timeout=15)
    resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "html.parser")
    title = (soup.title.string or "").strip() if soup.title and soup.title.string else clean_url
    for tag in soup(["script", "style", "noscript", "nav", "footer", "header"]):
        tag.decompose()

    text = "\n".join(line.strip() for line in soup.get_text("\n").splitlines() if line.strip())
    total_pages, chunks = chunk_pages([(1, text)])
    return title[:80], total_pages, chunks
