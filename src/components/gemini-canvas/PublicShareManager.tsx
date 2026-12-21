import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Globe,
  Link2,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  Power,
  Trash2,
  X,
  Loader2,
  ShieldCheck,
  AlertCircle,
  Images,
  Activity,
  Sparkles,
} from "lucide-react";
import {
  createShareLink,
  deleteShareLink,
  fetchShareLinkInfo,
  syncOwnerCookiesToServer,
  regenerateShareLink,
  toggleShareLink,
  type OwnerShareLinkInfo,
} from "../../services/publicShareClient";

interface PublicShareManagerProps {
  onClose: () => void;
}

function formatArabicDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("ar", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function PublicShareManager({ onClose }: PublicShareManagerProps) {
  const [info, setInfo] = useState<OwnerShareLinkInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadInfo = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      await syncOwnerCookiesToServer();
      const res = await fetchShareLinkInfo();
      setInfo(res.shareLink);
    } catch (err: any) {
      setError(err?.message || "تعذر تحميل حالة الرابط العام.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const fullShareUrl = useMemo(() => {
    if (!info?.hasLink || !info.token) return "";
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/share/${encodeURIComponent(info.token)}`;
  }, [info]);

  const handleCopy = async () => {
    if (!fullShareUrl) return;
    try {
      await navigator.clipboard.writeText(fullShareUrl);
      setCopied(true);
      setNotice("تم نسخ الرابط العام بنجاح.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("تعذر النسخ التلقائي. يمكنك تحديد الرابط ونسخه يدوياً.");
    }
  };

  const handleCreate = async () => {
    setBusyAction("create");
    setError(null);
    setNotice(null);
    try {
      await syncOwnerCookiesToServer();
      const res = await createShareLink();
      setInfo(res.shareLink);
      setNotice(res.message || "تم إنشاء الرابط العام بنجاح.");
    } catch (err: any) {
      setError(err?.message || "تعذر إنشاء الرابط العام.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggle = async () => {
    if (!info?.hasLink) return;
    const nextEnabled = !info.enabled;
    setBusyAction("toggle");
    setError(null);
    setNotice(null);
    try {
      const res = await toggleShareLink(nextEnabled);
      setInfo(res.shareLink);
      setNotice(
        res.message || (nextEnabled ? "تم تفعيل الرابط العام." : "تم تعطيل الرابط العام.")
      );
    } catch (err: any) {
      setError(err?.message || "تعذر تحديث حالة الرابط.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegenerate = async () => {
    setConfirmRegenerate(false);
    setBusyAction("regenerate");
    setError(null);
    setNotice(null);
    try {
      const res = await regenerateShareLink();
      setInfo(res.shareLink);
      setNotice(res.message || "تم تغيير الرابط العام وإلغاء الرابط السابق فوراً.");
    } catch (err: any) {
      setError(err?.message || "تعذر إنشاء رابط جديد.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async () => {
    setConfirmDelete(false);
    setBusyAction("delete");
    setError(null);
    setNotice(null);
    try {
      const res = await deleteShareLink();
      setInfo(res.shareLink);
      setNotice(res.message || "تم حذف الرابط العام نهائياً.");
    } catch (err: any) {
      setError(err?.message || "تعذر حذف الرابط العام.");
    } finally {
      setBusyAction(null);
    }
  };

  const statusBadge = !info?.hasLink
    ? { label: "لا يوجد رابط", classes: "border-slate-700 bg-slate-800/80 text-slate-300" }
    : info.enabled
      ? { label: "مفعّل", classes: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300" }
      : { label: "معطّل", classes: "border-amber-500/40 bg-amber-500/15 text-amber-300" };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-6"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-4 bg-slate-950/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0">
              <Globe className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-extrabold text-white">
                  الرابط العام لقسم الصور
                </h2>
                {!isLoading && (
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusBadge.classes}`}
                  >
                    {statusBadge.label}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                شارك قسم الصور فقط مع أي شخص برابط دائم ومعزول عن الإعدادات وبياناتك الخاصة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:border-slate-600 hover:text-white transition cursor-pointer shrink-0"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-3 text-xs sm:text-sm text-red-200">
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              <span className="flex-1">{error}</span>
            </div>
          )}

          {info?.hasLink && info.cookiesReady === false && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-xs sm:text-sm text-amber-200">
              <AlertCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span className="flex-1">
                لا توجد كوكيز Gemini محفوظة على الخادم، فلن يستطيع الزوار توليد الصور. أضف الكوكيز من الإعدادات ثم أعد فتح هذه النافذة.
              </span>
            </div>
          )}

          {notice && (
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs sm:text-sm text-emerald-200">
              <Check className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="flex-1">{notice}</span>
            </div>
          )}

          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-400">
              <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
              <span className="text-xs font-semibold">جاري تحميل حالة الرابط العام...</span>
            </div>
          ) : !info?.hasLink ? (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/60 p-6 sm:p-8 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800/80 border border-slate-700 text-emerald-400">
                <Link2 className="h-6 w-6" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h3 className="text-sm sm:text-base font-bold text-white">
                  لم يتم إنشاء رابط عام بعد
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  عند إنشاء الرابط سيتمكن أي زائر يملكه من فتح استوديو الصور فقط واستخدامه دون
                  الحاجة لتسجيل الدخول، مع إخفاء جميع الإعدادات والبيانات الخاصة تماماً.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCreate}
                disabled={busyAction !== null}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition cursor-pointer shadow-lg shadow-emerald-500/20"
              >
                {busyAction === "create" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>إنشاء رابط عام</span>
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-300">الرابط العام الدائم</label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    readOnly
                    dir="ltr"
                    value={fullShareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs sm:text-sm font-mono text-slate-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="flex-1 sm:flex-none min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs sm:text-sm font-bold text-slate-950 hover:bg-emerald-400 transition cursor-pointer whitespace-nowrap"
                    >
                      {copied ? (
                        <>
                          <Check className="h-4 w-4" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" />
                          <span>نسخ الرابط</span>
                        </>
                      )}
                    </button>

                    <a
                      href={fullShareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-200 hover:border-emerald-500/50 hover:text-white transition whitespace-nowrap ${
                        !info.enabled ? "opacity-50 pointer-events-none" : ""
                      }`}
                    >
                      <ExternalLink className="h-4 w-4 text-slate-400" />
                      <span>فتح الرابط</span>
                    </a>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  تم الإنشاء: {formatArabicDate(info.createdAt)} • آخر تحديث:{" "}
                  {formatArabicDate(info.updatedAt)}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-center">
                  <div className="flex items-center justify-center gap-1 text-[11px] text-slate-400 mb-1">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                    <span>طلبات التوليد</span>
                  </div>
                  <div className="text-lg font-extrabold text-white font-mono">
                    {info.totalGenerations}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-center">
                  <div className="flex items-center justify-center gap-1 text-[11px] text-slate-400 mb-1">
                    <Images className="h-3.5 w-3.5 text-teal-400" />
                    <span>الصور المنشأة</span>
                  </div>
                  <div className="text-lg font-extrabold text-white font-mono">
                    {info.totalImages}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-center">
                  <div className="flex items-center justify-center gap-1 text-[11px] text-slate-400 mb-1">
                    <Activity className="h-3.5 w-3.5 text-amber-400" />
                    <span>قيد التنفيذ</span>
                  </div>
                  <div className="text-lg font-extrabold text-white font-mono">
                    {info.activeVisitorJobs}
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleToggle}
                    disabled={busyAction !== null}
                    className={`min-h-[40px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs sm:text-sm font-bold transition disabled:opacity-60 cursor-pointer whitespace-nowrap ${
                      info.enabled
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                        : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                    }`}
                  >
                    {busyAction === "toggle" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Power className="h-4 w-4" />
                    )}
                    <span>{info.enabled ? "تعطيل الرابط" : "تفعيل الرابط"}</span>
                  </button>

                  {!confirmRegenerate ? (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDelete(false);
                        setConfirmRegenerate(true);
                      }}
                      disabled={busyAction !== null}
                      className="min-h-[40px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs sm:text-sm font-bold text-slate-200 hover:border-teal-500/50 hover:text-white transition disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="h-4 w-4 text-teal-400" />
                      <span>تغيير الرابط (إنشاء جديد)</span>
                    </button>
                  ) : (
                    <div className="w-full rounded-xl border border-teal-500/40 bg-teal-950/30 p-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-teal-100">
                        سيتم إلغاء الرابط الحالي فوراً وحذف صور الزوار المرتبطة به. هل تريد
                        المتابعة؟
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleRegenerate}
                          disabled={busyAction !== null}
                          className="rounded-lg bg-teal-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-teal-400 cursor-pointer"
                        >
                          تأكيد التغيير
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRegenerate(false)}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmRegenerate(false);
                      setConfirmDelete(true);
                    }}
                    disabled={busyAction !== null}
                    className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-950/20 px-4 py-2 text-xs sm:text-sm font-bold text-red-300 hover:bg-red-950/40 hover:border-red-500/50 transition disabled:opacity-60 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>حذف الرابط نهائياً</span>
                  </button>
                ) : (
                  <div className="rounded-xl border border-red-500/40 bg-red-950/30 p-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-red-100">
                      سيتم حذف الرابط العام نهائياً وإيقاف وصول جميع الزوار وحذف صورهم فوراً.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDelete}
                        disabled={busyAction !== null}
                        className="rounded-lg bg-red-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-400 cursor-pointer"
                      >
                        تأكيد الحذف النهائي
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3.5 space-y-1.5 text-[11px] sm:text-xs text-slate-400 leading-relaxed">
            <div className="flex items-center gap-1.5 font-bold text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>حماية وعزل كامل للبيانات</span>
            </div>
            <p>
              يظهر للزوار قسم الصور فقط دون أي وصول إلى الإعدادات أو السجل الخاص بك أو أي معلومات
              داخلية، ولكل زائر معرض صور مستقل ومعزول تماماً.
            </p>
            <p className="text-slate-500">
              يبقى الرابط محفوظاً على الخادم حتى بعد إغلاق المتصفح أو إعادة التشغيل. لمشاركته مع
              الآخرين خارج هذه المساحة استخدم رابط النسخة المنشورة من التطبيق.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
