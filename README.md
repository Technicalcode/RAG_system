# StudyMate — Multi-Source AI RAG Chatbot

StudyMate is a full-stack Retrieval-Augmented Generation (RAG) chatbot that lets students upload notes, documents, images, or paste website/YouTube links and ask questions in **English or Hinglish** with exact source citations. Built without LangChain.

## Key Features
- **Multi-Format File Support:** `.pdf` (including scanned PDFs), `.docx`, `.pptx`, `.txt`, `.md`, `.csv`, `.xlsx`, and images (`.png`, `.jpg`, `.jpeg`, `.webp` via Gemini Vision OCR)
- **Web & Media Indexing:** Paste any Website, Blog, Wikipedia, Public Google Doc, or YouTube video URL
- **Smart Chunking & Search:** `800`-character chunks with `150`-character overlap stored in MongoDB Atlas Vector Search (`768`-dim `gemini-embedding-001`)
- **Grounded Answers + Citations:** Uses `gemini-3.5-flash-lite` to answer strictly from your indexed notes with source page numbers, or replies `"This was not found in the notes."`
- **Voice & Language Controls:** English (`en-IN`) & Hindi (`hi-IN`) voice input (Web Speech API), text-to-speech playback (`Listen`), and synced **English / Hinglish** reply mode
- **ChatGPT-Style Workspace:** Persistent `Recents` chat history in MongoDB, `+ New chat`, mobile-responsive slide-over drawer, and **Light / Dark mode**

## Tech Stack
- **Backend:** Python, FastAPI, Uvicorn, `pypdf`, `python-docx`, `python-pptx`, `openpyxl`, `beautifulsoup4`, `httpx`, `youtube-transcript-api`, `pymongo`, `google-genai`
- **Database & Vector Search:** MongoDB Atlas Vector Search
- **AI Models:** Gemini API (`gemini-embedding-001`, `gemini-3.5-flash-lite`)
- **Frontend:** React (Vite)

---

## Project Structure
```text
RAG/
├── Backend/
│   ├── main.py
│   ├── extractors.py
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
1. Upload at least one document so `studymate.chunks` is created.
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
pip install -r requirements.txt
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

## Deploying Both to Vercel

### 1. Deploy Backend
1. Push this repo to GitHub (make sure `.env` is NOT committed).
2. In Vercel → **Add New Project** → import your GitHub repo.
3. Set **Root Directory** to `Backend`.
4. Add Environment Variables: `GEMINI_API_KEY`, `MONGODB_URI`.
5. Deploy and copy your Backend URL (e.g. `https://studymate-backend.vercel.app`).

### 2. Deploy Frontend
1. In Vercel → **Add New Project** → import the same GitHub repo again.
2. Set **Root Directory** to `Frontend`.
3. Add Environment Variable: `VITE_API_URL` = your Backend Vercel URL (no trailing slash).
4. Deploy and copy your Frontend URL.

### 3. Connect CORS
1. In your **Backend** Vercel project → **Settings → Environment Variables**, add `FRONTEND_URL` = your Frontend Vercel URL.
2. **Redeploy** the Backend once so CORS allows your live Frontend.
