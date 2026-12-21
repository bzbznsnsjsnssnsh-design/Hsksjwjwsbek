import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  Upload,
  X,
  Copy,
  Check,
  Trash2,
  Download,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Eye,
  FileText,
  ChevronRight,
  ChevronLeft,
  Plus,
  Loader2,
  Settings,
  ReceiptText,
  Eraser,
  ShieldCheck,
  AlertCircle,
  Image as ImageIcon,
  ExternalLink,
  RefreshCw,
  Globe,
} from "lucide-react";
import PublicShareManager from "./PublicShareManager";
import {
  GEMINI_CANVAS_ASPECT_RATIOS,
  GEMINI_CANVAS_DEFAULT_SHARE_URL,
  clearGeminiCanvasHistory,
  deleteGeminiCanvasHistoryItem,
  fetchGeminiCanvasConfig,
  fetchGeminiCanvasHistory,
  fetchGeminiCanvasJob,
  saveGeminiCanvasConfig,
  startGeminiCanvasGeneration,
  testGeminiCanvasLogin,
  type GeminiCanvasCookiesSummary,
  type GeminiCanvasHistoryItem,
  type GeminiCanvasJob,
  type GeminiCanvasTestLoginResponse,
} from "../../services/geminiCanvasClient";

interface ReferenceItem {
  id: string;
  name: string;
  mimeType: string;
  isImage: boolean;
  sizeBytes?: number;
  previewUrl: string;
  dataUrl?: string;
  imageUrl?: string;
}

interface PreviewEntry {
  imageUrl: string;
  prompt: string;
  aspectRatio: string;
  fileName?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  canUseAsRef?: boolean;
}

interface GeminiCanvasStudioProps {
  onNavigateToSettings?: () => void;
}

const RATIO_PREVIEW_CLASSES: Record<string, string> = {
  "1:1": "w-5 h-5",
  "16:9": "w-7 h-4",
  "9:16": "w-3.5 h-6",
  "4:3": "w-6 h-4.5",
  "3:4": "w-4 h-5.5",
  "21:9": "w-8 h-3.5",
  "3:2": "w-6 h-4",
  "2:3": "w-4 h-6",
  "4:5": "w-4 h-5",
  "5:4": "w-5.5 h-4.5",
};

const STORAGE_PROMPT_KEY = "gemini_canvas_draft_prompt";
const STORAGE_RATIO_KEY = "gemini_canvas_draft_ratio";

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function downloadImage(url: string, fileName?: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName || `gemini-canvas-${Date.now()}.jpg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export default function GeminiCanvasStudio({ onNavigateToSettings }: GeminiCanvasStudioProps) {
  const [prompt, setPrompt] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_PROMPT_KEY) || "";
    } catch {
      return "";
    }
  });
  const [aspectRatio, setAspectRatio] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_RATIO_KEY) || "1:1";
    } catch {
      return "1:1";
    }
  });
  const [references, setReferences] = useState<ReferenceItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [shareUrl, setShareUrl] = useState<string>(GEMINI_CANVAS_DEFAULT_SHARE_URL);
  const [modelName, setModelName] = useState<string>("gemini-3.1-flash-image");
  const [batchCostUsd, setBatchCostUsd] = useState<number>(0.402);
  const [cookiesSummary, setCookiesSummary] = useState<GeminiCanvasCookiesSummary | null>(null);

  const [activeJob, setActiveJob] = useState<GeminiCanvasJob | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);

  const [historyItems, setHistoryItems] = useState<GeminiCanvasHistoryItem[]>([]);
  const [totalCostUsd, setTotalCostUsd] = useState<number>(0);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);

  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showCostModal, setShowCostModal] = useState(false);
  const [showUrlModal, setShowUrlModal] = useState(false);
  const [showPublicShareModal, setShowPublicShareModal] = useState(false);
  const [urlDraft, setUrlDraft] = useState(GEMINI_CANVAS_DEFAULT_SHARE_URL);
  const [isSavingUrl, setIsSavingUrl] = useState(false);

  const [isTestingLogin, setIsTestingLogin] = useState(false);
  const [loginStatus, setLoginStatus] = useState<GeminiCanvasTestLoginResponse | null>(null);

  const [lightboxState, setLightboxState] = useState<{
    items: PreviewEntry[];
    index: number;
  } | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(1);

  const openPreview = useCallback((items: PreviewEntry[], index: number) => {
    setPreviewZoom(1);
    setLightboxState({ items, index });
  }, []);

  const closePreview = useCallback(() => {
    setPreviewZoom(1);
    setLightboxState(null);
  }, []);

  const lightboxItem = lightboxState ? lightboxState.items[lightboxState.index] || null : null;

  useEffect(() => {
    if (!lightboxState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closePreview();
      } else if (e.key === "ArrowLeft" && lightboxState.items.length > 1) {
        setPreviewZoom(1);
        setLightboxState((prev) =>
          prev ? { ...prev, index: (prev.index + 1) % prev.items.length } : null
        );
      } else if (e.key === "ArrowRight" && lightboxState.items.length > 1) {
        setPreviewZoom(1);
        setLightboxState((prev) =>
          prev ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length } : null
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxState, closePreview]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const topSectionRef = useRef<HTMLDivElement | null>(null);

  const charCount = prompt.length;
  const wordCount = useMemo(() => {
    const trimmed = prompt.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [prompt]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROMPT_KEY, prompt);
    } catch {
      // Ignore storage quota errors
    }
  }, [prompt]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_RATIO_KEY, aspectRatio);
    } catch {
      // Ignore storage errors
    }
  }, [aspectRatio]);

  const loadConfig = useCallback(async () => {
    try {
      const data = await fetchGeminiCanvasConfig();
      if (data.config?.shareUrl) {
        setShareUrl(data.config.shareUrl);
        setUrlDraft(data.config.shareUrl);
      }
      if (data.model) setModelName(data.model);
      if (typeof data.batchCostUsd === "number") setBatchCostUsd(data.batchCostUsd);
      if (data.cookies) setCookiesSummary(data.cookies);
    } catch (err: any) {
      setErrorBanner(err?.message || "تعذر تحميل إعدادات الأداة.");
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const data = await fetchGeminiCanvasHistory();
      setHistoryItems(data.items || []);
      setTotalCostUsd(data.totalCostUsd || 0);
      if (typeof data.batchCostUsd === "number") setBatchCostUsd(data.batchCostUsd);
    } catch (err: any) {
      setErrorBanner(err?.message || "تعذر تحميل سجل الصور المنشأة.");
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
    void loadHistory();
    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, [loadConfig, loadHistory]);

  const showTempNotice = (msg: string) => {
    setNoticeBanner(msg);
    window.setTimeout(() => {
      setNoticeBanner((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const handleFilesSelected = (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    fileArray.forEach((file) => {
      const reader = new FileReader();
      const mimeType = file.type || "application/octet-stream";
      const isImage = mimeType.startsWith("image/");
      reader.onload = () => {
        const result = typeof reader.result === "string" ? reader.result : "";
        if (!result) return;
        setReferences((prev) => [
          ...prev,
          {
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            name: file.name,
            mimeType,
            isImage,
            sizeBytes: file.size,
            previewUrl: isImage ? result : "",
            dataUrl: result,
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesSelected(e.dataTransfer.files);
    }
  };

  const handleRemoveReference = (id: string) => {
    setReferences((prev) => prev.filter((item) => item.id !== id));
  };

  const handleAddGeneratedAsReference = (imageUrl: string, name?: string) => {
    setReferences((prev) => {
      if (prev.some((r) => r.imageUrl === imageUrl || r.previewUrl === imageUrl)) {
        return prev;
      }
      return [
        ...prev,
        {
          id: `ref_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: name || `ref_${prev.length + 1}.jpg`,
          mimeType: "image/jpeg",
          isImage: true,
          previewUrl: imageUrl,
          imageUrl,
        },
      ];
    });
    showTempNotice("تمت إضافة الصورة إلى قائمة الملفات المرجعية.");
    topSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleCopyPrompt = async () => {
    if (!prompt.trim()) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      setErrorBanner("تعذر نسخ النص إلى الحافظة.");
    }
  };

  const handleClearAll = () => {
    setPrompt("");
    setReferences([]);
    setErrorBanner(null);
    setNoticeBanner(null);
  };

  const stopPolling = () => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const startPollingJob = (jobId: string) => {
    stopPolling();
    pollTimerRef.current = window.setInterval(async () => {
      try {
        const updated = await fetchGeminiCanvasJob(jobId);
        setActiveJob({ ...updated });

        if (
          updated.status === "completed" ||
          updated.status === "partial" ||
          updated.status === "failed"
        ) {
          stopPolling();
          setIsGenerating(false);
          await loadHistory();
          if (updated.status === "failed") {
            setErrorBanner(updated.error || updated.statusMessage || "فشل توليد الصور.");
          } else {
            showTempNotice(
              `تم استلام ونشر ${updated.completedCount} من 6 صور حقيقية بنجاح.`
            );
          }
        }
      } catch (err: any) {
        stopPolling();
        setIsGenerating(false);
        setErrorBanner(err?.message || "انقطع الاتصال أثناء متابعة مهمة التوليد.");
      }
    }, 2000);
  };

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (!trimmed) {
      setErrorBanner("يرجى كتابة وصف الصورة (Prompt) قبل بدء التوليد.");
      return;
    }

    setErrorBanner(null);
    setNoticeBanner(null);
    setIsGenerating(true);

    let localCookies: string | undefined;
    try {
      const saved = localStorage.getItem("gemini_cookies");
      if (saved && saved.trim()) {
        localCookies = saved.trim();
      }
    } catch {
      localCookies = undefined;
    }

    try {
      const res = await startGeminiCanvasGeneration({
        prompt: trimmed,
        aspectRatio,
        referenceImages: references.map((r) => ({
          name: r.name,
          dataUrl: r.dataUrl,
          imageUrl: r.imageUrl,
        })),
        cookies: localCookies,
        shareUrl,
      });
      setActiveJob(res.job);
      startPollingJob(res.jobId);
    } catch (err: any) {
      setIsGenerating(false);
      setErrorBanner(err?.message || "تعذر بدء توليد الصور عبر Gemini Canvas.");
    }
  };

  const handleTestLogin = async () => {
    setIsTestingLogin(true);
    setErrorBanner(null);
    setLoginStatus(null);

    let localCookies: string | undefined;
    try {
      const saved = localStorage.getItem("gemini_cookies");
      if (saved && saved.trim()) {
        localCookies = saved.trim();
      }
    } catch {
      localCookies = undefined;
    }

    try {
      const result = await testGeminiCanvasLogin({ shareUrl, cookies: localCookies });
      setLoginStatus(result);
      await loadConfig();
    } catch (err: any) {
      setErrorBanner(err?.message || "حدث خطأ أثناء فحص الجلسة.");
    } finally {
      setIsTestingLogin(false);
    }
  };

  const handleSaveShareUrl = async () => {
    setIsSavingUrl(true);
    setErrorBanner(null);
    try {
      const res = await saveGeminiCanvasConfig({ shareUrl: urlDraft.trim() });
      setShareUrl(res.config.shareUrl);
      setUrlDraft(res.config.shareUrl);
      setCookiesSummary(res.cookies);
      setShowUrlModal(false);
      showTempNotice("تم تحديث رابط أداة Gemini Canvas بنجاح.");
    } catch (err: any) {
      setErrorBanner(err?.message || "رابط غير صالح.");
    } finally {
      setIsSavingUrl(false);
    }
  };

  const handleDeleteHistoryItem = async (id: string) => {
    setDeletingItemId(id);
    try {
      await deleteGeminiCanvasHistoryItem(id);
      setHistoryItems((prev) => prev.filter((item) => item.id !== id));
      await loadHistory();
    } catch (err: any) {
      setErrorBanner(err?.message || "تعذر حذف الصورة.");
    } finally {
      setDeletingItemId(null);
    }
  };

  const handleClearHistory = async () => {
    try {
      await clearGeminiCanvasHistory();
      setHistoryItems([]);
      setTotalCostUsd(0);
      setConfirmClearHistory(false);
      showTempNotice("تم حذف جميع الصور من السجل بنجاح.");
    } catch (err: any) {
      setErrorBanner(err?.message || "تعذر مسح سجل الصور.");
    }
  };

  const openGeminiSettings = () => {
    if (typeof window !== "undefined") {
      window.location.hash = "gemini";
      localStorage.setItem("settings_active_section", "gemini_ai");
    }
    onNavigateToSettings?.();
  };

  const totalBatches = Math.ceil(historyItems.length / 6);

  return (
    <div ref={topSectionRef} className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6" dir="rtl">
      {/* Studio Header */}
      <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                استوديو الإبداع الذكي
              </h1>
              <p className="text-xs sm:text-sm text-slate-400">
                توليد 6 صور متزامنة ونشرها مباشرة عبر أداة Gemini Canvas المرتبطة بكوكيز حسابك
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPublicShareModal(true)}
            className="min-h-[40px] flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs sm:text-sm font-bold text-emerald-300 hover:bg-emerald-500/20 hover:text-white transition cursor-pointer whitespace-nowrap"
          >
            <Globe className="h-4 w-4 text-emerald-400" />
            <span>الرابط العام</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCostModal(true)}
            className="min-h-[40px] flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-white transition cursor-pointer whitespace-nowrap"
          >
            <ReceiptText className="h-4 w-4 text-emerald-400" />
            <span>عرض الخصومات</span>
          </button>

          <button
            type="button"
            onClick={handleTestLogin}
            disabled={isTestingLogin}
            className="min-h-[40px] flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-200 hover:border-teal-500/50 hover:text-white transition disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {isTestingLogin ? (
              <Loader2 className="h-4 w-4 animate-spin text-teal-400" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-teal-400" />
            )}
            <span>فحص الاتصال</span>
          </button>

          <button
            type="button"
            onClick={() => setShowUrlModal(true)}
            className="min-h-[40px] flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-200 hover:border-slate-500 hover:text-white transition cursor-pointer whitespace-nowrap"
          >
            <ExternalLink className="h-4 w-4 text-slate-400" />
            <span>رابط الأداة</span>
          </button>

          <button
            type="button"
            onClick={openGeminiSettings}
            className="min-h-[40px] flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-white transition cursor-pointer whitespace-nowrap"
          >
            <Settings className="h-4 w-4 text-slate-300" />
            <span>كوكيز Gemini</span>
          </button>

          <button
            type="button"
            onClick={handleClearAll}
            className="min-h-[40px] flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-400 hover:border-red-500/40 hover:text-red-300 transition cursor-pointer whitespace-nowrap"
          >
            <Eraser className="h-4 w-4" />
            <span>مسح الكل</span>
          </button>
        </div>
      </header>

      {/* Subtle connection metadata line */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-900/50 px-4 py-2.5 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${
                loginStatus?.success || cookiesSummary?.hasPrimaryAuth
                  ? "bg-emerald-400"
                  : "bg-amber-400"
              }`}
            />
            <span className="text-slate-200 font-semibold">
              {loginStatus?.email
                ? `متصل: ${loginStatus.email}`
                : cookiesSummary?.hasPrimaryAuth
                  ? `الكوكيز مهيأة (${cookiesSummary.cookieCount} عنصر)`
                  : "الكوكيز غير مضبوطة — افتح الإعدادات لإضافتها"}
            </span>
          </span>
          <span className="text-slate-500">|</span>
          <span>
            النموذج: <span className="font-mono text-slate-200">{modelName}</span>
          </span>
          <span className="text-slate-500 hidden sm:inline">|</span>
          <span className="hidden sm:inline">
            التكلفة للدفعة: <span className="font-mono text-emerald-400">${batchCostUsd.toFixed(3)}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 text-slate-400">
          <span className="hidden md:inline">إجمالي السجل:</span>
          <span className="font-bold text-white">{historyItems.length} صورة</span>
          <span className="text-slate-600">•</span>
          <span className="font-mono text-emerald-400">${totalCostUsd.toFixed(3)}</span>
        </div>
      </div>

      {/* Feedback banners */}
      {errorBanner && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-3 text-sm text-red-200">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-red-300 hover:text-white cursor-pointer"
            aria-label="إغلاق التنبيه"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {noticeBanner && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-200">
          <div className="flex items-center gap-2.5">
            <Check className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{noticeBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setNoticeBanner(null)}
            className="text-emerald-300 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {loginStatus && (
        <div
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            loginStatus.success
              ? "border-emerald-500/40 bg-emerald-950/25 text-emerald-200"
              : "border-amber-500/40 bg-amber-950/25 text-amber-200"
          }`}
        >
          <div className="flex items-start gap-2.5">
            {loginStatus.success ? (
              <ShieldCheck className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <p className="font-semibold">{loginStatus.message}</p>
              <p className="text-xs opacity-80">
                حالة الإطار داخل الأداة: {loginStatus.iframeFound ? "جاهز للاستخدام" : "غير ظاهر"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLoginStatus(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Composer Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Prompt Card */}
        <section className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white">وصف الصورة (Prompt)</h2>
              <p className="text-xs text-slate-400">وضع حر بدون أي نمط إجباري — طول النص مفتوح بالكامل</p>
            </div>
            <button
              type="button"
              onClick={handleCopyPrompt}
              disabled={!prompt.trim()}
              className="min-h-[36px] flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-white disabled:opacity-40 transition cursor-pointer"
            >
              {copiedPrompt ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>تم النسخ</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-400" />
                  <span>نسخ النص</span>
                </>
              )}
            </button>
          </div>

          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="اكتب وصفاً تفصيلياً للصورة التي تريد إنشاءها بأي لغة أو أسلوب... لا يوجد حد أقصى لعدد الكلمات."
            rows={7}
            className="w-full flex-1 rounded-xl border border-slate-700/80 bg-slate-950 p-4 text-sm text-white placeholder-slate-500 leading-relaxed focus:border-emerald-500 focus:outline-none resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 pt-1">
            <div className="flex items-center gap-4">
              <span>
                الكلمات: <strong className="text-slate-200 font-mono">{wordCount}</strong>
              </span>
              <span>
                الأحرف: <strong className="text-slate-200 font-mono">{charCount}</strong>
              </span>
            </div>
            <span className="text-slate-500">يتم الحفظ التلقائي للمسودة محلياً</span>
          </div>
        </section>

        {/* Reference Files Uploader Card (All File Types) */}
        <section className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white">الملفات والصور المرجعية (غير محدود)</h2>
              <p className="text-xs text-slate-400">
                {references.length > 0
                  ? `تم إرفاق ${references.length} ${references.length === 1 ? "ملف" : "ملفات"}`
                  : "اضغط لاختيار أي نوع ملف أو اسحبه وأفلته هنا"}
              </p>
            </div>
            {references.length > 0 && (
              <button
                type="button"
                onClick={() => setReferences([])}
                className="min-h-[34px] text-xs font-semibold text-red-300 hover:text-red-200 px-2.5 py-1 rounded-lg border border-red-900/50 bg-red-950/30 cursor-pointer"
              >
                حذف الكل
              </button>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition cursor-pointer ${
              isDragging
                ? "border-emerald-400 bg-emerald-500/10"
                : "border-slate-700 bg-slate-950/80 hover:border-emerald-500/50 hover:bg-slate-950"
            }`}
          >
            <Upload className="h-6 w-6 text-emerald-400 mb-2" />
            <p className="text-xs sm:text-sm font-semibold text-slate-200">
              اضغط لاختيار ملفات من جهازك أو اسحبها هنا
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              جميع أنواع الملفات مدعومة (صور، PDF، نصوص، مستندات، إلخ) — عدد غير محدود
            </p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  handleFilesSelected(e.target.files);
                  e.target.value = "";
                }
              }}
            />
          </div>

          {references.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pt-1">
              {references.map((ref) => (
                <div
                  key={ref.id}
                  className="group relative overflow-hidden rounded-xl border border-slate-700 bg-slate-950 flex flex-col"
                >
                  {ref.isImage && ref.previewUrl ? (
                    <button
                      type="button"
                      onClick={() => {
                        const imgRefs = references.filter((r) => r.isImage && r.previewUrl);
                        const idx = imgRefs.findIndex((r) => r.id === ref.id);
                        openPreview(
                          imgRefs.map((r) => ({
                            imageUrl: r.previewUrl,
                            prompt: `ملف مرجعي: ${r.name}`,
                            aspectRatio: "مرجع",
                            fileName: r.name,
                            sizeBytes: r.sizeBytes,
                            canUseAsRef: false,
                          })),
                          Math.max(0, idx)
                        );
                      }}
                      className="flex items-center justify-center bg-slate-950 p-1.5 min-h-[84px] max-h-[120px] cursor-pointer"
                      title="معاينة الصورة المرجعية"
                    >
                      <img
                        src={ref.previewUrl}
                        alt={ref.name}
                        className="max-h-[108px] w-auto max-w-full object-contain rounded-md"
                      />
                    </button>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1.5 p-3 min-h-[84px] text-center">
                      <FileText className="h-6 w-6 text-emerald-400 shrink-0" />
                      <span className="text-[11px] text-slate-200 font-semibold break-all line-clamp-2">
                        {ref.name}
                      </span>
                      {ref.sizeBytes ? (
                        <span className="text-[10px] text-slate-500 font-mono">
                          {formatBytes(ref.sizeBytes)}
                        </span>
                      ) : null}
                    </div>
                  )}

                  {ref.isImage && (
                    <div className="border-t border-slate-800 px-2 py-1 text-[10px] text-slate-400 truncate text-center">
                      {ref.name}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveReference(ref.id);
                    }}
                    className="absolute top-1 left-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-950/90 text-red-300 border border-slate-700 hover:bg-red-600 hover:text-white transition cursor-pointer"
                    title="إزالة الملف"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Aspect Ratios (All 10 Options) */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-white">الأبعاد ونسبة العرض إلى الارتفاع</h2>
            <p className="text-xs text-slate-400">جميع الأبعاد العشرة المتوفرة داخل أداة Gemini Canvas</p>
          </div>
          <span className="text-xs text-emerald-300 font-semibold font-mono">
            المختار: {aspectRatio}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
          {GEMINI_CANVAS_ASPECT_RATIOS.map((ratio) => {
            const isSelected = aspectRatio === ratio.id;
            return (
              <button
                key={ratio.id}
                type="button"
                onClick={() => setAspectRatio(ratio.id)}
                className={`min-h-[74px] flex flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 transition cursor-pointer ${
                  isSelected
                    ? "border-emerald-400 bg-emerald-500/15 text-white shadow-sm shadow-emerald-500/10"
                    : "border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600 hover:text-slate-200"
                }`}
              >
                <div className="flex h-7 items-center justify-center">
                  <span
                    className={`block rounded-[3px] border-2 ${
                      RATIO_PREVIEW_CLASSES[ratio.id] || "w-5 h-5"
                    } ${isSelected ? "border-emerald-300 bg-emerald-400/25" : "border-slate-500 bg-slate-800/60"}`}
                  />
                </div>
                <span className="text-xs font-mono font-bold leading-none">{ratio.id}</span>
                <span className="text-[11px] font-semibold leading-none">{ratio.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Primary Generate Action */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-bold text-white">جاهز لإنشاء دفعة من 6 صور متزامنة</p>
          <p className="text-xs text-slate-400">
            البعد: <span className="text-slate-200 font-mono">{aspectRatio}</span>
            <span className="mx-2 text-slate-600">•</span>
            المراجع: <span className="text-slate-200 font-mono">{references.length}</span>
            <span className="mx-2 text-slate-600">•</span>
            التكلفة التقديرية: <span className="text-emerald-400 font-mono">${batchCostUsd.toFixed(3)}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={handleGenerate}
          disabled={isGenerating || !prompt.trim()}
          className="min-h-[48px] flex items-center justify-center gap-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-6 py-3 text-sm sm:text-base font-extrabold text-white shadow-lg shadow-emerald-900/30 transition active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
        >
          {isGenerating ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>جاري إنشاء 6 صور متزامنة...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-5 w-5" />
              <span>إنشاء 6 صور متزامنة الآن</span>
            </>
          )}
        </button>
      </section>

      {/* Live 6-Slot Batch Progress */}
      {activeJob && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                {isGenerating && <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />}
                <span>الدفعة الحالية ({activeJob.completedCount}/6 صور)</span>
              </h2>
              <p className="text-xs text-slate-400">{activeJob.statusMessage}</p>
            </div>
            <span className="text-xs font-mono text-slate-400">
              {activeJob.aspectRatio} • {activeJob.referenceCount} مراجع
            </span>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${Math.max(isGenerating ? 10 : 0, (activeJob.completedCount / 6) * 100)}%` }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeJob.slots.map((slot) => {
              const completedBatchEntries: PreviewEntry[] = activeJob.slots
                .filter((s) => s.status === "completed" && s.imageUrl)
                .map((s) => ({
                  imageUrl: s.imageUrl!,
                  prompt: activeJob.prompt,
                  aspectRatio: activeJob.aspectRatio,
                  fileName: `canvas_${activeJob.id}_${s.slotIndex}.jpg`,
                  width: s.width,
                  height: s.height,
                  sizeBytes: s.sizeBytes,
                  canUseAsRef: true,
                }));
              const batchPreviewIndex = completedBatchEntries.findIndex(
                (entry) => entry.imageUrl === slot.imageUrl
              );

              return (
                <div
                  key={slot.slotIndex}
                  className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 flex flex-col"
                >
                  <div className="relative bg-slate-950 flex items-center justify-center p-2 min-h-[200px]">
                    {slot.status === "completed" && slot.imageUrl ? (
                      <button
                        type="button"
                        onClick={() => openPreview(completedBatchEntries, Math.max(0, batchPreviewIndex))}
                        className="w-full flex items-center justify-center cursor-pointer"
                        title="اضغط للمعاينة الكاملة"
                      >
                        <img
                          src={slot.imageUrl}
                          alt={`صورة ${slot.slotIndex}`}
                          className="w-full h-auto max-h-[70vh] sm:max-h-[520px] object-contain rounded-xl mx-auto hover:opacity-95 transition"
                        />
                      </button>
                    ) : slot.status === "failed" ? (
                      <div className="p-6 text-center space-y-1.5">
                        <AlertCircle className="h-6 w-6 text-red-400 mx-auto" />
                        <span className="block text-xs text-red-300">فشلت #{slot.slotIndex}</span>
                      </div>
                    ) : (
                      <div className="p-6 text-center space-y-2">
                        <Loader2 className="h-6 w-6 animate-spin text-emerald-400 mx-auto" />
                        <span className="block text-xs text-slate-400">
                          {slot.status === "queued" ? `انتظار #${slot.slotIndex}` : `جاري #${slot.slotIndex}`}
                        </span>
                      </div>
                    )}
                    <span className="pointer-events-none absolute top-3 right-3 rounded-lg bg-slate-950/80 border border-slate-700/80 px-2 py-0.5 text-[11px] font-bold text-slate-200">
                      #{slot.slotIndex}
                    </span>
                  </div>

                  {slot.status === "completed" && slot.imageUrl && (
                    <div className="flex items-center justify-between gap-1.5 border-t border-slate-800 p-2">
                      <button
                        type="button"
                        onClick={() => openPreview(completedBatchEntries, Math.max(0, batchPreviewIndex))}
                        className="min-h-[36px] flex items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-900 hover:border-emerald-500/50 text-xs font-semibold text-slate-200 px-3 cursor-pointer"
                        title="معاينة الصورة"
                      >
                        <Eye className="h-3.5 w-3.5 text-emerald-400" />
                        <span>معاينة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleAddGeneratedAsReference(
                            slot.imageUrl!,
                            `batch_${activeJob.id}_${slot.slotIndex}.jpg`
                          )
                        }
                        className="min-h-[36px] flex-1 flex items-center justify-center gap-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 hover:bg-emerald-500/25 text-xs font-bold text-emerald-300 py-1.5 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>كمرجع</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadImage(slot.imageUrl!, `canvas_${activeJob.id}_${slot.slotIndex}.jpg`)
                        }
                        className="min-h-[36px] flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 px-2.5 cursor-pointer"
                        title="تحميل الصورة"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Persistent Published Gallery */}
      <section className="space-y-4 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
              <ImageIcon className="h-5 w-5 text-emerald-400" />
              <span>معرض الصور المنشأة ({historyItems.length})</span>
            </h2>
            <p className="text-xs text-slate-400">
              جميع الصور الحقيقية المحفوظة على الخادم والجاهزة لإعادة الاستخدام أو التحميل
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadHistory()}
              className="min-h-[38px] flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoadingHistory ? "animate-spin" : ""}`} />
              <span>تحديث</span>
            </button>

            {historyItems.length > 0 && !confirmClearHistory && (
              <button
                type="button"
                onClick={() => setConfirmClearHistory(true)}
                className="min-h-[38px] flex items-center gap-1.5 rounded-xl border border-red-900/50 bg-red-950/30 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-900/40 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف سجل الصور</span>
              </button>
            )}

            {confirmClearHistory && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="min-h-[38px] rounded-xl bg-red-600 hover:bg-red-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  تأكيد الحذف
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearHistory(false)}
                  className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>
        </div>

        {isLoadingHistory ? (
          <div className="flex items-center justify-center py-14 text-slate-400 gap-2 text-sm">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
            <span>جاري تحميل المعرض...</span>
          </div>
        ) : historyItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 py-14 px-6 text-center space-y-2">
            <ImageIcon className="h-10 w-10 text-slate-600 mx-auto" />
            <p className="text-sm font-bold text-slate-300">لا توجد صور منشأة بعد</p>
            <p className="text-xs text-slate-500">
              اكتب وصفك بالأعلى واختر الأبعاد ثم اضغط &quot;إنشاء 6 صور متزامنة الآن&quot; ليظهر الإنتاج هنا مباشرة.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
            {historyItems.map((item, idx) => {
              const galleryEntries: PreviewEntry[] = historyItems.map((h) => ({
                imageUrl: h.imageUrl,
                prompt: h.prompt,
                aspectRatio: h.aspectRatio,
                fileName: h.fileName,
                width: h.width,
                height: h.height,
                sizeBytes: h.sizeBytes,
                canUseAsRef: true,
              }));

              return (
                <article
                  key={item.id}
                  className="group overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 flex flex-col"
                >
                  <div className="relative bg-slate-950 p-2 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => openPreview(galleryEntries, idx)}
                      className="w-full flex items-center justify-center cursor-pointer"
                      title="اضغط للمعاينة الكاملة"
                    >
                      <img
                        src={item.imageUrl}
                        alt={item.prompt.slice(0, 80)}
                        loading="lazy"
                        className="w-full h-auto max-h-[70vh] sm:max-h-[520px] object-contain rounded-xl mx-auto transition duration-200 group-hover:opacity-95"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => openPreview(galleryEntries, idx)}
                      className="absolute bottom-3 left-3 flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950/85 text-white border border-slate-700 hover:border-emerald-400 hover:text-emerald-300 transition cursor-pointer"
                      title="معاينة وتكبير"
                    >
                      <ZoomIn className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="p-3.5 flex flex-col gap-3 flex-1">
                    <p className="text-xs text-slate-200 line-clamp-2 leading-relaxed flex-1">
                      {item.prompt}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono">
                      <span>{item.aspectRatio}</span>
                      <span>
                        {item.width && item.height ? `${item.width}×${item.height}` : formatBytes(item.sizeBytes)}
                      </span>
                      <span>{new Date(item.createdAt).toLocaleDateString("ar-EG")}</span>
                    </div>

                    <div className="flex items-center gap-2 pt-1 border-t border-slate-800/80">
                      <button
                        type="button"
                        onClick={() => openPreview(galleryEntries, idx)}
                        className="min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs font-semibold text-slate-200 hover:border-emerald-500/50 transition cursor-pointer"
                        title="معاينة الصورة"
                      >
                        <Eye className="h-3.5 w-3.5 text-emerald-400" />
                        <span>معاينة</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAddGeneratedAsReference(item.imageUrl, item.fileName)}
                        className="min-h-[38px] flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25 transition cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>كمرجع</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => downloadImage(item.imageUrl, item.fileName)}
                        className="min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs font-semibold text-slate-200 hover:border-slate-500 transition cursor-pointer"
                        title="تحميل الصورة"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteHistoryItem(item.id)}
                        disabled={deletingItemId === item.id}
                        className="min-h-[38px] flex items-center justify-center rounded-xl border border-slate-800 bg-slate-950 px-3 text-slate-400 hover:border-red-500/40 hover:text-red-300 transition disabled:opacity-40 cursor-pointer"
                        title="حذف الصورة"
                      >
                        {deletingItemId === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Full-Screen Image Preview (Lightbox) Modal */}
      {lightboxItem && lightboxState && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-2 sm:p-4 backdrop-blur-sm"
          onClick={closePreview}
        >
          <div
            className="relative max-w-6xl w-full max-h-[94vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-950 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 sm:px-4 py-2.5">
              <div className="text-xs text-slate-300 font-mono flex flex-wrap items-center gap-2">
                {lightboxState.items.length > 1 && (
                  <span className="text-emerald-300 font-bold">
                    {lightboxState.index + 1} / {lightboxState.items.length}
                  </span>
                )}
                <span>{lightboxItem.aspectRatio}</span>
                {lightboxItem.width && lightboxItem.height ? (
                  <span>• {lightboxItem.width}×{lightboxItem.height}</span>
                ) : null}
                {lightboxItem.sizeBytes ? <span>• {formatBytes(lightboxItem.sizeBytes)}</span> : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-500/50 cursor-pointer"
                  title="تصغير"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="text-xs font-mono text-slate-300 min-w-[44px] text-center">
                  {Math.round(previewZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-500/50 cursor-pointer"
                  title="تكبير"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewZoom(1)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-500/50 cursor-pointer"
                  title="إعادة الحجم الطبيعي"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>

                {lightboxItem.canUseAsRef !== false && (
                  <button
                    type="button"
                    onClick={() => {
                      handleAddGeneratedAsReference(lightboxItem.imageUrl, lightboxItem.fileName);
                      closePreview();
                    }}
                    className="min-h-[36px] flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 text-xs font-bold text-white cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">إضافة كمرجع</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => downloadImage(lightboxItem.imageUrl, lightboxItem.fileName)}
                  className="min-h-[36px] flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">تحميل</span>
                </button>

                <button
                  type="button"
                  onClick={closePreview}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
                  title="إغلاق المعاينة"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="relative flex-1 overflow-auto flex items-center justify-center bg-black p-2 sm:p-4 min-h-[50vh]">
              {lightboxState.items.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewZoom(1);
                    setLightboxState((prev) =>
                      prev
                        ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length }
                        : null
                    );
                  }}
                  className="fixed sm:absolute right-3 top-1/2 -translate-y-1/2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-slate-950/85 border border-slate-700 text-white hover:border-emerald-400 cursor-pointer"
                  title="السابق"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}

              <img
                src={lightboxItem.imageUrl}
                alt={lightboxItem.prompt}
                className="max-h-[76vh] w-auto max-w-full object-contain rounded-lg transition-transform duration-150 origin-center"
                style={{ transform: `scale(${previewZoom})` }}
              />

              {lightboxState.items.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewZoom(1);
                    setLightboxState((prev) =>
                      prev ? { ...prev, index: (prev.index + 1) % prev.items.length } : null
                    );
                  }}
                  className="fixed sm:absolute left-3 top-1/2 -translate-y-1/2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-slate-950/85 border border-slate-700 text-white hover:border-emerald-400 cursor-pointer"
                  title="التالي"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}
            </div>

            <div className="border-t border-slate-800 px-4 py-2.5 text-xs text-slate-300 leading-relaxed max-h-24 overflow-y-auto">
              {lightboxItem.prompt}
            </div>
          </div>
        </div>
      )}

      {/* Cost / Discounts Breakdown Modal */}
      {showCostModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setShowCostModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-extrabold text-white flex items-center gap-2">
                <ReceiptText className="h-5 w-5 text-emerald-400" />
                <span>عرض الخصومات وتفاصيل التكلفة</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowCostModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between rounded-xl bg-slate-950 px-3.5 py-2.5 border border-slate-800">
                <span className="text-slate-400">النموذج</span>
                <span className="font-mono text-white text-xs">{modelName}</span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-slate-950 px-3.5 py-2.5 border border-slate-800">
                <span className="text-slate-400">تكلفة الدفعة (6 صور متزامنة)</span>
                <span className="font-mono font-bold text-emerald-400">${batchCostUsd.toFixed(3)}</span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-slate-950 px-3.5 py-2.5 border border-slate-800">
                <span className="text-slate-400">تكلفة الصورة الواحدة</span>
                <span className="font-mono text-slate-200">${(batchCostUsd / 6).toFixed(4)}</span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-slate-950 px-3.5 py-2.5 border border-slate-800">
                <span className="text-slate-400">عدد الصور المنشأة في المعرض</span>
                <span className="font-mono text-white">{historyItems.length} صورة ({totalBatches} دفعات)</span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-emerald-500/10 px-3.5 py-3 border border-emerald-500/30">
                <span className="font-bold text-emerald-200">الإجمالي التقديري</span>
                <span className="font-mono text-lg font-extrabold text-emerald-300">${totalCostUsd.toFixed(3)}</span>
              </div>
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              تُعرض هذه الأرقام للمطابقة مع جدول الأسعار والخصومات داخل أداة Gemini Canvas نفسها، بينما يتم التنفيذ الفعلي عبر كوكيز حسابك المرتبطة في الإعدادات.
            </p>
          </div>
        </div>
      )}

      {/* Share URL Editor Modal */}
      {showUrlModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setShowUrlModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-extrabold text-white">رابط أداة Gemini Canvas</h3>
              <button
                type="button"
                onClick={() => setShowUrlModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-300">
                رابط المشاركة (Gemini Share URL)
              </label>
              <input
                type="url"
                dir="ltr"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="https://gemini.google.com/share/..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs font-mono text-slate-200 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setUrlDraft(GEMINI_CANVAS_DEFAULT_SHARE_URL)}
                className="text-xs font-semibold text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                استعادة الرابط الافتراضي
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowUrlModal(false)}
                  className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-950 px-4 text-xs font-semibold text-slate-300 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleSaveShareUrl}
                  disabled={isSavingUrl}
                  className="min-h-[38px] flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
                >
                  {isSavingUrl && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>حفظ الرابط</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showPublicShareModal && (
        <PublicShareManager onClose={() => setShowPublicShareModal(false)} />
      )}
    </div>
  );
}
