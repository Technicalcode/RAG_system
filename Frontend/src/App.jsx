import { useEffect, useRef, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

const QUICK_PROMPTS = [
  "What is the main topic of these notes?",
  "What are the key advantages?",
  "Summarize the important concepts.",
];

const ACCEPTED_EXTENSIONS = [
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
];
const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(",");

function createChatId() {
  return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const [backendOnline, setBackendOnline] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 860 : true
  );
  const [selectedFile, setSelectedFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState(null);
  const [urlInput, setUrlInput] = useState("");
  const [indexingUrl, setIndexingUrl] = useState(false);
  const [activeDoc, setActiveDoc] = useState(null);

  const [chats, setChats] = useState([]);
  const [activeChatId, setActiveChatId] = useState(createChatId);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [messages, setMessages] = useState([]);

  const [replyLanguage, setReplyLanguage] = useState("english"); // "english" | "hinglish"
  const [voiceLang, setVoiceLang] = useState("en-IN"); // "en-IN" | "hi-IN"
  const [theme, setTheme] = useState(() =>
    typeof window !== "undefined" ? localStorage.getItem("studymate_theme") || "light" : "light"
  );

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("studymate_theme", theme);
  }, [theme]);

  function switchLanguageMode(mode) {
    if (mode === "hinglish") {
      setReplyLanguage("hinglish");
      setVoiceLang("hi-IN");
    } else {
      setReplyLanguage("english");
      setVoiceLang("en-IN");
    }
  }
  const [listening, setListening] = useState(false);
  const [speakingIdx, setSpeakingIdx] = useState(null);

  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);

  const speechSupported =
    typeof window !== "undefined" &&
    ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
  const ttsSupported = typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    fetch(`${API_BASE}/health`)
      .then((res) => setBackendOnline(res.ok))
      .catch(() => setBackendOnline(false));

    fetch(`${API_BASE}/chats`)
      .then((res) => (res.ok ? res.json() : { chats: [] }))
      .then((data) => setChats(data.chats || []))
      .catch(() => {});

    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, asking]);

  async function persistChat(chatId, nextMessages) {
    if (nextMessages.length === 0) return;
    const firstUserMsg = nextMessages.find((m) => m.role === "user")?.text || "New Chat";
    const title = firstUserMsg.length > 36 ? `${firstUserMsg.slice(0, 36)}...` : firstUserMsg;

    try {
      const res = await fetch(`${API_BASE}/chats`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          title,
          filename: activeDoc?.filename || null,
          messages: nextMessages,
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.chat) {
        setChats((prev) => [
          data.chat,
          ...prev.filter((c) => c.chat_id !== data.chat.chat_id),
        ]);
      }
    } catch {
      // Ignore chat save error so main chat flow stays uninterrupted
    }
  }

  function startNewChat() {
    setActiveChatId(createChatId());
    setMessages([]);
    setQuestion("");
    if (window.innerWidth <= 860) setSidebarOpen(false);
  }

  function selectChat(chat) {
    setActiveChatId(chat.chat_id);
    setMessages(chat.messages || []);
    if (chat.filename) {
      setActiveDoc((prev) => prev || { filename: chat.filename, totalPages: "-", chunksSaved: "-" });
    }
    if (window.innerWidth <= 860) setSidebarOpen(false);
  }

  async function handleDeleteChat(e, chatId) {
    e.stopPropagation();
    try {
      await fetch(`${API_BASE}/chats/${chatId}`, { method: "DELETE" });
      setChats((prev) => prev.filter((c) => c.chat_id !== chatId));
      if (activeChatId === chatId) {
        startNewChat();
      }
    } catch {
      // Ignore delete error
    }
  }

  function toggleVoiceInput() {
    if (!speechSupported) return;

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = voiceLang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        setQuestion((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };

    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);

    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  function toggleSpeak(text, idx) {
    if (!ttsSupported) return;

    if (speakingIdx === idx) {
      window.speechSynthesis.cancel();
      setSpeakingIdx(null);
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voiceLang;
    utterance.onend = () => setSpeakingIdx(null);
    utterance.onerror = () => setSpeakingIdx(null);
    setSpeakingIdx(idx);
    window.speechSynthesis.speak(utterance);
  }

  function isSupportedFile(filename) {
    const lower = (filename || "").toLowerCase();
    return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  }

  function handleFilePick(file) {
    if (!file) return;
    if (!isSupportedFile(file.name)) {
      setUploadStatus({
        type: "error",
        text: "Supported: PDF, DOCX, PPTX, TXT, MD, CSV, XLSX, PNG, JPG.",
      });
      return;
    }
    setSelectedFile(file);
    setUploadStatus(null);
  }

  async function uploadPdfFile(file) {
    if (!file) return;
    if (!isSupportedFile(file.name)) {
      setUploadStatus({
        type: "error",
        text: "Supported: PDF, DOCX, PPTX, TXT, MD, CSV, XLSX, PNG, JPG.",
      });
      return;
    }

    setSelectedFile(file);
    setUploading(true);
    setUploadStatus(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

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
        text: `Uploaded "${data.filename}" (${data.total_pages} pages, ${data.chunks_saved} chunks)!`,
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

  async function handleUpload(e) {
    e.preventDefault();
    await uploadPdfFile(selectedFile);
  }

  async function handleUrlUpload(e) {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed || indexingUrl) return;

    setIndexingUrl(true);
    setUploadStatus(null);
    try {
      const res = await fetch(`${API_BASE}/upload-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Could not index URL.");
      }

      setActiveDoc({
        filename: data.filename,
        totalPages: data.total_pages,
        chunksSaved: data.chunks_saved,
      });
      setUrlInput("");
      setUploadStatus({
        type: "success",
        text: `Indexed "${data.filename}" (${data.chunks_saved} chunks)!`,
      });
    } catch (err) {
      setUploadStatus({
        type: "error",
        text: err.message || "Could not index URL.",
      });
    } finally {
      setIndexingUrl(false);
    }
  }

  async function submitQuestion(text) {
    const trimmed = text.trim();
    if (!trimmed || asking) return;

    const currentChatId = activeChatId;
    const withUser = [...messages, { role: "user", text: trimmed }];
    setMessages(withUser);
    setQuestion("");
    setAsking(true);

    try {
      const res = await fetch(`${API_BASE}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed, language: replyLanguage }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.detail || "Failed to get answer.");
      }

      const withBot = [
        ...withUser,
        {
          role: "bot",
          text: data.answer,
          pages: data.pages || [],
          sources: data.sources || [],
        },
      ];
      setMessages(withBot);
      persistChat(currentChatId, withBot);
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
    <div className={`layout ${sidebarOpen ? "sidebar-open" : "sidebar-collapsed"}`}>
      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-top-actions">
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

          <button
            type="button"
            className="icon-btn"
            title="Hide sidebar"
            onClick={() => setSidebarOpen(false)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="9" y1="3" x2="9" y2="21" />
            </svg>
          </button>
        </div>

        <button type="button" className="new-chat-btn" onClick={startNewChat}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 5v14" />
            <path d="M5 12h14" />
          </svg>
          <span>New chat</span>
        </button>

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
          <span className="section-label">Upload Notes / Files / Images</span>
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
              {selectedFile ? selectedFile.name : "Click or drop a file here"}
            </div>
            <div className="dropzone-sub">
              {selectedFile
                ? formatFileSize(selectedFile.size)
                : "PDF, DOCX, PPTX, TXT, CSV, XLSX, Images"}
            </div>
            <input
              ref={fileInputRef}
              className="hidden-input"
              type="file"
              accept={ACCEPT_ATTR}
              onChange={(e) => handleFilePick(e.target.files?.[0])}
            />
          </div>

          <button className="btn-primary" type="submit" disabled={!selectedFile || uploading}>
            {uploading ? "Processing File..." : "Upload & Index"}
          </button>

          {uploadStatus && (
            <div className={`upload-feedback ${uploadStatus.type}`}>{uploadStatus.text}</div>
          )}
        </form>

        <form className="sidebar-section" onSubmit={handleUrlUpload}>
          <span className="section-label">Website / YouTube / Google Doc</span>
          <div className="url-row">
            <input
              type="url"
              className="url-input"
              placeholder="Paste https:// link..."
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              disabled={indexingUrl}
            />
            <button
              type="submit"
              className="url-btn"
              disabled={!urlInput.trim() || indexingUrl}
            >
              {indexingUrl ? "..." : "Add"}
            </button>
          </div>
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
          <span className="section-label">Recents</span>
          {chats.length === 0 ? (
            <div className="recents-empty">No saved chats yet</div>
          ) : (
            <div className="recents-list">
              {chats.map((chat) => (
                <div
                  key={chat.chat_id}
                  className={`recent-item ${chat.chat_id === activeChatId ? "active" : ""}`}
                  onClick={() => selectChat(chat)}
                  title={chat.title}
                >
                  <span className="recent-title">{chat.title}</span>
                  <button
                    type="button"
                    className="recent-delete"
                    title="Delete chat"
                    onClick={(e) => handleDeleteChat(e, chat.chat_id)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Main Chat Panel */}
      <main className="chat-panel">
        <header className="chat-topbar">
          <div className="topbar-left">
            {!sidebarOpen && (
              <button
                type="button"
                className="icon-btn-light"
                title="Show sidebar"
                onClick={() => setSidebarOpen(true)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <line x1="9" y1="3" x2="9" y2="21" />
                </svg>
              </button>
            )}
            <div>
              <h2>{activeDoc ? activeDoc.filename : "Chat with your PDF Notes"}</h2>
              <span>Answers come strictly from your indexed notes with page citations.</span>
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="icon-btn-light"
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
            >
              {theme === "dark" ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>

            <div className="lang-toggle" title="Answer & voice language">
              <button
                type="button"
                className={`lang-pill ${replyLanguage === "english" ? "active" : ""}`}
                onClick={() => switchLanguageMode("english")}
              >
                English
              </button>
              <button
                type="button"
                className={`lang-pill ${replyLanguage === "hinglish" ? "active" : ""}`}
                onClick={() => switchLanguageMode("hinglish")}
              >
                Hinglish
              </button>
            </div>
            <span>
              {messages.length > 0 ? `${Math.ceil(messages.length / 2)} questions` : "Ready"}
            </span>
          </div>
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
                Upload a text-based PDF from the left sidebar, then type or speak your
                question to get answers in English or Hinglish with source page numbers.
              </p>
              <div className="suggestion-grid">
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="suggestion-card"
                    disabled={!activeDoc || asking}
                    title={!activeDoc ? "Upload a PDF first" : item}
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

                    {msg.role === "bot" && ttsSupported && (
                      <button
                        type="button"
                        className={`listen-btn ${speakingIdx === idx ? "speaking" : ""}`}
                        onClick={() => toggleSpeak(msg.text, idx)}
                      >
                        {speakingIdx === idx ? "⏹ Stop" : "🔊 Listen"}
                      </button>
                    )}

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
          {uploadStatus && (
            <div className={`composer-status ${uploadStatus.type}`}>
              <span>{uploadStatus.text}</span>
              <button
                type="button"
                className="status-close-btn"
                title="Dismiss"
                onClick={() => setUploadStatus(null)}
              >
                ×
              </button>
            </div>
          )}
          <form className="ask-form" onSubmit={handleAsk}>
            <button
              type="button"
              className="attach-btn"
              title="Upload & index a PDF"
              disabled={uploading || asking}
              onClick={() => document.getElementById("quick-pdf-upload")?.click()}
            >
              {uploading ? (
                <span className="mini-spinner" />
              ) : (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
              )}
            </button>

            <input
              type="file"
              accept={ACCEPT_ATTR}
              className="hidden-input"
              id="quick-pdf-upload"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) uploadPdfFile(f);
                e.target.value = "";
              }}
            />

            <button
              type="button"
              className="voice-lang-btn"
              title="Switch language (English / Hindi)"
              onClick={() =>
                switchLanguageMode(replyLanguage === "english" ? "hinglish" : "english")
              }
            >
              {voiceLang === "en-IN" ? "EN" : "HI"}
            </button>

            <button
              type="button"
              className={`mic-btn ${listening ? "listening" : ""}`}
              title={
                speechSupported
                  ? listening
                    ? "Stop listening"
                    : `Speak in ${voiceLang === "en-IN" ? "English" : "Hindi"}`
                  : "Voice input not supported in this browser"
              }
              disabled={!speechSupported || asking}
              onClick={toggleVoiceInput}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="23" />
                <line x1="8" y1="23" x2="16" y2="23" />
              </svg>
            </button>

            <input
              type="text"
              placeholder={
                listening
                  ? `Listening (${voiceLang === "en-IN" ? "English" : "Hindi"})...`
                  : "Ask a question from your PDF notes..."
              }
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
