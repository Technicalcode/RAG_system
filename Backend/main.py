import os
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from pdf_utils import extract_and_chunk_pdf
from rag_utils import generate_answer, save_pdf_chunks, search_similar_chunks

app = FastAPI(title="StudyMate API")

allowed_origins = ["http://localhost:5173", "http://127.0.0.1:5173"]
frontend_url = os.getenv("FRONTEND_URL", "").strip()
if frontend_url:
    allowed_origins.extend([u.strip().rstrip("/") for u in frontend_url.split(",") if u.strip()])

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class AskRequest(BaseModel):
    question: str


@app.get("/health")
def health_check():
    return {"status": "ok", "message": "StudyMate Backend is running!"}


@app.post("/upload")
async def upload_pdf(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a valid PDF file.")

    file_bytes = await file.read()
    total_pages, chunks = extract_and_chunk_pdf(file_bytes, chunk_size=800, overlap=150)

    if not chunks:
        raise HTTPException(status_code=400, detail="No extractable text found in this PDF.")

    saved_count = save_pdf_chunks(file.filename, chunks)

    return {
        "filename": file.filename,
        "total_pages": total_pages,
        "chunks_saved": saved_count,
    }


@app.get("/search")
def search_notes(q: str = Query(..., min_length=1)):
    results = search_similar_chunks(q, limit=4)
    return {
        "query": q,
        "results": results,
    }


@app.post("/ask")
def ask_question(payload: AskRequest):
    question = payload.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    return generate_answer(question)