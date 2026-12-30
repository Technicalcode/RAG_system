import os
from pathlib import Path
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pymongo import MongoClient

# Load .env from project root (fallback to current directory)
ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(ROOT_ENV)
load_dotenv()

EMBEDDING_MODEL = "gemini-embedding-001"
GENERATION_MODEL = "gemini-3.5-flash-lite"
EMBEDDING_DIM = 768
DB_NAME = "studymate"
COLLECTION_NAME = "chunks"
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


def generate_answer(question: str) -> dict:
    chunks = search_similar_chunks(question, limit=4)
    relevant_chunks = [c for c in chunks if c.get("score", 0) >= 0.5]

    if not relevant_chunks:
        return {"answer": NOT_FOUND_REPLY, "pages": [], "sources": []}

    context = "\n\n".join(
        f"[File: {c['filename']}, Page {c['page_number']}]\n{c['text']}"
        for c in relevant_chunks
    )

    prompt = (
        "You are StudyMate, a strict study assistant. "
        "Answer the user's question using ONLY the PDF notes provided below. "
        "Do NOT use any outside knowledge or make assumptions. "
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