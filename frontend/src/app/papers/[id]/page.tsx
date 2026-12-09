"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Award,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  Database,
  FileText,
  History,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Target,
  Trash2,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import { MessageContent } from "@/components/MessageContent";
import { useAuth } from "@/contexts/AuthContext";
import {
  Citation,
  ChatMessage,
  ConversationItem,
  deleteConversation,
  explainPaperTerm,
  ExplainTermResponse,
  generatePaperSummary,
  getConversationMessages,
  getPaper,
  getPaperConversations,
  getPaperSummary,
  Paper,
  regeneratePaperSummary,
  streamPaperChat,
  SummaryResponse,
} from "@/lib/api";

const PdfViewer = dynamic(() => import("@/components/PdfViewer"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-slate-500 gap-2">
      <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
      <span>Memuat PDF viewer...</span>
    </div>
  ),
});

function PaperStatusPill({ status }: { status: string }) {
  switch (status) {
    case "ready":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          <span className="hidden sm:inline">Siap Tanya Jawab</span>
          <span className="sm:hidden">Siap</span>
        </span>
      );
    case "parsing":
    case "embedding":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
          <span>{status === "parsing" ? "Mengekstrak..." : "Mengindeks..."}</span>
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200">
          <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
          <span>Gagal</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
          <Clock className="w-3.5 h-3.5 text-amber-600" />
          <span>Menunggu</span>
        </span>
      );
  }
}

function PaperWorkspaceContent() {
  const params = useParams();
  const paperId = params.id as string;
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();

  const [paper, setPaper] = useState<Paper | null>(null);
  const [isLoadingPaper, setIsLoadingPaper] = useState(true);
  const [paperError, setPaperError] = useState<string | null>(null);

  // Mobile switcher (PDF vs Assistant) + Right panel tab (Chat vs Summary)
  const [mobilePanel, setMobilePanel] = useState<"pdf" | "assistant">("assistant");
  const [activeTab, setActiveTab] = useState<"chat" | "summary">("chat");

  // Summary & Chat error state
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);

  // Term explainer state (fitur seleksi teks)
  const [selectedTerm, setSelectedTerm] = useState<string>("");
  const [termContext, setTermContext] = useState<string>("");
  const [tooltipPosition, setTooltipPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [isExplainingTerm, setIsExplainingTerm] = useState(false);
  const [explainedData, setExplainedData] = useState<ExplainTermResponse | null>(null);
  const [showExplainModal, setShowExplainModal] = useState(false);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputQuery, setInputQuery] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);
  const [expandedContexts, setExpandedContexts] = useState<Record<string, boolean>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  // Conversations history state
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const [showHistoryDropdown, setShowHistoryDropdown] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const historyDropdownRef = useRef<HTMLDivElement>(null);
  const msgCounterRef = useRef(0);

  // Auto-scroll to bottom of messages
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isStreaming]);

  // Close History dropdown & Explain modal on Esc or outside click
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowHistoryDropdown(false);
        setShowExplainModal(false);
      }
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (
        historyDropdownRef.current &&
        !historyDropdownRef.current.contains(e.target as Node)
      ) {
        setShowHistoryDropdown(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, []);

  // Select citation + switch to PDF panel on small screens
  const handleSelectCitation = (citation: Citation) => {
    setSelectedCitation(citation);
    setMobilePanel("pdf");
  };

  // Copy assistant response
  const handleCopyMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(msgId);
      setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msgId ? null : prev));
      }, 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  // Load conversations list
  const refreshConversations = async () => {
    if (!paperId) return;
    try {
      const list = await getPaperConversations(paperId);
      setConversations(list);
    } catch (err) {
      console.error("Gagal memperbarui riwayat percakapan:", err);
    }
  };

  // Check auth and load paper & conversations
  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/login");
      return;
    }

    if (user && paperId) {
      let isMounted = true;
      getPaper(paperId)
        .then((data) => {
          if (isMounted) {
            setPaper(data);
            setIsLoadingPaper(false);
          }
        })
        .catch((err) => {
          if (isMounted) {
            setPaperError(err.message || "Gagal memuat detail paper");
            setIsLoadingPaper(false);
          }
        });

      getPaperConversations(paperId)
        .then(async (list) => {
          if (!isMounted) return;
          setConversations(list);
          if (list.length > 0) {
            const latest = list[0];
            setCurrentConversationId(latest.id);
            const msgs = await getConversationMessages(paperId, latest.id);
            if (isMounted) {
              setMessages(msgs);
            }
          }
        })
        .catch((err) => {
          console.error("Gagal memuat riwayat percakapan:", err);
        });

      getPaperSummary(paperId)
        .then((sumData) => {
          if (isMounted) {
            setSummary(sumData);
          }
        })
        .catch(() => {
          // Ringkasan belum dibuat untuk paper ini, normal
        });

      return () => {
        isMounted = false;
      };
    }
  }, [authLoading, user, paperId, router]);

  // Handler ekstraksi / regenerasi ringkasan
  const handleGenerateSummary = async (isRegenerate = false) => {
    if (!paperId || isGeneratingSummary) return;
    setIsGeneratingSummary(true);
    setSummaryError(null);
    try {
      const res = isRegenerate
        ? await regeneratePaperSummary(paperId)
        : await generatePaperSummary(paperId);
      setSummary(res);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Gagal menghasilkan ringkasan paper";
      setSummaryError(msg);
    } finally {
      setIsGeneratingSummary(false);
    }
  };

  // Deteksi seleksi teks di layar untuk penjelasan istilah
  useEffect(() => {
    const handleMouseUp = () => {
      setTimeout(() => {
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed) {
          setTooltipPosition(null);
          return;
        }

        const text = selection.toString().trim();
        const words = text.split(/\s+/).filter(Boolean);
        // Tampilkan tombol jelaskan istilah jika teks antara 1 s.d. 15 kata
        if (text.length >= 2 && words.length >= 1 && words.length <= 15) {
          try {
            const range = selection.getRangeAt(0);
            const rect = range.getBoundingClientRect();
            const nodeText = range.commonAncestorContainer.textContent || text;

            setSelectedTerm(text);
            setTermContext(nodeText.slice(0, 500));
            setTooltipPosition({
              x: Math.max(20, rect.left + rect.width / 2),
              y: Math.max(10, rect.top - 10),
            });
          } catch {
            setTooltipPosition(null);
          }
        } else {
          setTooltipPosition(null);
        }
      }, 50);
    };

    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  const handleExplainTerm = async () => {
    if (!selectedTerm || !paperId) return;
    setTooltipPosition(null);
    setShowExplainModal(true);
    setIsExplainingTerm(true);
    setExplainedData(null);
    try {
      const res = await explainPaperTerm(paperId, selectedTerm, termContext);
      setExplainedData(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal menjelaskan istilah";
      setExplainedData({
        term: selectedTerm,
        explanation: `Terjadi kendala saat menjelaskan istilah: ${msg}`,
      });
    } finally {
      setIsExplainingTerm(false);
    }
  };

  // Conversation switching handlers
  const handleNewConversation = () => {
    setCurrentConversationId(null);
    setMessages([]);
    setSelectedCitation(null);
    setChatError(null);
    setShowHistoryDropdown(false);
  };

  const handleSelectConversation = async (convId: string) => {
    if (convId === currentConversationId) {
      setShowHistoryDropdown(false);
      return;
    }
    setIsLoadingHistory(true);
    setChatError(null);
    setShowHistoryDropdown(false);
    try {
      const msgs = await getConversationMessages(paperId, convId);
      setCurrentConversationId(convId);
      setMessages(msgs);
      setSelectedCitation(null);
    } catch (err) {
      console.error("Gagal memuat pesan percakapan:", err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleDeleteConversation = async (e: React.MouseEvent, convId: string) => {
    e.stopPropagation();
    try {
      await deleteConversation(paperId, convId);
      const updated = conversations.filter((c) => c.id !== convId);
      setConversations(updated);
      if (currentConversationId === convId) {
        if (updated.length > 0) {
          handleSelectConversation(updated[0].id);
        } else {
          handleNewConversation();
        }
      }
    } catch (err) {
      console.error("Gagal menghapus percakapan:", err);
    }
  };

  // Send message handler
  const handleSendMessage = async (textToSend?: string) => {
    const query = (textToSend ?? inputQuery).trim();
    if (!query || isStreaming || !paperId) return;

    setChatError(null);
    setInputQuery("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    msgCounterRef.current += 1;
    const userMessageId = `user-${msgCounterRef.current}`;
    const assistantMessageId = `asst-${msgCounterRef.current}`;

    const newMessages: ChatMessage[] = [
      ...messages,
      {
        id: userMessageId,
        role: "user",
        content: query,
      },
      {
        id: assistantMessageId,
        role: "assistant",
        content: "",
      },
    ];

    setMessages(newMessages);
    setIsStreaming(true);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      await streamPaperChat(
        paperId,
        query,
        {
          onContext: (chunks) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId ? { ...m, context_chunks: chunks } : m
              )
            );
          },
          onDelta: (token) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId ? { ...m, content: m.content + token } : m
              )
            );
          },
          onDone: (data) => {
            if (data.conversation_id) {
              setCurrentConversationId(data.conversation_id);
              refreshConversations();
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId
                  ? {
                      ...m,
                      id: data.message_id || m.id,
                      citations: data.citations,
                      not_found: data.not_found,
                    }
                  : m
              )
            );
          },
          onError: (errMsg) => {
            setChatError(errMsg);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId
                  ? {
                      ...m,
                      isError: true,
                      content: m.content ? `${m.content}\n\n${errMsg}` : errMsg,
                    }
                  : m
              )
            );
          },
        },
        abortController.signal,
        currentConversationId
      );
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") {
        console.log("Streaming chat dibatalkan oleh pengguna.");
      } else {
        const errorText = err instanceof Error ? err.message : "Gagal menghubungi server";
        setChatError(errorText);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMessageId
              ? {
                  ...m,
                  isError: true,
                  content: m.content ? `${m.content}\n\n${errorText}` : errorText,
                }
              : m
          )
        );
      }
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleStopStreaming = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
  };

  const toggleContextAccordion = (msgId: string) => {
    setExpandedContexts((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }));
  };

  if (isLoadingPaper || authLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="animate-spin h-8 w-8 text-indigo-600" />
          <span className="text-sm font-medium text-slate-600">
            Memuat ruang kerja paper...
          </span>
        </div>
      </div>
    );
  }

  if (paperError || !paper) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-slate-50 p-6 text-center">
        <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mb-3">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 mb-1">Paper Tidak Ditemukan</h2>
        <p className="text-sm text-slate-500 mb-5 max-w-md">
          {paperError || "Paper ini tidak ada atau Anda tidak memiliki akses."}
        </p>
        <Link
          href="/papers"
          className="px-4 py-2 bg-indigo-600 text-white text-sm font-semibold rounded-xl hover:bg-indigo-700 transition"
        >
          Kembali ke Daftar Paper
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-slate-100 overflow-hidden text-slate-900">
      {/* Navbar Atas */}
      <header className="h-14 border-b border-slate-200 bg-white px-3 sm:px-4 flex items-center justify-between shrink-0 shadow-2xs z-10 gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <Link
            href="/papers"
            className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 rounded-lg transition shrink-0"
            title="Kembali ke Daftar Paper"
            aria-label="Kembali ke Daftar Paper"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div className="min-w-0">
            <h1
              className="text-sm font-bold text-slate-900 truncate max-w-xs sm:max-w-lg lg:max-w-xl"
              title={paper.title || paper.source_ref || "Paper"}
            >
              {paper.title || paper.source_ref || "Dokumen Ilmiah"}
            </h1>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>
                {paper.source_type === "arxiv" ? `arXiv: ${paper.source_ref}` : "PDF Upload"}
              </span>
              {paper.page_count && (
                <>
                  <span>&bull;</span>
                  <span>{paper.page_count} halaman</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <Link
            href="/eval"
            className="text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-full border border-indigo-200 transition-colors flex items-center gap-1.5"
            title="Lihat Laporan Evaluasi Ilmiah"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Evaluasi</span>
          </Link>
          <PaperStatusPill status={paper.status} />
        </div>
      </header>

      {/* Switcher Panel Mobile/Tablet (< md) */}
      <div className="md:hidden bg-white border-b border-slate-200 px-3 py-2 grid grid-cols-2 gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setMobilePanel("pdf")}
          className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
            mobilePanel === "pdf"
              ? "bg-indigo-600 text-white shadow-2xs"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Dokumen PDF</span>
          {selectedCitation && (
            <span className="px-1.5 py-0.2 rounded-full bg-amber-400 text-slate-900 text-[10px] font-bold">
              [{selectedCitation.citation_number}]
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobilePanel("assistant")}
          className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
            mobilePanel === "assistant"
              ? "bg-indigo-600 text-white shadow-2xs"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Asisten &amp; Ringkasan</span>
        </button>
      </div>

      {/* Main Split Layout: Kiri PDF Viewer, Kanan Chat/Summary Interface */}
      <main className="flex flex-1 min-h-0 overflow-hidden">
        {/* Panel Kiri: PDF Viewer Interaktif dengan Sitasi */}
        <section
          className={`${
            mobilePanel === "pdf" ? "flex w-full" : "hidden"
          } md:flex flex-1 flex-col border-r border-slate-200 bg-slate-200/50 relative overflow-hidden`}
        >
          <PdfViewer
            paperId={paperId}
            selectedCitation={selectedCitation}
            onClearCitation={() => setSelectedCitation(null)}
          />
        </section>

        {/* Panel Kanan: Chat & Summary Interface */}
        <section
          className={`${
            mobilePanel === "assistant" ? "flex w-full" : "hidden"
          } md:flex flex-col md:w-[460px] lg:w-[540px] xl:w-[600px] bg-white border-l border-slate-200 shrink-0 min-h-0`}
        >
          {/* Header Tab Switcher */}
          <div className="h-12 border-b border-slate-200 px-3 flex items-center justify-between bg-slate-50 shrink-0 relative">
            <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveTab("chat")}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer ${
                  activeTab === "chat"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Tanya Jawab</span>
                {isStreaming && (
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse"></span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("summary")}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer ${
                  activeTab === "summary"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Ringkasan</span>
                {summary && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                )}
              </button>
            </div>

            {/* Kontrol Kanan Spesifik Tiap Tab */}
            {activeTab === "chat" ? (
              <div className="flex items-center gap-1.5">
                {/* Tombol Riwayat Percakapan (Dropdown) */}
                <div className="relative" ref={historyDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setShowHistoryDropdown((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition cursor-pointer ${
                      showHistoryDropdown
                        ? "bg-slate-200 border-slate-300 text-slate-900"
                        : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                    title="Riwayat Percakapan"
                  >
                    <History className="w-3.5 h-3.5 text-slate-500" />
                    <span>Riwayat</span>
                    {conversations.length > 0 && (
                      <span className="px-1.5 py-0.2 text-[10px] font-semibold bg-slate-100 text-slate-600 rounded-full border border-slate-200">
                        {conversations.length}
                      </span>
                    )}
                  </button>

                  {/* Dropdown Menu Riwayat */}
                  {showHistoryDropdown && (
                    <div className="absolute right-0 mt-1.5 w-72 bg-white rounded-xl shadow-lg border border-slate-200 py-1 z-30 max-h-80 overflow-y-auto">
                      <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Sesi Diskusi ({conversations.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowHistoryDropdown(false)}
                          className="text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                          aria-label="Tutup riwayat"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {isLoadingHistory ? (
                        <div className="p-4 text-center text-xs text-slate-400">
                          Memuat sesi...
                        </div>
                      ) : conversations.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-400">
                          Belum ada riwayat percakapan.
                        </div>
                      ) : (
                        conversations.map((conv) => (
                          <div
                            key={conv.id}
                            onClick={() => handleSelectConversation(conv.id)}
                            className={`w-full text-left px-3 py-2.5 text-xs hover:bg-slate-50 flex items-start justify-between gap-2 border-b border-slate-50 cursor-pointer ${
                              conv.id === currentConversationId
                                ? "bg-indigo-50/70 border-l-2 border-l-indigo-600"
                                : ""
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-medium text-slate-800 truncate">
                                {conv.preview || "Percakapan Baru"}
                              </p>
                              <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400">
                                <span>{conv.message_count} pesan</span>
                                <span>&bull;</span>
                                <span>
                                  {new Date(conv.created_at).toLocaleDateString("id-ID", {
                                    month: "short",
                                    day: "numeric",
                                  })}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteConversation(e, conv.id)}
                              className="p-1 text-slate-300 hover:text-rose-500 rounded transition cursor-pointer"
                              title="Hapus sesi ini"
                              aria-label="Hapus sesi ini"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Tombol Percakapan Baru */}
                <button
                  type="button"
                  onClick={handleNewConversation}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition shadow-2xs cursor-pointer"
                  title="Mulai Percakapan Baru"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  <span>Baru</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {summary && (
                  <button
                    type="button"
                    onClick={() => handleGenerateSummary(true)}
                    disabled={isGeneratingSummary}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition shadow-2xs disabled:opacity-50 cursor-pointer"
                    title="Buat Ulang Ringkasan"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-slate-500 ${
                        isGeneratingSummary ? "animate-spin" : ""
                      }`}
                    />
                    <span>{isGeneratingSummary ? "Memproses..." : "Buat Ulang"}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Body Panel: Ringkasan Terstruktur VS Tanya Jawab Chat */}
          {activeTab === "summary" ? (
            <div className="flex-1 p-5 overflow-y-auto space-y-4 bg-slate-50/50">
              {summaryError && (
                <div className="p-3 text-xs sm:text-sm bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{summaryError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSummaryError(null)}
                    className="text-rose-400 hover:text-rose-600 p-0.5 cursor-pointer"
                    aria-label="Tutup error ringkasan"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {isGeneratingSummary && !summary ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8 text-slate-500">
                  <Loader2 className="animate-spin h-8 w-8 text-indigo-600 mb-3" />
                  <h4 className="text-sm font-semibold text-slate-800 mb-1">
                    Sedang Mengekstrak Ringkasan Terstruktur...
                  </h4>
                  <p className="text-xs text-slate-500 max-w-xs">
                    Menganalisis metodologi, data eksperimen, hasil utama, dan batasan paper secara
                    otomatis.
                  </p>
                </div>
              ) : !summary ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8 text-slate-500">
                  <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3 shadow-inner">
                    <FileText className="w-7 h-7" />
                  </div>
                  <h4 className="text-base font-bold text-slate-800 mb-1">
                    Ringkasan Belum Dibuat
                  </h4>
                  <p className="text-xs sm:text-sm text-slate-500 max-w-sm mb-6 leading-relaxed">
                    Dapatkan gambaran menyeluruh paper ini dalam hitungan detik: pertanyaan riset,
                    arsitektur metode, dataset, hasil pengujian, dan keterbatasannya.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleGenerateSummary(false)}
                    disabled={isGeneratingSummary}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-xs transition disabled:opacity-50 cursor-pointer"
                  >
                    <Zap className="w-4 h-4" />
                    <span>Ekstrak Ringkasan Sekarang</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-4 pb-6">
                  {/* Banner TL;DR */}
                  {summary.content.tldr && (
                    <div className="p-4 rounded-xl bg-gradient-to-br from-indigo-500/10 via-indigo-50/60 to-white border border-indigo-200/80 shadow-2xs">
                      <div className="flex items-center gap-1.5 mb-1.5 text-xs font-bold text-indigo-700 uppercase tracking-wider">
                        <Zap className="w-3.5 h-3.5" />
                        <span>Intisari Paper (TL;DR)</span>
                      </div>
                      <p className="text-sm font-medium text-slate-800 leading-relaxed">
                        {summary.content.tldr}
                      </p>
                    </div>
                  )}

                  {/* 6 Kartu Aspek Ilmiah Terstruktur */}
                  <div className="space-y-3">
                    <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-2xs hover:border-slate-300 transition">
                      <div className="flex items-center gap-2 mb-1.5 text-slate-900 font-semibold text-xs sm:text-sm">
                        <Target className="w-4 h-4 text-indigo-600" />
                        <span>Pertanyaan Penelitian</span>
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {summary.content.research_question}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-2xs hover:border-slate-300 transition">
                      <div className="flex items-center gap-2 mb-1.5 text-slate-900 font-semibold text-xs sm:text-sm">
                        <Cpu className="w-4 h-4 text-indigo-600" />
                        <span>Metodologi &amp; Arsitektur</span>
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {summary.content.method}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-2xs hover:border-slate-300 transition">
                      <div className="flex items-center gap-2 mb-1.5 text-slate-900 font-semibold text-xs sm:text-sm">
                        <Database className="w-4 h-4 text-indigo-600" />
                        <span>Dataset &amp; Sampel Data</span>
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {summary.content.dataset}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-2xs hover:border-slate-300 transition">
                      <div className="flex items-center gap-2 mb-1.5 text-slate-900 font-semibold text-xs sm:text-sm">
                        <TrendingUp className="w-4 h-4 text-indigo-600" />
                        <span>Metrik Evaluasi</span>
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {summary.content.metrics}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-2xs hover:border-slate-300 transition">
                      <div className="flex items-center gap-2 mb-1.5 text-slate-900 font-semibold text-xs sm:text-sm">
                        <Award className="w-4 h-4 text-emerald-600" />
                        <span>Hasil Utama &amp; Temuan</span>
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {summary.content.results}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-2xs hover:border-slate-300 transition">
                      <div className="flex items-center gap-2 mb-1.5 text-slate-900 font-semibold text-xs sm:text-sm">
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                        <span>Keterbatasan &amp; Batasan Studi</span>
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {summary.content.limitations}
                      </p>
                    </div>
                  </div>

                  {/* Pintasan Aksi Tanya Lanjutan di Chat */}
                  <div className="pt-2">
                    <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
                      Lanjutkan Diskusi di Tanya Jawab:
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("chat");
                          handleSendMessage(
                            "Bisa jelaskan lebih detail tentang metodologi yang digunakan di paper ini?"
                          );
                        }}
                        className="flex items-center gap-2 text-left p-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700 transition cursor-pointer"
                      >
                        <MessageSquare className="w-4 h-4 shrink-0 text-indigo-500" />
                        <span>
                          Bisa jelaskan lebih detail tentang metodologi di paper ini?
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("chat");
                          handleSendMessage(
                            "Bagaimana analisis perbandingan hasil eksperimen paper ini dengan model lain?"
                          );
                        }}
                        className="flex items-center gap-2 text-left p-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700 transition cursor-pointer"
                      >
                        <MessageSquare className="w-4 h-4 shrink-0 text-indigo-500" />
                        <span>
                          Bagaimana analisis perbandingan hasil eksperimen dengan model lain?
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Area Pesan Chat */}
              <div className="flex-1 p-4 overflow-y-auto space-y-4">
                {messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3">
                      <MessageSquare className="w-6 h-6" />
                    </div>
                    <h4 className="text-sm sm:text-base font-semibold text-slate-800 mb-1">
                      Mulai Bertanya tentang Paper Ini
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-500 max-w-sm mb-6">
                      Ajukan pertanyaan apa pun seputar metodologi, data, temuan, atau batasan
                      penelitian pada dokumen ini.
                    </p>

                    {/* Pertanyaan cepat yang disarankan */}
                    <div className="w-full space-y-2 max-w-md">
                      <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider text-left">
                        Saran Pertanyaan:
                      </div>
                      {[
                        "Apa tujuan dan pertanyaan penelitian utama paper ini?",
                        "Metode dan arsitektur apa yang digunakan?",
                        "Bagaimana hasil eksperimen utama dan kesimpulannya?",
                      ].map((suggested, sIdx) => (
                        <button
                          key={sIdx}
                          type="button"
                          onClick={() => handleSendMessage(suggested)}
                          className="w-full text-left p-3 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700 transition cursor-pointer"
                        >
                          &ldquo;{suggested}&rdquo;
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isCurrentlyStreamingMsg =
                      isStreaming &&
                      msg.role === "assistant" &&
                      msg.id === messages[messages.length - 1]?.id;

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          msg.role === "user" ? "items-end" : "items-start"
                        }`}
                      >
                        <div className="text-[11px] font-semibold text-slate-400 mb-1 px-1">
                          {msg.role === "user" ? "Anda" : "Telaah Asisten"}
                        </div>

                        {/* Bubble Pesan */}
                        <div
                          className={`max-w-[94%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-2xs ${
                            msg.role === "user"
                              ? "bg-indigo-600 text-white rounded-tr-none"
                              : msg.isError
                                ? "bg-rose-50 text-rose-800 border border-rose-200 rounded-tl-none"
                                : "bg-slate-50 text-slate-800 border border-slate-200 rounded-tl-none"
                          }`}
                        >
                          {/* Indikator Error API */}
                          {msg.isError && (
                            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-rose-700">
                              <AlertCircle className="w-4 h-4 shrink-0" />
                              <span>Gagal Memproses Permintaan</span>
                            </div>
                          )}

                          {/* Indikator "Tidak Ditemukan di Paper" */}
                          {msg.not_found && (
                            <div className="mb-2.5 flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                              <div>
                                <span className="font-bold">Informasi Tidak Ditemukan</span>{" "}
                                <span className="text-[11px] text-amber-700">
                                  (Model menolak berspekulasi di luar dokumen)
                                </span>
                              </div>
                            </div>
                          )}

                          {/* Konten Teks Jawaban dengan Markdown & Sitasi Bernomor */}
                          {msg.role === "assistant" ? (
                            <MessageContent
                              content={msg.content}
                              citations={msg.citations}
                              onSelectCitation={handleSelectCitation}
                            />
                          ) : (
                            <p className="whitespace-pre-wrap">{msg.content}</p>
                          )}

                          {/* Animasi Cursor Mengetik Saat Sedang Streaming */}
                          {isCurrentlyStreamingMsg && (
                            <span className="inline-block w-1.5 h-4 bg-indigo-600 animate-pulse ml-1 align-middle"></span>
                          )}

                          {/* Tombol Aksi & Accordion Konteks */}
                          {msg.role === "assistant" && !isCurrentlyStreamingMsg && msg.content && (
                            <div className="mt-2.5 flex items-center justify-end">
                              <button
                                type="button"
                                onClick={() => handleCopyMessage(msg.id, msg.content)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-indigo-600 transition cursor-pointer"
                                title="Salin jawaban"
                              >
                                {copiedMsgId === msg.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    <span className="text-emerald-600">Tersalin</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Salin</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}

                          {msg.context_chunks && msg.context_chunks.length > 0 && (
                            <div className="mt-2 pt-2.5 border-t border-slate-200/80">
                              <button
                                type="button"
                                onClick={() => toggleContextAccordion(msg.id)}
                                className="flex items-center justify-between w-full text-xs font-semibold text-slate-600 hover:text-indigo-600 transition cursor-pointer"
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <BookOpen className="w-3.5 h-3.5" />
                                  <span>
                                    {msg.context_chunks.length} Potongan Konteks Terambil
                                  </span>
                                </span>
                                {expandedContexts[msg.id] ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>

                              {expandedContexts[msg.id] && (
                                <div className="mt-2 space-y-1.5 max-h-52 overflow-y-auto">
                                  {msg.context_chunks.map((chunk) => (
                                    <button
                                      key={chunk.index}
                                      type="button"
                                      onClick={() =>
                                        handleSelectCitation({
                                          citation_number: chunk.index,
                                          chunk_id: chunk.chunk_id,
                                          section: chunk.section,
                                          page_start: chunk.page_start,
                                          page_end: chunk.page_end,
                                          bbox: chunk.bbox,
                                          snippet: chunk.text,
                                          verified: true,
                                        })
                                      }
                                      className="w-full text-left p-2.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 transition text-xs text-slate-700 cursor-pointer"
                                      title="Klik untuk melompat ke halaman ini di PDF Viewer"
                                    >
                                      <div className="flex items-center justify-between font-bold text-indigo-700 mb-1">
                                        <span>
                                          [{chunk.index}] {chunk.section?.toUpperCase() || "UMUM"}
                                        </span>
                                        <span className="text-[11px] font-medium text-slate-400">
                                          Halaman {chunk.page_start || "-"}
                                        </span>
                                      </div>
                                      <p className="line-clamp-3 text-slate-600 italic leading-relaxed">
                                        &ldquo;{chunk.text}&rdquo;
                                      </p>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Kotak Input Bawah */}
              <div className="p-3 border-t border-slate-200 bg-white shrink-0">
                {chatError && (
                  <div className="mb-2 p-2.5 text-xs bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{chatError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setChatError(null)}
                      className="text-rose-400 hover:text-rose-600 p-0.5 shrink-0 cursor-pointer"
                      aria-label="Tutup error chat"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
                {isStreaming && (
                  <div className="flex items-center justify-between mb-2 px-1">
                    <span className="text-xs text-slate-500 italic">
                      Sedang menerima respon streaming...
                    </span>
                    <button
                      type="button"
                      onClick={handleStopStreaming}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200 transition cursor-pointer"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Hentikan Jawaban</span>
                    </button>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendMessage();
                  }}
                  className="flex items-end gap-2 bg-slate-50 rounded-xl border border-slate-200 p-2 focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500 transition"
                >
                  <textarea
                    ref={textareaRef}
                    value={inputQuery}
                    onChange={(e) => {
                      setInputQuery(e.target.value);
                      e.target.style.height = "auto";
                      e.target.style.height = `${Math.min(e.target.scrollHeight, 144)}px`;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage();
                      }
                    }}
                    disabled={isStreaming}
                    placeholder="Tanyakan sesuatu tentang isi paper ini... (Enter untuk kirim)"
                    rows={1}
                    className="flex-1 bg-transparent border-0 resize-none text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none max-h-36 p-1"
                  />
                  <button
                    type="submit"
                    disabled={!inputQuery.trim() || isStreaming}
                    className="p-2 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 disabled:hover:bg-indigo-600 transition shrink-0 cursor-pointer"
                    title="Kirim pertanyaan"
                    aria-label="Kirim pertanyaan"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
                <div className="text-[11px] text-slate-400 text-center mt-1.5">
                  Jawaban dirangkum otomatis dari teks paper dengan sitasi bernomor [1], [2].
                </div>
              </div>
            </>
          )}
        </section>
      </main>

      {/* Floating Action Button untuk Seleksi Istilah */}
      {tooltipPosition && (
        <div
          style={{
            position: "fixed",
            left: `${tooltipPosition.x}px`,
            top: `${tooltipPosition.y}px`,
            transform: "translate(-50%, -100%)",
            zIndex: 50,
          }}
        >
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
            }}
            onClick={handleExplainTerm}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 text-white text-xs font-semibold rounded-full shadow-lg hover:bg-indigo-600 transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>Jelaskan Istilah</span>
          </button>
        </div>
      )}

      {/* Popover / Modal Penjelasan Istilah */}
      {showExplainModal && (
        <div
          className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs flex items-center justify-center p-4 z-50"
          onClick={() => setShowExplainModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-2.5">
                <span className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
                  <Sparkles className="w-4 h-4" />
                </span>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 leading-tight">
                    {explainedData?.term || selectedTerm}
                  </h4>
                  <span className="text-[11px] text-slate-400">
                    Penjelasan Konsep Ilmiah
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExplainModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                aria-label="Tutup penjelasan istilah"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isExplainingTerm ? (
              <div className="py-8 flex flex-col items-center justify-center gap-2.5 text-center">
                <Loader2 className="animate-spin h-6 w-6 text-indigo-600" />
                <span className="text-xs text-slate-500 font-medium">
                  Menyusun penjelasan singkat dari model...
                </span>
              </div>
            ) : explainedData ? (
              <div className="space-y-3">
                <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                  {explainedData.explanation}
                </p>

                {explainedData.context && (
                  <div className="p-2.5 rounded-lg bg-slate-100/70 border border-slate-200/60 text-xs text-slate-500 italic">
                    <span className="font-semibold text-slate-600 not-italic mr-1">
                      Konteks:
                    </span>
                    &ldquo;{explainedData.context}&rdquo;
                  </div>
                )}

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowExplainModal(false);
                      setMobilePanel("assistant");
                      setActiveTab("chat");
                      handleSendMessage(
                        `Bisa jelaskan lebih dalam mengenai konsep "${explainedData.term}" dan bagaimana penerapannya pada paper ini?`
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition shadow-2xs cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Tanya Lanjutan di Chat</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

export default function PaperWorkspacePage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex h-screen items-center justify-center bg-slate-50">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="animate-spin h-8 w-8 text-indigo-600" />
            <span className="text-sm font-medium text-slate-600">
              Memuat ruang kerja paper...
            </span>
          </div>
        </div>
      }
    >
      <PaperWorkspaceContent />
    </React.Suspense>
  );
}
