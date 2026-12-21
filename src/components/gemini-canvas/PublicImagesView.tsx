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
  AlertCircle,
  Image as ImageIcon,
  ShieldOff,
  Eraser,
} from "lucide-react";
import {
  ShareHttpError,
  checkPublicShareStatus,
  clearPublicHistoryApi,
  deletePublicHistoryItemApi,
  fetchPublicHistoryApi,
  fetchPublicJobApi,
  initPublicVisitorSession,
  startPublicGenerationApi,
  type PublicAspectRatioOption,
  type PublicHistoryItem,
  type PublicJob,
} from "../../services/publicShareClient";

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
  width?: number;
  height?: number;
  sizeBytes?: number;
  canUseAsRef?: boolean;
}

interface PublicImagesViewProps {
  shareToken: string;
}

const DEFAULT_ASPECT_RATIOS: PublicAspectRatioOption[] = [
  { id: "1:1", label: "مربع", cssRatio: "1 / 1" },
  { id: "16:9", label: "عريض", cssRatio: "16 / 9" },
  { id: "9:16", label: "ستوري", cssRatio: "9 / 16" },
  { id: "4:3", label: "أفقي", cssRatio: "4 / 3" },
  { id: "3:4", label: "عمودي", cssRatio: "3 / 4" },
  { id: "21:9", label: "سينمائي", cssRatio: "21 / 9" },
  { id: "3:2", label: "كاميرا", cssRatio: "3 / 2" },
  { id: "2:3", label: "ملصق", cssRatio: "2 / 3" },
  { id: "4:5", label: "منشور", cssRatio: "4 / 5" },
  { id: "5:4", label: "لوحة", cssRatio: "5 / 4" },
];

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

const DISABLED_LINK_MESSAGE = "هذا الرابط غير متاح أو تم تعطيله من قِبل المالك.";

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function downloadImage(url: string, index?: number): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = `image-${index ? index + "-" : ""}${Date.now()}.jpg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("تعذر قراءة الملف المرفق."));
    reader.readAsDataURL(file);
  });
}

const visitorStorageKey = (token: string) => `public-share-visitor:${token}`;

function readStoredVisitor(token: string): string {
  try {
    return window.localStorage.getItem(visitorStorageKey(token)) || "";
  } catch {
    return "";
  }
}

function storeVisitor(token: string, id: string): void {
  try {
    window.localStorage.setItem(visitorStorageKey(token), id);
  } catch {
    // storage unavailable (private mode); session stays in memory only
  }
}

export default function PublicImagesView({ shareToken }: PublicImagesViewProps) {
  const [linkState, setLinkState] = useState<"checking" | "active" | "disabled">("checking");
  const [disabledMessage, setDisabledMessage] = useState<string>(DISABLED_LINK_MESSAGE);
  const [aspectRatios, setAspectRatios] = useState<PublicAspectRatioOption[]>(DEFAULT_ASPECT_RATIOS);

  const visitorSessionRef = useRef<string>("");
  const pollTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const topSectionRef = useRef<HTMLDivElement | null>(null);

  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState("1:1");
  const [references, setReferences] = useState<ReferenceItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [activeJob, setActiveJob] = useState<PublicJob | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);

  const [historyItems, setHistoryItems] = useState<PublicHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);

  const [lightboxState, setLightboxState] = useState<{
    items: PreviewEntry[];
    index: number;
  } | null>(null);
  const [previewZoom, setPreviewZoom] = useState(1);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => stopPolling();
  }, [stopPolling]);

  const markDisabled = useCallback(
    (msg?: string) => {
      stopPolling();
      setIsGenerating(false);
      setDisabledMessage(msg || DISABLED_LINK_MESSAGE);
      setLinkState("disabled");
    },
    [stopPolling]
  );

  const loadHistory = useCallback(
    async (sessionId: string) => {
      if (!sessionId) return;
      setIsLoadingHistory(true);
      try {
        const res = await fetchPublicHistoryApi(shareToken, sessionId);
        setHistoryItems(Array.isArray(res.items) ? res.items : []);
      } catch (err: any) {
        if (err instanceof ShareHttpError && err.status === 403) {
          markDisabled(err.message);
        }
      } finally {
        setIsLoadingHistory(false);
      }
    },
    [shareToken, markDisabled]
  );

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      setLinkState("checking");
      try {
        const status = await checkPublicShareStatus(shareToken);
        if (cancelled) return;
        if (!status.active) {
          markDisabled(DISABLED_LINK_MESSAGE);
          return;
        }
        if (Array.isArray(status.aspectRatios) && status.aspectRatios.length > 0) {
          setAspectRatios(status.aspectRatios);
        }
        const sessionRes = await initPublicVisitorSession(
          shareToken,
          visitorSessionRef.current || readStoredVisitor(shareToken) || undefined
        );
        if (cancelled) return;
        visitorSessionRef.current = sessionRes.visitorSession;
        storeVisitor(shareToken, sessionRes.visitorSession);
        setLinkState("active");
        await loadHistory(sessionRes.visitorSession);
      } catch (err: any) {
        if (cancelled) return;
        markDisabled(err?.message || DISABLED_LINK_MESSAGE);
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [shareToken, loadHistory, markDisabled]);

  const charCount = prompt.length;
  const wordCount = useMemo(() => {
    const trimmed = prompt.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [prompt]);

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

  const handleCopyPrompt = async () => {
    if (!prompt.trim()) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      setErrorBanner("تعذر نسخ النص تلقائياً.");
    }
  };

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    setErrorBanner(null);

    const added: ReferenceItem[] = [];
    for (const file of list) {
      if (file.size > 8 * 1024 * 1024) {
        setErrorBanner(`الملف "${file.name}" يتجاوز الحد الأقصى المسموح (8 ميجابايت).`);
        continue;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const mimeType = file.type || "application/octet-stream";
        const isImage = mimeType.startsWith("image/") || dataUrl.startsWith("data:image/");
        added.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
          name: file.name || "ملف مرفق",
          mimeType,
          isImage,
          sizeBytes: file.size,
          previewUrl: isImage ? dataUrl : "",
          dataUrl,
        });
      } catch {
        setErrorBanner(`تعذر قراءة الملف "${file.name}".`);
      }
    }

    if (added.length > 0) {
      setReferences((prev) => [...prev, ...added]);
    }
  }, []);

  const handleRemoveReference = (id: string) => {
    setReferences((prev) => prev.filter((item) => item.id !== id));
  };

  const handleUseAsReference = (imageUrl: string, label?: string) => {
    setReferences((prev) => {
      if (prev.some((r) => r.imageUrl === imageUrl)) return prev;
      return [
        ...prev,
        {
          id: `ref_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: label || "صورة مرجعية",
          mimeType: "image/jpeg",
          isImage: true,
          previewUrl: imageUrl,
          imageUrl,
        },
      ];
    });
    setNoticeBanner("تمت إضافة الصورة إلى المرفقات المرجعية.");
    setTimeout(() => setNoticeBanner(null), 2500);
    topSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleClearForm = () => {
    setPrompt("");
    setReferences([]);
    setErrorBanner(null);
    setNoticeBanner(null);
  };

  const pollJob = useCallback(
    (jobId: string, sessionId: string) => {
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        try {
          const res = await fetchPublicJobApi(shareToken, sessionId, jobId);
          const nextJob = res.job;
          setActiveJob(nextJob);
          if (nextJob.finishedAt || ["completed", "partial", "failed"].includes(nextJob.status)) {
            stopPolling();
            setIsGenerating(false);
            if (nextJob.completedCount > 0) {
              await loadHistory(sessionId);
            }
            if (nextJob.status === "failed") {
              setErrorBanner(nextJob.statusMessage || "تعذر إكمال إنشاء الصور حالياً.");
            }
          }
        } catch (err: any) {
          if (err instanceof ShareHttpError && err.status === 403) {
            markDisabled(err.message);
          } else {
            stopPolling();
            setIsGenerating(false);
            setErrorBanner(err?.message || "انقطع الاتصال أثناء متابعة الطلب.");
          }
        }
      }, 1000);
    },
    [shareToken, stopPolling, loadHistory, markDisabled]
  );

  const handleGenerate = async () => {
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) {
      setErrorBanner("يرجى كتابة وصف الصورة أولاً.");
      return;
    }

    let sessionId = visitorSessionRef.current;
    if (!sessionId) {
      try {
        const s = await initPublicVisitorSession(shareToken);
        sessionId = s.visitorSession;
        visitorSessionRef.current = sessionId;
        storeVisitor(shareToken, sessionId);
      } catch (err: any) {
        if (err instanceof ShareHttpError && err.status === 403) {
          markDisabled(err.message);
          return;
        }
        setErrorBanner(err?.message || "تعذر بدء الجلسة. يرجى تحديث الصفحة.");
        return;
      }
    }

    setErrorBanner(null);
    setNoticeBanner(null);
    setIsGenerating(true);
    try {
      const res = await startPublicGenerationApi(shareToken, sessionId, {
        prompt: trimmedPrompt,
        aspectRatio,
        referenceImages: references.map((r) => ({
          name: r.name,
          dataUrl: r.dataUrl,
          imageUrl: r.imageUrl,
        })),
      });
      setActiveJob(res.job);
      pollJob(res.jobId, sessionId);
    } catch (err: any) {
      setIsGenerating(false);
      if (err instanceof ShareHttpError && err.status === 403) {
        markDisabled(err.message);
      } else {
        setErrorBanner(err?.message || "تعذر بدء إنشاء الصور حالياً.");
      }
    }
  };

  const handleDeleteHistoryItem = async (id: string) => {
    const sessionId = visitorSessionRef.current;
    if (!sessionId) return;
    setDeletingItemId(id);
    try {
      await deletePublicHistoryItemApi(shareToken, sessionId, id);
      setHistoryItems((prev) => prev.filter((item) => item.id !== id));
    } catch (err: any) {
      if (err instanceof ShareHttpError && err.status === 403) {
        markDisabled(err.message);
      } else {
        setErrorBanner(err?.message || "تعذر حذف الصورة.");
      }
    } finally {
      setDeletingItemId(null);
    }
  };

  const handleClearHistory = async () => {
    const sessionId = visitorSessionRef.current;
    if (!sessionId) return;
    setConfirmClearHistory(false);
    try {
      await clearPublicHistoryApi(shareToken, sessionId);
      setHistoryItems([]);
      setNoticeBanner("تم مسح معرض الصور الخاص بك.");
      setTimeout(() => setNoticeBanner(null), 2500);
    } catch (err: any) {
      if (err instanceof ShareHttpError && err.status === 403) {
        markDisabled(err.message);
      } else {
        setErrorBanner(err?.message || "تعذر مسح معرض الصور.");
      }
    }
  };

  const activeJobCompletedEntries = useMemo<PreviewEntry[]>(() => {
    if (!activeJob) return [];
    return activeJob.slots
      .filter((s) => s.status === "completed" && s.imageUrl)
      .map((s) => ({
        imageUrl: s.imageUrl!,
        prompt: activeJob.prompt,
        aspectRatio: activeJob.aspectRatio,
        width: s.width,
        height: s.height,
        sizeBytes: s.sizeBytes,
        canUseAsRef: true,
      }));
  }, [activeJob]);

  const historyPreviewEntries = useMemo<PreviewEntry[]>(() => {
    return historyItems.map((item) => ({
      imageUrl: item.imageUrl,
      prompt: item.prompt,
      aspectRatio: item.aspectRatio,
      width: item.width,
      height: item.height,
      sizeBytes: item.sizeBytes,
      canUseAsRef: true,
    }));
  }, [historyItems]);

  if (linkState === "checking") {
    return (
      <div
        className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-6 text-center"
        dir="rtl"
      >
        <div className="p-4 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 mb-3">
          <Loader2 className="h-8 w-8 text-emerald-400 animate-spin" />
        </div>
        <p className="text-sm font-bold text-slate-200">جاري تجهيز استوديو إنشاء الصور...</p>
      </div>
    );
  }

  if (linkState === "disabled") {
    return (
      <div
        className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6"
        dir="rtl"
      >
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/90 p-8 text-center space-y-4 shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <ShieldOff className="h-7 w-7" />
          </div>
          <h1 className="text-lg sm:text-xl font-extrabold text-white">الرابط غير متاح</h1>
          <p className="text-sm text-slate-400 leading-relaxed">{disabledMessage}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 selection:bg-emerald-500/30 selection:text-emerald-300">
      <div
        ref={topSectionRef}
        className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6"
        dir="rtl"
      >
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800/80 pb-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                استوديو إنشاء الصور
              </h1>
              <p className="text-xs sm:text-sm text-slate-400">
                اكتب وصفك وأرفق الملفات المرجعية واختر المقاس المناسب لإنشاء صور عالية الدقة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClearForm}
            className="self-start sm:self-auto min-h-[40px] flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-300 hover:border-red-500/40 hover:text-red-300 transition cursor-pointer whitespace-nowrap"
          >
            <Eraser className="h-4 w-4" />
            <span>مسح الحقول</span>
          </button>
        </header>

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
              aria-label="إغلاق الإشعار"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-white">وصف الصورة</h2>
                <p className="text-xs text-slate-400">اكتب تفاصيل المشهد والإضاءة والأسلوب بحرية</p>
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
                    <span>نسخ الوصف</span>
                  </>
                )}
              </button>
            </div>

            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="مثال: مدينة مستقبلية وقت الغروب، إضاءة سينمائية دافئة، تفاصيل دقيقة..."
              rows={7}
              maxLength={4000}
              className="w-full flex-1 resize-y rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm sm:text-base text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/60 focus:outline-none leading-relaxed"
            />

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>
                الكلمات: <span className="font-bold text-slate-200">{wordCount}</span>
              </span>
              <span>
                الأحرف: <span className="font-bold text-slate-200">{charCount}</span> / 4000
              </span>
            </div>
          </section>

          <section className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-white">الملفات المرجعية</h2>
                <p className="text-xs text-slate-400">يمكنك إرفاق صور أو ملفات مرجعية اختيارياً</p>
              </div>
              {references.length > 0 && (
                <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                  {references.length} مرفق
                </span>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  addFiles(e.target.files);
                }
                e.currentTarget.value = "";
              }}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files) addFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition flex flex-col items-center justify-center gap-2 ${
                isDragging
                  ? "border-emerald-400 bg-emerald-500/10"
                  : "border-slate-700 bg-slate-950/70 hover:border-emerald-500/50 hover:bg-slate-950"
              }`}
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 border border-slate-800 text-emerald-400">
                <Upload className="h-5 w-5" />
              </div>
              <p className="text-xs sm:text-sm font-bold text-slate-200">
                اضغط لاختيار ملفات أو اسحبها هنا
              </p>
              <p className="text-[11px] text-slate-500">يدعم جميع أنواع الملفات (حتى 8MB للملف)</p>
            </div>

            {references.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pt-1">
                {references.map((ref) => (
                  <div
                    key={ref.id}
                    className="group relative rounded-xl border border-slate-800 bg-slate-950 overflow-hidden"
                  >
                    {ref.isImage && ref.previewUrl ? (
                      <div className="aspect-square bg-slate-900 flex items-center justify-center p-1">
                        <img
                          src={ref.previewUrl}
                          alt={ref.name}
                          className="h-full w-full object-contain rounded-lg"
                        />
                      </div>
                    ) : (
                      <div className="aspect-square flex flex-col items-center justify-center p-2 text-center gap-1.5 bg-slate-900/60">
                        <FileText className="h-7 w-7 text-emerald-400 shrink-0" />
                        <span className="text-[10px] font-semibold text-slate-300 line-clamp-2 break-all">
                          {ref.name}
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveReference(ref.id);
                      }}
                      className="absolute top-1.5 left-1.5 flex h-6 w-6 items-center justify-center rounded-lg bg-slate-950/90 border border-slate-700 text-slate-200 hover:bg-red-600 hover:border-red-500 transition cursor-pointer"
                      aria-label="إزالة المرفق"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>

                    <div className="px-2 py-1 border-t border-slate-800/80 text-[10px] text-slate-400 truncate">
                      {ref.name}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white">أبعاد الصورة</h2>
              <p className="text-xs text-slate-400">اختر المقاس المناسب قبل بدء الإنشاء</p>
            </div>
            <span className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-mono font-bold text-emerald-400">
              {aspectRatio}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
            {aspectRatios.map((r) => {
              const selected = aspectRatio === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setAspectRatio(r.id)}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border p-2.5 transition cursor-pointer ${
                    selected
                      ? "border-emerald-500 bg-emerald-500/15 text-white shadow-md shadow-emerald-500/10"
                      : "border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600 hover:text-slate-200"
                  }`}
                >
                  <div className="h-7 flex items-center justify-center">
                    <span
                      className={`rounded-[3px] border-2 ${
                        RATIO_PREVIEW_CLASSES[r.id] || "w-5 h-5"
                      } ${selected ? "border-emerald-400 bg-emerald-400/20" : "border-slate-600"}`}
                    />
                  </div>
                  <span className="text-[11px] font-mono font-bold leading-none">{r.id}</span>
                  <span className="text-[10px] opacity-80 leading-none">{r.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
            <p className="text-xs text-slate-400">
              يتم إنشاء دفعة من 6 صور في كل طلب وعرضها كاملة بدون اقتصاص.
            </p>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating || !prompt.trim()}
              className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-7 py-3 text-sm sm:text-base font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition cursor-pointer shadow-lg shadow-emerald-500/20 whitespace-nowrap"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>جاري الإنشاء...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-5 w-5" />
                  <span>إنشاء الصور الآن</span>
                </>
              )}
            </button>
          </div>
        </section>

        {activeJob && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  {isGenerating && <Loader2 className="h-4 w-4 text-emerald-400 animate-spin" />}
                  <h2 className="text-sm sm:text-base font-bold text-white">
                    {activeJob.statusMessage}
                  </h2>
                </div>
                <p className="text-xs text-slate-400">
                  المقاس: <span className="font-mono text-slate-200">{activeJob.aspectRatio}</span>{" "}
                  • المكتملة:{" "}
                  <span className="font-bold text-emerald-400">{activeJob.completedCount}/6</span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeJob.slots.map((slot) => {
                const completedIndex = activeJobCompletedEntries.findIndex(
                  (e) => e.imageUrl === slot.imageUrl
                );
                return (
                  <div
                    key={slot.slotIndex}
                    className="rounded-2xl border border-slate-800 bg-slate-950 overflow-hidden flex flex-col"
                  >
                    {slot.status === "completed" && slot.imageUrl ? (
                      <>
                        <div
                          onClick={() =>
                            completedIndex >= 0 &&
                            openPreview(activeJobCompletedEntries, completedIndex)
                          }
                          className="flex items-center justify-center bg-slate-950 p-2 cursor-zoom-in min-h-[220px]"
                        >
                          <img
                            src={slot.imageUrl}
                            alt={`صورة ${slot.slotIndex + 1}`}
                            decoding="async"
                            className="w-full h-auto max-h-[70vh] sm:max-h-[520px] object-contain rounded-xl"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-slate-900/60 p-2.5">
                          <span className="text-[11px] font-bold text-slate-400">
                            صورة {slot.slotIndex + 1}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                completedIndex >= 0 &&
                                openPreview(activeJobCompletedEntries, completedIndex)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-white cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>معاينة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUseAsReference(slot.imageUrl!, `مرجع ${slot.slotIndex + 1}`)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-teal-500/50 hover:text-white cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>كمرجع</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadImage(slot.imageUrl!, slot.slotIndex + 1)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>تحميل</span>
                            </button>
                          </div>
                        </div>
                      </>
                    ) : slot.status === "failed" ? (
                      <div className="min-h-[220px] flex flex-col items-center justify-center p-6 text-center gap-2 text-slate-400">
                        <AlertCircle className="h-7 w-7 text-red-400/80" />
                        <span className="text-xs font-semibold text-red-300">
                          تعذر إنشاء هذه الصورة
                        </span>
                      </div>
                    ) : (
                      <div className="min-h-[220px] flex flex-col items-center justify-center p-6 text-center gap-2 text-slate-400">
                        <Loader2 className="h-7 w-7 text-emerald-400 animate-spin" />
                        <span className="text-xs font-semibold">
                          {slot.status === "generating" ? "جاري الحصول على الصورة..." : "في الانتظار..."}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950 border border-slate-800 text-emerald-400">
                <ImageIcon className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-white">معرض صورك</h2>
                <p className="text-xs text-slate-400">
                  الصور التي قمت بإنشائها في هذه الجلسة ({historyItems.length})
                </p>
              </div>
            </div>

            {historyItems.length > 0 && (
              <div>
                {!confirmClearHistory ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-400 hover:border-red-500/40 hover:text-red-300 transition cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>مسح المعرض</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleClearHistory}
                      className="rounded-lg bg-red-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-400 cursor-pointer"
                    >
                      تأكيد المسح
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(false)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-300 cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {isLoadingHistory ? (
            <div className="flex items-center justify-center py-12 gap-2 text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span className="text-xs font-semibold">جاري تحميل صورك...</span>
            </div>
          ) : historyItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 py-12 px-4 text-center space-y-2">
              <ImageIcon className="h-8 w-8 text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-300">لا توجد صور في معرضك بعد</p>
              <p className="text-xs text-slate-500">
                اكتب وصفاً واضغط على «إنشاء الصور الآن» لتظهر صورك هنا بشكل كامل.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {historyItems.map((item, idx) => (
                <article
                  key={item.id}
                  className="rounded-2xl border border-slate-800 bg-slate-950 overflow-hidden flex flex-col"
                >
                  <div
                    onClick={() => openPreview(historyPreviewEntries, idx)}
                    className="flex items-center justify-center bg-slate-950 p-2 cursor-zoom-in min-h-[220px]"
                  >
                    <img
                      src={item.imageUrl}
                      alt={item.prompt}
                      loading="lazy"
                      className="w-full h-auto max-h-[70vh] sm:max-h-[520px] object-contain rounded-xl"
                    />
                  </div>
                  <div className="border-t border-slate-800/80 bg-slate-900/60 p-3 space-y-2.5 flex-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                        {item.prompt}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                        <span>{item.aspectRatio}</span>
                        {item.width && item.height ? (
                          <span>
                            • {item.width}×{item.height}
                          </span>
                        ) : null}
                        {item.sizeBytes ? <span>• {formatBytes(item.sizeBytes)}</span> : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => openPreview(historyPreviewEntries, idx)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-white cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>معاينة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUseAsReference(item.imageUrl, "صورة مرجعية")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-teal-500/50 hover:text-white cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>كمرجع</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadImage(item.imageUrl, idx + 1)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>تحميل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteHistoryItem(item.id)}
                        disabled={deletingItemId === item.id}
                        className="mr-auto inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-400 hover:border-red-500/40 hover:text-red-300 disabled:opacity-50 cursor-pointer"
                        aria-label="حذف الصورة"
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
              ))}
            </div>
          )}
        </section>
      </div>

      {lightboxState && lightboxItem && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/95 backdrop-blur-md"
          dir="rtl"
          onClick={(e) => {
            if (e.target === e.currentTarget) closePreview();
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <span className="font-mono font-bold text-emerald-400">
                {lightboxState.index + 1} / {lightboxState.items.length}
              </span>
              <span className="text-slate-600">|</span>
              <span className="font-mono">{lightboxItem.aspectRatio}</span>
              {lightboxItem.width && lightboxItem.height ? (
                <span className="hidden sm:inline font-mono text-slate-400">
                  ({lightboxItem.width}×{lightboxItem.height})
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-slate-200 hover:text-white cursor-pointer"
                aria-label="تصغير"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewZoom(1)}
                className="min-w-[54px] h-8 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs font-mono font-bold text-slate-200 hover:text-white cursor-pointer"
              >
                {Math.round(previewZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setPreviewZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-slate-200 hover:text-white cursor-pointer"
                aria-label="تكبير"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewZoom(1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-slate-200 hover:text-white cursor-pointer"
                aria-label="إعادة الضبط"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              {lightboxItem.canUseAsRef && (
                <button
                  type="button"
                  onClick={() => {
                    handleUseAsReference(lightboxItem.imageUrl, "صورة مرجعية");
                    closePreview();
                  }}
                  className="hidden sm:inline-flex items-center gap-1 h-8 rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs font-semibold text-slate-200 hover:border-teal-500/50 hover:text-white cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>+ كمرجع</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => downloadImage(lightboxItem.imageUrl, lightboxState.index + 1)}
                className="inline-flex items-center gap-1 h-8 rounded-lg bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تحميل</span>
              </button>
              <button
                type="button"
                onClick={closePreview}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-slate-300 hover:text-white cursor-pointer"
                aria-label="إغلاق المعاينة"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            className="relative flex-1 overflow-auto flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) closePreview();
            }}
          >
            {lightboxState.items.length > 1 && (
              <>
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
                  className="fixed right-3 sm:right-5 top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-slate-700 bg-slate-900/90 text-white hover:border-emerald-500/60 transition cursor-pointer"
                  aria-label="الصورة السابقة"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewZoom(1);
                    setLightboxState((prev) =>
                      prev ? { ...prev, index: (prev.index + 1) % prev.items.length } : null
                    );
                  }}
                  className="fixed left-3 sm:left-5 top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-slate-700 bg-slate-900/90 text-white hover:border-emerald-500/60 transition cursor-pointer"
                  aria-label="الصورة التالية"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              </>
            )}

            <img
              src={lightboxItem.imageUrl}
              alt={lightboxItem.prompt}
              style={{ transform: `scale(${previewZoom})` }}
              className="max-h-[82vh] max-w-[92vw] object-contain rounded-xl transition-transform duration-150 select-none"
            />
          </div>

          {lightboxItem.prompt && (
            <div className="border-t border-slate-800 bg-slate-900/90 px-4 py-3 text-center">
              <p className="text-xs text-slate-300 max-w-4xl mx-auto line-clamp-2">
                {lightboxItem.prompt}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
