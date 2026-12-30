# StudyMate — PDF RAG Chatbot

StudyMate is a Retrieval-Augmented Generation (RAG) chatbot that lets students upload text-based PDF notes and ask questions with exact source page citations. Built without LangChain.

## Tech Stack
- **Backend:** Python, FastAPI, Uvicorn, `pypdf`, `pymongo`, `google-genai`
- **Database & Vector Search:** MongoDB Atlas Vector Search
- **AI Models:** Gemini API (`gemini-embedding-001` for 768-dim embeddings, `gemini-3.5-flash-lite` for answers)
- **Frontend:** React (Vite)

---

## Project Structure
```text
RAG/
├── Backend/
│   ├── main.py
│   ├── pdf_utils.py
│   ├── rag_utils.py
│   ├── requirements.txt
│   └── vercel.json
├── Frontend/
│   ├── index.html
│   ├── package.json
│   └── src/
│       ├── App.jsx
│       └── index.css
├── .env          (gitignored)
├── .gitignore
└── README.md
```

---

## Local Setup

### 1. Environment Variables
Create a `.env` file in the root folder (`RAG/.env`):
```env
GEMINI_API_KEY=your_gemini_api_key
MONGODB_URI=mongodb+srv://username:password@cluster.mongodb.net/
```

### 2. MongoDB Atlas Vector Search Index
1. Upload at least one PDF so `studymate.chunks` is created.
2. In MongoDB Atlas → **Search & Vector Search** → **Create Search Index** → **Vector Search (Bring your own embeddings)** → **JSON Editor**:
   - Database: `studymate`
   - Collection: `chunks`
   - Index Name: `vector_index`
   ```json
   {
     "fields": [
       {
         "type": "vector",
         "path": "embedding",
         "numDimensions": 768,
         "similarity": "cosine"
       }
     ]
   }
   ```

### 3. Run Backend
```cmd
cd Backend
venv\Scripts\activate.bat
uvicorn main:app --reload
```
Backend runs on `http://127.0.0.1:8000` (Swagger docs at `/docs`).

### 4. Run Frontend
```cmd
cd Frontend
npm install
npm run dev
```
Frontend runs on `http://localhost:5173`.

---

## End-to-End Test Checklist
- [ ] `GET /health` returns `{"status": "ok", ...}`
- [ ] `POST /upload` accepts a text-based PDF, chunks it (`800` chars, `150` overlap), and saves embeddings to MongoDB
- [ ] `POST /upload` rejects non-PDF files and scanned/empty PDFs with `400`
- [ ] `GET /search?q=...` returns top matching chunks with `page_number` and `score`
- [ ] `POST /ask` returns an accurate answer from the PDF with `pages` and `sources`
- [ ] `POST /ask` returns `"This was not found in the notes."` with empty `pages` when asked an out-of-notes question
- [ ] React UI shows `Backend Online`, uploads PDF, displays chat + page badges, and handles errors cleanly
- [ ] `.env` is listed in `.gitignore` and never committed

---

## Deploying Both to Vercel

### 1. Deploy Backend
1. Push this repo to GitHub (make sure `.env` is NOT committed).
2. In Vercel → **Add New Project** → import your GitHub repo.
3. Set **Root Directory** to `Backend`.
4. Add Environment Variables:
   - `GEMINI_API_KEY`
   - `MONGODB_URI`
5. Deploy and copy your Backend URL (e.g. `https://studymate-backend.vercel.app`).

### 2. Deploy Frontend
1. In Vercel → **Add New Project** → import the same GitHub repo again.
2. Set **Root Directory** to `Frontend`.
3. Add Environment Variable:
   - `VITE_API_URL` = your Backend Vercel URL (no trailing slash, e.g. `https://studymate-backend.vercel.app`)
4. Deploy and copy your Frontend URL (e.g. `https://studymate-app.vercel.app`).

### 3. Connect CORS
1. Go back to your **Backend** Vercel project → **Settings → Environment Variables**.
2. Add `FRONTEND_URL` = your Frontend Vercel URL (e.g. `https://studymate-app.vercel.app`).
3. **Redeploy** the Backend once so CORS allows your live Frontend!
