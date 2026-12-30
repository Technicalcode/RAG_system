import os
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from extractors import SUPPORTED_EXTENSIONS, extract_file_chunks, extract_url_chunks
from rag_utils import (
    delete_chat,
    generate_answer,
    list_chats,
    save_chat,
    save_pdf_chunks,
    search_similar_chunks,
)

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
    language: str = "english"


class UrlRequest(BaseModel):
    url: str


class SaveChatRequest(BaseModel):
    chat_id: str
    title: str
    filename: str | None = None
    messages: list[dict]


@app.get("/health")
def health_check():
    return {"status": "ok", "message": "StudyMate Backend is running!"}


@app.post("/upload")
async def upload_file(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(SUPPORTED_EXTENSIONS):
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file. Allowed: {', '.join(SUPPORTED_EXTENSIONS)}",
        )

    file_bytes = await file.read()
    total_pages, chunks = extract_file_chunks(file.filename, file_bytes)

    if not chunks:
        raise HTTPException(status_code=400, detail="No extractable text found in this file.")

    saved_count = save_pdf_chunks(file.filename, chunks)

    return {
        "filename": file.filename,
        "total_pages": total_pages,
        "chunks_saved": saved_count,
    }


@app.post("/upload-url")
def upload_url(payload: UrlRequest):
    url = payload.url.strip()
    if not url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="Please enter a valid http/https URL.")

    try:
        source_name, total_pages, chunks = extract_url_chunks(url)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read URL: {exc}") from exc

    if not chunks:
        raise HTTPException(status_code=400, detail="No extractable text found at this URL.")

    saved_count = save_pdf_chunks(source_name, chunks)
    return {
        "filename": source_name,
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
    return generate_answer(question, language=payload.language)


@app.get("/chats")
def get_chats():
    return {"chats": list_chats()}


@app.post("/chats")
def upsert_chat(payload: SaveChatRequest):
    chat_id = payload.chat_id.strip()
    if not chat_id:
        raise HTTPException(status_code=400, detail="chat_id cannot be empty.")
    saved = save_chat(
        chat_id=chat_id,
        title=payload.title.strip() or "New Chat",
        filename=payload.filename,
        messages=payload.messages,
    )
    return {"chat": saved}


@app.delete("/chats/{chat_id}")
def remove_chat(chat_id: str):
    deleted = delete_chat(chat_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Chat not found.")
    return {"status": "deleted", "chat_id": chat_id}