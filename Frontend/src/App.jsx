import { useEffect, useRef, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

const QUICK_PROMPTS = [
  "What is the main topic of these notes?",
  "What are the key advantages?",
  "Summarize the important concepts.",
];

export default function App() {
  const [backendOnline, setBackendOnline] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState(null);
  const [activeDoc, setActiveDoc] = useState(null);

  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [messages, setMessages] = useState([]);

  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    fetch(`${API_BASE}/health`)
      .then((res) => setBackendOnline(res.ok))
      .catch(() => setBackendOnline(false));
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, asking]);

  function handleFilePick(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setUploadStatus({ type: "error", text: "Please select a valid PDF file." });
      return;
    }
    setSelectedFile(file);
    setUploadStatus(null);
  }

  async function handleUpload(e) {
    e.preventDefault();
    if (!selectedFile) return;

    setUploading(true);
    setUploadStatus(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch(`${API_BASE}/upload`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || "PDF upload failed.");
      }

      setActiveDoc({
        filename: data.filename,
        totalPages: data.total_pages,
        chunksSaved: data.chunks_saved,
      });
      setUploadStatus({
        type: "success",
        text: `Uploaded "${data.filename}" successfully!`,
      });
    } catch (err) {
      setUploadStatus({
        type: "error",
        text: err.message || "Could not upload PDF.",
      });
    } finally {
      setUploading(false);
    }
  }

  async function submitQuestion(text) {
    const trimmed = text.trim();
    if (!trimmed || asking) return;

    setMessages((prev) => [...prev, { role: "user", text: trimmed }]);
    setQuestion("");
    setAsking(true);

    try {
      const res = await fetch(`${API_BASE}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || "Failed to get answer.");
      }

      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: data.answer,
          pages: data.pages || [],
          sources: data.sources || [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: `Error: ${err.message || "Could not connect to backend."}`,
          pages: [],
          sources: [],
        },
      ]);
    } finally {
      setAsking(false);
    }
  }

  function handleAsk(e) {
    e.preventDefault();
    submitQuestion(question);
  }

  function formatFileSize(bytes) {
    if (!bytes) return "";
    const kb = bytes / 1024;
    return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(2)} MB`;
  }

  return (
    <div className="layout">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              <path d="M9 7h6" />
              <path d="M9 11h6" />
            </svg>
          </div>
          <div>
            <h1>StudyMate</h1>
            <p>AI PDF Study Assistant</p>
          </div>
        </div>

        <div
          className={`status-pill ${
            backendOnline === true ? "online" : backendOnline === false ? "offline" : ""
          }`}
        >
          <span className="status-dot" />
          {backendOnline === null
            ? "Checking backend..."
            : backendOnline
            ? "Backend Online"
            : "Backend Offline"}
        </div>

        <form className="sidebar-section" onSubmit={handleUpload}>
          <span className="section-label">Upload Notes (PDF)</span>
          <div
            className={`dropzone ${dragging ? "dragging" : ""}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFilePick(e.dataTransfer.files?.[0]);
            }}
          >
            <div className="dropzone-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </div>
            <div className="dropzone-title">
              {selectedFile ? selectedFile.name : "Click or drop a PDF here"}
            </div>
            <div className="dropzone-sub">
              {selectedFile ? formatFileSize(selectedFile.size) : "Text-based PDFs only"}
            </div>
            <input
              ref={fileInputRef}
              className="hidden-input"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => handleFilePick(e.target.files?.[0])}
            />
          </div>

          <button className="btn-primary" type="submit" disabled={!selectedFile || uploading}>
            {uploading ? "Processing PDF..." : "Upload & Index PDF"}
          </button>

          {uploadStatus && (
            <div className={`upload-feedback ${uploadStatus.type}`}>{uploadStatus.text}</div>
          )}
        </form>

        {activeDoc && (
          <div className="sidebar-section">
            <span className="section-label">Active Document</span>
            <div className="doc-card">
              <div className="doc-name">{activeDoc.filename}</div>
              <div className="doc-stats">
                <span className="stat-chip">{activeDoc.totalPages} pages</span>
                <span className="stat-chip">{activeDoc.chunksSaved} chunks</span>
              </div>
            </div>
          </div>
        )}

        <div className="sidebar-section">
          <span className="section-label">Quick Questions</span>
          <div className="quick-prompts">
            {QUICK_PROMPTS.map((item) => (
              <button
                key={item}
                type="button"
                className="prompt-chip"
                disabled={asking}
                onClick={() => submitQuestion(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="btn-ghost"
            disabled={messages.length === 0 || asking}
            onClick={() => setMessages([])}
          >
            Clear Conversation
          </button>
        </div>
      </aside>

      {/* Main Chat Panel */}
      <main className="chat-panel">
        <header className="chat-topbar">
          <div>
            <h2>{activeDoc ? activeDoc.filename : "Chat with your PDF Notes"}</h2>
            <span>Answers come strictly from your indexed notes with page citations.</span>
          </div>
          <span>
            {messages.length > 0 ? `${Math.ceil(messages.length / 2)} questions` : "Ready"}
          </span>
        </header>

        <div className="messages-area">
          {messages.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon" aria-hidden="true">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3l1.9 5.8h6.1l-4.9 3.6 1.9 5.8L12 14.6l-5 3.6 1.9-5.8L4 8.8h6.1z" />
                </svg>
              </div>
              <h3>Ask anything from your notes</h3>
              <p>
                Upload a text-based PDF from the left sidebar, then ask questions to get
                grounded answers with exact source page numbers.
              </p>
              <div className="suggestion-grid">
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="suggestion-card"
                    onClick={() => submitQuestion(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const uniquePages =
                msg.pages && msg.pages.length > 0
                  ? msg.pages
                  : [...new Set((msg.sources || []).map((s) => s.page_number))];

              return (
                <div key={idx} className={`msg-row ${msg.role}`}>
                  {msg.role === "bot" && <div className="avatar bot">SM</div>}

                  <div className={`bubble ${msg.role}`}>
                    <div className="bubble-role">
                      {msg.role === "user" ? "You" : "StudyMate"}
                    </div>
                    <div>{msg.text}</div>

                    {msg.role === "bot" && uniquePages.length > 0 && (
                      <div className="sources-wrap">
                        <div className="page-badges">
                          <span className="sources-label">Sources:</span>
                          {uniquePages.map((page) => (
                            <span key={page} className="badge">
                              Page {page}
                            </span>
                          ))}
                        </div>

                        {msg.sources && msg.sources.length > 0 && (
                          <details className="sources-details">
                            <summary>View matched sources ({msg.sources.length})</summary>
                            {msg.sources.map((src, sIdx) => (
                              <div key={sIdx} className="source-item">
                                <div className="source-meta">
                                  {src.filename} — Page {src.page_number}
                                </div>
                                {src.text && <div>{src.text}</div>}
                              </div>
                            ))}
                          </details>
                        )}
                      </div>
                    )}
                  </div>

                  {msg.role === "user" && <div className="avatar user">You</div>}
                </div>
              );
            })
          )}

          {asking && (
            <div className="msg-row bot">
              <div className="avatar bot">SM</div>
              <div className="bubble bot">
                <div className="bubble-role">StudyMate</div>
                <div className="typing-dots" aria-label="Thinking">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        <div className="composer-wrap">
          <form className="ask-form" onSubmit={handleAsk}>
            <input
              type="text"
              placeholder="Ask a question from your PDF notes..."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={asking}
            />
            <button
              className="send-btn"
              type="submit"
              disabled={!question.trim() || asking}
            >
              <span>{asking ? "Asking..." : "Send"}</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
