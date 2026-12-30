import os
from datetime import datetime, timezone
from pathlib import Path
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pymongo import DESCENDING, MongoClient

# Load .env from project root (fallback to current directory)
ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(ROOT_ENV)
load_dotenv()

EMBEDDING_MODEL = "gemini-embedding-001"
GENERATION_MODEL = "gemini-3.5-flash-lite"
EMBEDDING_DIM = 768
DB_NAME = "studymate"
COLLECTION_NAME = "chunks"
CHATS_COLLECTION = "chats"
VECTOR_INDEX_NAME = "vector_index"
NOT_FOUND_REPLY = "This was not found in the notes."

_mongo_client = None
_gemini_client = None


def get_collection():
    global _mongo_client
    uri = os.getenv("MONGODB_URI")
    if not uri:
        raise RuntimeError("MONGODB_URI is missing in .env")
    if _mongo_client is None:
        _mongo_client = MongoClient(uri)
    return _mongo_client[DB_NAME][COLLECTION_NAME]


def get_gemini_client():
    global _gemini_client
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is missing in .env")
    if _gemini_client is None:
        _gemini_client = genai.Client(api_key=api_key)
    return _gemini_client


def get_embeddings_batch(texts: list[str], batch_size: int = 50) -> list[list[float]]:
    client = get_gemini_client()
    all_embeddings = []
    for i in range(0, len(texts), batch_size):
        batch = texts[i : i + batch_size]
        response = client.models.embed_content(
            model=EMBEDDING_MODEL,
            contents=batch,
            config=types.EmbedContentConfig(output_dimensionality=EMBEDDING_DIM),
        )
        all_embeddings.extend([emb.values for emb in response.embeddings])
    return all_embeddings


def get_query_embedding(query: str) -> list[float]:
    return get_embeddings_batch([query])[0]


def save_pdf_chunks(filename: str, chunks: list[dict]) -> int:
    collection = get_collection()
    texts = [chunk["text"] for chunk in chunks]
    embeddings = get_embeddings_batch(texts)

    documents = []
    for chunk, embedding in zip(chunks, embeddings):
        documents.append({
            "filename": filename,
            "page_number": chunk["page_number"],
            "text": chunk["text"],
            "embedding": embedding,
        })

    # Replace old chunks if the same file is uploaded again
    collection.delete_many({"filename": filename})
    if documents:
        collection.insert_many(documents)
    return len(documents)


def search_similar_chunks(query: str, limit: int = 4) -> list[dict]:
    collection = get_collection()
    query_vector = get_query_embedding(query)

    pipeline = [
        {
            "$vectorSearch": {
                "index": VECTOR_INDEX_NAME,
                "path": "embedding",
                "queryVector": query_vector,
                "numCandidates": 40,
                "limit": limit,
            }
        },
        {
            "$project": {
                "_id": 0,
                "filename": 1,
                "page_number": 1,
                "text": 1,
                "score": {"$meta": "vectorSearchScore"},
            }
        },
    ]
    return list(collection.aggregate(pipeline))


def translate_query_to_english(query: str) -> str:
    """Translate non-English (e.g. Hindi Devanagari) queries to English for better vector search."""
    if all(ord(ch) < 128 for ch in query):
        return query
    try:
        client = get_gemini_client()
        res = client.models.generate_content(
            model=GENERATION_MODEL,
            contents=f"Translate this study question to concise English. Return only the translated question:\n{query}",
        )
        translated = (res.text or "").strip()
        return translated or query
    except Exception:
        return query


def is_overview_question(question: str) -> bool:
    q = question.lower()
    keywords = ("main topic", "summarize", "summary", "overview", "these notes", "this pdf", "about this")
    return any(k in q for k in keywords)


def get_initial_chunks(limit: int = 4) -> list[dict]:
    collection = get_collection()
    return list(
        collection.find({}, {"_id": 0, "filename": 1, "page_number": 1, "text": 1})
        .sort("page_number", 1)
        .limit(limit)
    )


def generate_answer(question: str, language: str = "english") -> dict:
    if is_overview_question(question):
        relevant_chunks = get_initial_chunks(limit=4)
    else:
        search_query = translate_query_to_english(question)
        chunks = search_similar_chunks(search_query, limit=4)
        relevant_chunks = [c for c in chunks if c.get("score", 0) >= 0.35]

    if not relevant_chunks:
        return {"answer": NOT_FOUND_REPLY, "pages": [], "sources": []}

    context = "\n\n".join(
        f"[File: {c['filename']}, Page {c['page_number']}]\n{c['text']}"
        for c in relevant_chunks
    )

    use_hinglish = language.lower() == "hinglish" or "hinglish" in question.lower()
    lang_instruction = (
        "Write the answer in simple Hinglish (Hindi words written in English/Roman script, mixed naturally with technical terms)."
        if use_hinglish
        else "Write the answer in clear, simple English."
    )

    prompt = (
        "You are StudyMate, a strict study assistant. "
        "Answer the user's question using ONLY the PDF notes provided below. "
        "Do NOT use any outside knowledge or make assumptions. "
        f"{lang_instruction} "
        f"If the answer is not clearly present in the notes, reply with exactly: {NOT_FOUND_REPLY}\n\n"
        f"PDF Notes:\n{context}\n\n"
        f"Question: {question}\n"
        "Answer:"
    )

    client = get_gemini_client()
    response = client.models.generate_content(
        model=GENERATION_MODEL,
        contents=prompt,
    )
    answer_text = (response.text or "").strip()

    if not answer_text or NOT_FOUND_REPLY.lower() in answer_text.lower():
        return {"answer": NOT_FOUND_REPLY, "pages": [], "sources": []}

    pages = sorted({c["page_number"] for c in relevant_chunks})
    seen = set()
    sources = []
    for c in relevant_chunks:
        key = (c["filename"], c["page_number"])
        if key not in seen:
            seen.add(key)
            sources.append({"filename": c["filename"], "page_number": c["page_number"]})

    return {
        "answer": answer_text,
        "pages": pages,
        "sources": sources,
    }


def get_chats_collection():
    collection = get_collection()
    return collection.database[CHATS_COLLECTION]


def list_chats(limit: int = 30) -> list[dict]:
    chats = get_chats_collection()
    cursor = chats.find({}, {"_id": 0}).sort("updated_at", DESCENDING).limit(limit)
    return list(cursor)


def save_chat(chat_id: str, title: str, filename: str | None, messages: list[dict]) -> dict:
    chats = get_chats_collection()
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "chat_id": chat_id,
        "title": title,
        "filename": filename,
        "messages": messages,
        "updated_at": now,
    }
    chats.update_one({"chat_id": chat_id}, {"$set": doc}, upsert=True)
    return doc


def delete_chat(chat_id: str) -> bool:
    chats = get_chats_collection()
    result = chats.delete_one({"chat_id": chat_id})
    return result.deleted_count > 0