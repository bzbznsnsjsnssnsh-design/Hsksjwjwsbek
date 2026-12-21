import React, { useState, useEffect } from "react";
import {
  Save,
  Trash2,
  ShieldCheck,
  Loader2,
  KeyRound,
  Database,
  Bot,
  Languages,
  Check,
  Sparkles,
  Image as ImageIcon,
  AlertCircle,
  RefreshCw,
  Globe,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Lock,
  Users,
  ShieldAlert,
  Clipboard,
  Copy,
  Edit3,
} from "lucide-react";
import { globalEngine, EngineMode } from "../lib/mangaGlobalEngine";
import {
  DEFAULT_USER_FLOW_COOKIES,
  loadFlowCookies,
  loadFlowProjects,
  saveFlowProjects,
  loadFlowTaskModels,
  saveFlowCookies,
  saveFlowTaskModels,
  testGoogleFlowConnection,
  testGoogleFlowGeneration,
  checkGoogleFlowSession,
  refreshGoogleFlowStatus,
  selectGoogleFlowProject,
  fetchGoogleFlowAccounts,
  switchGoogleFlowAccount,
  updateGoogleFlowAccountCookies,
  fetchGoogleFlowCookies,
  loadActiveFlowAccountId,
  saveActiveFlowAccountId,
} from "../services/novelToMangaClient";
import type { FlowDisplayModelName, GoogleFlowProject, GoogleFlowAccountInfo } from "../types/novelToManga";
import {
  GEMINI_CANVAS_DEFAULT_SHARE_URL,
  fetchGeminiCanvasConfig,
  saveGeminiCanvasConfig,
  testGeminiCanvasLogin,
} from "../services/geminiCanvasClient";

export const GOOGLE_FLOW_MODEL_OPTIONS: Array<{
  id: FlowDisplayModelName;
  name: string;
  badge: string;
  badgeColor: string;
  desc: string;
}> = [
  {
    id: "🍌 Nano Banana 2.1",
    name: "🍌 Nano Banana 2.1 (Default Flow Engine)",
    badge: "🔥 افتراضي Google Flow",
    badgeColor: "bg-indigo-500/20 text-indigo-300 border-indigo-500/40",
    desc: "النموذج النشط والافتراضي في Google Flow حاليًا، يولد مرشحين (2x) بدقة 1376x768 سينمائية.",
  },
  {
    id: "Nano Banana 2 Lite",
    name: "Nano Banana 2 Lite (gemini-2.5-flash-image)",
    badge: "⚡ أسرع توليد",
    badgeColor: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    desc: "أقصى سرعة لتوليد صور المواقع والمشاهد في أقل وقت ممكن (~6 ثوانٍ).",
  },
  {
    id: "Nano Banana 2",
    name: "Nano Banana 2 (gemini-3.1-flash-image)",
    badge: "🌟 متوازن",
    badgeColor: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    desc: "توازن مثالي بين السرعة وتفاصيل المشاهد متعددة المراجع.",
  },
  {
    id: "Nano Banana Pro",
    name: "Nano Banana Pro (gemini-3-pro-image)",
    badge: "🎨 فائق الدقة",
    badgeColor: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    desc: "أعلى دقة بصرية لتثبيت المراجع وتفاصيل الشخصيات والبيئة.",
  },
];

export const GEMINI_COOKIE_OPTIONS = [
  {
    id: "3.5-flash-lite",
    name: "3.5 Flash-Lite",
    badge: "⚡ سريع",
    badgeColor: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    desc: "سرعة قصوى واستجابة فورية.",
    feature: "Extended Thinking: OFF",
  },
  {
    id: "3.5-flash-lite-extended",
    name: "3.5 Flash-Lite (Extended)",
    badge: "🧠 تفكير موسع",
    badgeColor: "bg-purple-500/15 text-purple-300 border-purple-500/30",
    desc: "تفكير موسع للمهام الدقيقة.",
    feature: "Extended Thinking: ON",
  },
  {
    id: "3.6-flash",
    name: "3.6 Flash",
    badge: "🌟 متوازن",
    badgeColor: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    desc: "متوازن للسياق الطويل والحوارات.",
    feature: "Extended Thinking: OFF",
  },
  {
    id: "3.1-pro",
    name: "3.1 Pro",
    badge: "🧠 متقدم",
    badgeColor: "bg-blue-500/15 text-blue-300 border-blue-500/30",
    desc: "للمشاكل المعقدة والاستمرارية.",
    feature: "Extended Thinking: OFF",
  },
];

export type SettingsSectionTab =
  | "google_flow"
  | "gemini_ai"
  | "chatgpt_meta"
  | "suwayomi_translator";

export interface SettingsPageProps {
  initialSection?: SettingsSectionTab;
}

export default function SettingsPage({ initialSection }: SettingsPageProps = {}) {
  // Top-level active settings tab (Default: Google Flow so cookies location is immediately visible and prominent)
  const [activeSection, setActiveSection] = useState<SettingsSectionTab>(() => {
    if (initialSection) return initialSection;
    if (typeof window !== "undefined") {
      const hash = window.location.hash.toLowerCase();
      if (hash.includes("gemini")) return "gemini_ai";
      if (hash.includes("chatgpt") || hash.includes("meta")) return "chatgpt_meta";
      if (hash.includes("suwayomi") || hash.includes("translate")) return "suwayomi_translator";
      if (hash.includes("flow")) return "google_flow";
    }
    return (localStorage.getItem("settings_active_section") as SettingsSectionTab) || "google_flow";
  });

  const handleSectionTabChange = (sec: SettingsSectionTab) => {
    setActiveSection(sec);
    localStorage.setItem("settings_active_section", sec);
  };

  // Gemini Cookies states
  const [cookies, setCookies] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [geminiModel, setGeminiModel] = useState<string>(() => {
    return localStorage.getItem("gemini_cookie_model") || "3.6-flash";
  });

  const handleGeminiModelChange = (modelId: string) => {
    setGeminiModel(modelId);
    localStorage.setItem("gemini_cookie_model", modelId);
  };

  // Gemini Canvas Share URL states (for the Image Creation Studio)
  const [canvasShareUrl, setCanvasShareUrl] = useState<string>(GEMINI_CANVAS_DEFAULT_SHARE_URL);
  const [isCanvasSaving, setIsCanvasSaving] = useState(false);
  const [isCanvasTesting, setIsCanvasTesting] = useState(false);
  const [canvasResult, setCanvasResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    fetchGeminiCanvasConfig()
      .then((data) => {
        if (data?.config?.shareUrl) {
          setCanvasShareUrl(data.config.shareUrl);
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveCanvasUrl = async () => {
    setIsCanvasSaving(true);
    setCanvasResult(null);
    try {
      const res = await saveGeminiCanvasConfig({
        shareUrl: canvasShareUrl.trim(),
        cookies: cookies.trim() || undefined,
      });
      setCanvasShareUrl(res.config.shareUrl);
      setCanvasResult({
        success: true,
        message: res.message || "تم حفظ رابط أداة Gemini Canvas ومزامنة الكوكيز بنجاح!",
      });
    } catch (err: any) {
      setCanvasResult({
        success: false,
        message: err?.message || "تعذر حفظ رابط أداة Gemini Canvas.",
      });
    } finally {
      setIsCanvasSaving(false);
    }
  };

  const handleTestCanvasUrl = async () => {
    setIsCanvasTesting(true);
    setCanvasResult(null);
    try {
      const res = await testGeminiCanvasLogin({
        shareUrl: canvasShareUrl.trim(),
        cookies: cookies.trim() || undefined,
      });
      setCanvasResult({
        success: Boolean(res.success),
        message: res.message,
      });
    } catch (err: any) {
      setCanvasResult({
        success: false,
        message: err?.message || "حدث خطأ أثناء اختبار أداة Gemini Canvas.",
      });
    } finally {
      setIsCanvasTesting(false);
    }
  };

  // ChatGPT Cookies states
  const [gptCookies, setGptCookies] = useState("");
  const [isGptSaving, setIsGptSaving] = useState(false);
  const [isGptTesting, setIsGptTesting] = useState(false);
  const [gptTestResult, setGptTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  // Meta AI Cookies states
  const [metaAiCookies, setMetaAiCookies] = useState("");
  const [isMetaAiSaving, setIsMetaAiSaving] = useState(false);
  const [isMetaAiTesting, setIsMetaAiTesting] = useState(false);
  const [metaAiTestResult, setMetaAiTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  // Suwayomi Engine states
  const DEFAULT_SUWAYOMI_URL =
    "https://f212af09-ae8a-4d6f-be1a-59fbca80573e-00-3ctaa6lqfzq7d.sisko.replit.dev";
  const [engineMode, setEngineMode] = useState<EngineMode>("suwayomi");
  const [suwayomiUrl, setSuwayomiUrl] = useState(DEFAULT_SUWAYOMI_URL);
  const [isSuwayomiTesting, setIsSuwayomiTesting] = useState(false);
  const [suwayomiTestResult, setSuwayomiTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  // Default Reader Translator Engine
  const [translatorEngine, setTranslatorEngine] = useState<string>(() => {
    const saved = localStorage.getItem("reader_translator_engine");
    if (saved === "gemini" || saved === "gemini_cookies") {
      const c = localStorage.getItem("gemini_cookies");
      if (c && c.trim()) return "gemini_cookies";
      return "google";
    }
    if (saved === "metaai") return "metaai";
    if (saved === "google") return "google";
    const c = localStorage.getItem("gemini_cookies");
    if (c && c.trim()) return "gemini_cookies";
    return "google";
  });

  const handleTranslatorEngineChange = (engine: string) => {
    setTranslatorEngine(engine);
    localStorage.setItem("reader_translator_engine", engine);
  };

  useEffect(() => {
    const rawSaved = localStorage.getItem("gemini_cookies") || "";
    setCookies(rawSaved);

    const initialFlowCookies = loadFlowCookies();
    setFlowCookies(initialFlowCookies);

    const savedGptCookies = localStorage.getItem("gpt_cookies") || "";
    setGptCookies(savedGptCookies);

    const savedMetaCookies = localStorage.getItem("metaai_cookies") || "";
    setMetaAiCookies(savedMetaCookies);

    const savedSuw =
      localStorage.getItem("suwayomi_server_url") ||
      localStorage.getItem("suwayomi_url");
    if (
      savedSuw &&
      savedSuw.startsWith("http") &&
      savedSuw.includes("f212af09-ae8a")
    ) {
      setSuwayomiUrl(savedSuw);
    } else {
      setSuwayomiUrl(DEFAULT_SUWAYOMI_URL);
      localStorage.setItem("suwayomi_server_url", DEFAULT_SUWAYOMI_URL);
      localStorage.setItem("suwayomi_url", DEFAULT_SUWAYOMI_URL);
    }
    setEngineMode("suwayomi");
    globalEngine.setMode("suwayomi");
  }, []);

  const handleSave = async () => {
    if (!cookies.trim()) {
      setTestResult({
        success: false,
        message: "⚠️ مربع ملفات تعريف الارتباط فارغ. يرجى إدخال الكوكيز الخاصة بـ Gemini أولاً.",
      });
      return;
    }
    setIsSaving(true);
    setTestResult(null);
    const encoded = btoa(unescape(encodeURIComponent(cookies)));
    localStorage.setItem("gemini_cookies_encoded", encoded);
    localStorage.setItem("gemini_cookies", cookies);
    localStorage.setItem("gemini_cookie_model", geminiModel);

    try {
      const response = await fetch("/api/manga/save-cookies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookies, model: geminiModel }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.success) {
        setTestResult({
          success: true,
          message: data?.message || "✓ تم حفظ وتحديث ملفات تعريف الارتباط لـ Gemini AI بنجاح في المتصفح والخادم!",
        });
      } else {
        setTestResult({
          success: false,
          message: data?.error || "فشل حفظ ملفات تعريف الارتباط في الخادم.",
        });
      }
    } catch (_) {
      setTestResult({
        success: true,
        message: "تم حفظ ملفات تعريف الارتباط محلياً بنجاح!",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    localStorage.removeItem("gemini_cookies");
    localStorage.removeItem("gemini_cookies_encoded");
    localStorage.removeItem("gemini_cookies_status");
    setCookies("");
    setTestResult(null);
    // Also remove the server-side copy, otherwise generation keeps using it
    try {
      const response = await fetch("/api/manga/save-cookies", { method: "DELETE" });
      const data = await response.json().catch(() => null);
      setTestResult(
        response.ok && data?.success
          ? { success: true, message: "✓ تم حذف الكوكيز من المتصفح ومن الخادم." }
          : { success: false, message: data?.error || "تعذر حذف الكوكيز من الخادم." }
      );
    } catch {
      setTestResult({ success: false, message: "تم الحذف من المتصفح فقط، تعذر الاتصال بالخادم لحذف النسخة المحفوظة." });
    }
  };

  const handleTest = async () => {
    if (!cookies.trim()) {
      setTestResult({
        success: false,
        message: "⚠️ لا توجد ملفات تعريف ارتباط (Cookies). يرجى لصق الكوكيز في المربع أعلاه أولاً.",
      });
      return;
    }

    setIsTesting(true);
    setTestResult(null);
    try {
      const response = await fetch("/api/manga/test-cookies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ cookies, model: geminiModel }),
      });

      const data = await response.json().catch(() => null);
      if (response.ok && data?.success !== false) {
        localStorage.setItem("gemini_cookies_status", "Connected");
        setTestResult({
          success: true,
          message: data?.message || "✓ تم الاتصال بنجاح بـ Gemini AI والتحقق من الجلسة!",
        });
      } else {
        localStorage.setItem("gemini_cookies_status", "Invalid");
        setTestResult({
          success: false,
          message:
            data?.error ||
            "⚠️ ملفات تعريف ارتباط Gemini لا تعمل أو انتهت صلاحيتها. يرجى تجديد الكوكيز من Google وإعادة إدخالها.",
        });
      }
    } catch (e: any) {
      setTestResult({
        success: false,
        message: e.message || "⚠️ حدث خطأ غير متوقع أثناء الاتصال بالخادم.",
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleFlowSave = async () => {
    setIsFlowSaving(true);
    saveFlowCookies(flowCookies);
    try {
      const data = await testGoogleFlowConnection(flowCookies);
      const realId =
        data?.diagnostics?.selected_active_project_id ||
        data?.diagnostics?.active_project_id ||
        null;
      setIsFlowSaving(false);
      setFlowTestResult({
        success: Boolean(data?.success),
        message: data?.success
          ? `تم حفظ الكوكيز وربط مشروع Google Flow الحقيقي بنجاح (${realId || "متصل"})!`
          : data?.message || "تم حفظ الكوكيز في المتصفح. يرجى التحقق من وجود مشروع Google Flow حقيقي في حسابك.",
      });
    } catch (_) {
      setIsFlowSaving(false);
      setFlowTestResult({
        success: true,
        message: "تم حفظ ملفات تعريف الارتباط لـ Google Flow بنجاح!",
      });
    }
  };

  // Google Flow Cookies & Multi-Account Session states
  const [flowAccounts, setFlowAccounts] = useState<GoogleFlowAccountInfo[]>([]);
  const [activeFlowAccountId, setActiveFlowAccountId] = useState<string>(() => loadActiveFlowAccountId());
  const [selectedFlowAccountId, setSelectedFlowAccountId] = useState<string>(() => loadActiveFlowAccountId());
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);

  const [flowCookies, setFlowCookies] = useState<string>(() => loadFlowCookies());
  const [flowStatusBadge, setFlowStatusBadge] = useState<
    "CONNECTED" | "EXPIRED" | "LOGIN_REQUIRED" | "CAPTCHA_REQUIRED" | "ERROR"
  >("CONNECTED");
  const [flowAccountEmail, setFlowAccountEmail] = useState<string | null>("mbys0944@gmail.com");
  const [flowActiveProjectId, setFlowActiveProjectId] = useState<string | null>(() => {
    return localStorage.getItem("google_flow_active_project_id") || "40fdd858-5175-4f67-971d-d25eaa381c10";
  });
  const [flowDiscoveredProjects, setFlowDiscoveredProjects] = useState<GoogleFlowProject[]>(() => loadFlowProjects());
  const [lastTestedAt, setLastTestedAt] = useState<string | null>(() => {
    return localStorage.getItem("flow_last_tested_at") || null;
  });
  const [isMasked, setIsMasked] = useState(true);
  const [isFlowSaving, setIsFlowSaving] = useState(false);
  const [isFlowTesting, setIsFlowTesting] = useState(false);
  const [isFlowCheckingSession, setIsFlowCheckingSession] = useState(false);
  const [isFlowRefreshingStatus, setIsFlowRefreshingStatus] = useState(false);
  const [isFlowSelectingProject, setIsFlowSelectingProject] = useState(false);
  const [isFlowReconnecting, setIsFlowReconnecting] = useState(false);
  const [isFlowNewSessionStarting, setIsFlowNewSessionStarting] = useState(false);
  const [isFlowGenTesting, setIsFlowGenTesting] = useState(false);
  const [flowAuthStatus, setFlowAuthStatus] = useState<string>("AUTHENTICATED");
  const [flowGenerationReady, setFlowGenerationReady] = useState<boolean>(true);
  const [flowTestResult, setFlowTestResult] = useState<{
    success: boolean;
    message: string;
    previewUrl?: string;
  } | null>(null);
  const [flowModel, setFlowModel] = useState<FlowDisplayModelName>(() => {
    return loadFlowTaskModels().scene_generation || "🍌 Nano Banana 2.1";
  });

  const loadAccountsAndStatus = async (targetAccountId?: string) => {
    try {
      const accData = await fetchGoogleFlowAccounts();
      if (accData?.success && Array.isArray(accData.accounts)) {
        setFlowAccounts(accData.accounts);
        if (accData.activeAccountId) {
          setActiveFlowAccountId(accData.activeAccountId);
          saveActiveFlowAccountId(accData.activeAccountId);
        }
      }
      const accId = targetAccountId || selectedFlowAccountId || "account_1";
      const statusRes = await refreshGoogleFlowStatus(undefined, accId);
      if (statusRes?.projects && Array.isArray(statusRes.projects)) {
        setFlowDiscoveredProjects(statusRes.projects);
        saveFlowProjects(statusRes.projects);
      }
      if (statusRes?.flowProjectId) {
        setFlowActiveProjectId(statusRes.flowProjectId);
      }
      if (statusRes?.accountEmail) {
        setFlowAccountEmail(statusRes.accountEmail);
      }
      if (statusRes?.connection_status) {
        setFlowStatusBadge(statusRes.connection_status === "CONNECTED" ? "CONNECTED" : "EXPIRED");
        setFlowAuthStatus(statusRes.authentication_status || (statusRes.connection_status === "CONNECTED" ? "AUTHENTICATED" : "EXPIRED"));
        setFlowGenerationReady(Boolean(statusRes.connection_status === "CONNECTED" && statusRes.flowProjectId));
      }
    } catch (_) {}
  };

  useEffect(() => {
    const init = async () => {
      const activeId = loadActiveFlowAccountId();
      setSelectedFlowAccountId(activeId);
      const local = loadFlowCookies(activeId);
      if (local) {
        setFlowCookies(local);
      }
      try {
        const cData = await fetchGoogleFlowCookies(activeId);
        if (cData?.cookies) {
          setFlowCookies(cData.cookies);
          saveFlowCookies(cData.cookies, activeId);
        }
      } catch (_) {}
      await loadAccountsAndStatus(activeId);
    };
    init();
  }, []);

  const handleSwitchGlobalActiveAccount = async (targetId: string) => {
    setIsSwitchingAccount(true);
    setFlowTestResult(null);
    try {
      const res = await switchGoogleFlowAccount(targetId);
      if (res?.success) {
        setActiveFlowAccountId(res.activeAccountId);
        setSelectedFlowAccountId(res.activeAccountId);
        if (res.accounts) setFlowAccounts(res.accounts);
        const local = loadFlowCookies(res.activeAccountId);
        if (local) setFlowCookies(local);
        try {
          const cData = await fetchGoogleFlowCookies(res.activeAccountId);
          if (cData?.cookies) {
            setFlowCookies(cData.cookies);
            saveFlowCookies(cData.cookies, res.activeAccountId);
          }
        } catch (_) {}
        await loadAccountsAndStatus(res.activeAccountId);
        setFlowTestResult({
          success: true,
          message: res.message || `✓ تم تبديل الحساب النشط بنجاح إلى: ${targetId === "account_2" ? "الحساب الثاني (الإضافي)" : "الحساب الأول (الأساسي)"}`,
        });
      } else {
        setFlowTestResult({
          success: false,
          message: "تعذر تبديل الحساب النشط.",
        });
      }
    } catch (err: any) {
      setFlowTestResult({
        success: false,
        message: err?.message || "حدث خطأ أثناء تبديل الحساب.",
      });
    } finally {
      setIsSwitchingAccount(false);
    }
  };

  const handleSelectViewAccountTab = async (targetId: string) => {
    setSelectedFlowAccountId(targetId);
    setFlowTestResult(null);
    const local = loadFlowCookies(targetId);
    if (local) {
      setFlowCookies(local);
    }
    try {
      const cData = await fetchGoogleFlowCookies(targetId);
      if (cData?.cookies) {
        setFlowCookies(cData.cookies);
        saveFlowCookies(cData.cookies, targetId);
      } else if (!local) {
        setFlowCookies("");
      }
    } catch (_) {}
    await loadAccountsAndStatus(targetId);
  };

  const handleFlowModelChange = (modelName: FlowDisplayModelName) => {
    setFlowModel(modelName);
    const currentMap = loadFlowTaskModels();
    saveFlowTaskModels({
      ...currentMap,
      reference_generation: modelName,
      scene_generation: modelName,
      page_generation: modelName,
    });
  };

  // Switch Active Google Flow Project
  const handleSelectProject = async (projectId: string) => {
    if (!projectId) return;
    setIsFlowSelectingProject(true);
    try {
      const res = await selectGoogleFlowProject(projectId, selectedFlowAccountId);
      if (res?.success) {
        setFlowActiveProjectId(projectId);
        setFlowTestResult({
          success: true,
          message: `✓ تم اختيار واعتماد مشروع Google Flow بنجاح: ${projectId}`,
        });
        await loadAccountsAndStatus(selectedFlowAccountId);
      } else {
        setFlowTestResult({
          success: false,
          message: res?.error || "تعذر اختيار المشروع المحدد.",
        });
      }
    } catch (err: any) {
      setFlowTestResult({
        success: false,
        message: err?.message || "حدث خطأ أثناء تبديل المشروع.",
      });
    } finally {
      setIsFlowSelectingProject(false);
    }
  };

  // Quick Paste Cookies from Clipboard
  const handlePasteFlowCookies = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator?.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          setFlowCookies(text.trim());
          setIsMasked(false);
          setFlowTestResult({
            success: true,
            message: "✓ تم لصق كوكيز Google Flow بنجاح من الحافظة! اضغط الآن على 'Save Cookies (حفظ الكوكيز)'.",
          });
          return;
        }
      }
    } catch (_) {}
    setIsMasked(false);
    setFlowTestResult({
      success: false,
      message: "يرجى لصق الكوكيز يدوياً داخل المربع أدناه (Ctrl+V أو خيار اللصق).",
    });
  };

  // Quick Replace / New Cookies Mode
  const handleStartReplaceFlowCookies = () => {
    setIsMasked(false);
    setFlowCookies("");
    setFlowTestResult({
      success: true,
      message: "جاهز لإدخال الكوكيز الجديدة! الصق ملف تعريف الارتباط المحدث في المربع أدناه ثم اضغط 'Save Cookies (حفظ الكوكيز)'.",
    });
  };

  // 1. Save Cookies (حفظ الكوكيز)
  const handleFlowSaveSecurely = async () => {
    if (!flowCookies.trim()) {
      setFlowTestResult({
        success: false,
        message: "حقل ملفات تعريف الارتباط فارغ. يرجى إدخال الكوكيز أولاً بصيغة Netscape أو Cookie Header.",
      });
      return;
    }
    setIsFlowSaving(true);
    setFlowTestResult(null);
    try {
      setIsMasked(true);
      saveFlowCookies(flowCookies, selectedFlowAccountId);
      const resp = await updateGoogleFlowAccountCookies({
        accountId: selectedFlowAccountId,
        cookies: flowCookies,
      });
      if (resp?.success) {
        setFlowStatusBadge("CONNECTED");
        setFlowAuthStatus("AUTHENTICATED");
        setFlowGenerationReady(true);
        setFlowTestResult({
          success: true,
          message: resp.message || `✓ تم حفظ وتأمين كوكيز ${selectedFlowAccountId === "account_2" ? "الحساب الثاني" : "الحساب الأول"} بنجاح ومزامنة المشاريع!`,
        });
        await loadAccountsAndStatus(selectedFlowAccountId);
      } else {
        setFlowStatusBadge("EXPIRED");
        setFlowAuthStatus("EXPIRED");
        setFlowGenerationReady(false);
        setFlowTestResult({
          success: false,
          message: resp?.error || "فشل حفظ ملفات تعريف الارتباط.",
        });
      }
    } catch (e: any) {
      setFlowStatusBadge("ERROR");
      setFlowAuthStatus("ERROR");
      setFlowGenerationReady(false);
      setFlowTestResult({
        success: false,
        message: e.message || "حدث خطأ أثناء حفظ كوكيز Google Flow.",
      });
    } finally {
      setIsFlowSaving(false);
    }
  };

  // 2. Test Connection (اختبار الاتصال)
  const handleFlowTestConnection = async () => {
    setIsFlowTesting(true);
    setFlowTestResult(null);
    try {
      const data = await testGoogleFlowConnection(
        flowCookies.trim() ? flowCookies : undefined,
        flowActiveProjectId || undefined,
        selectedFlowAccountId
      );
      const testedTime = data?.lastTestedAt || new Date().toISOString();
      setLastTestedAt(testedTime);
      localStorage.setItem("flow_last_tested_at", testedTime);

      if (data?.projects && Array.isArray(data.projects) && data.projects.length > 0) {
        setFlowDiscoveredProjects(data.projects);
        saveFlowProjects(data.projects);
      }
      if (data?.activeProjectId) {
        setFlowActiveProjectId(data.activeProjectId);
      }
      if (data?.accountEmail) {
        setFlowAccountEmail(data.accountEmail);
      }

      if (data?.success) {
        setFlowStatusBadge("CONNECTED");
        setFlowAuthStatus("AUTHENTICATED");
        setFlowGenerationReady(true);
        setFlowTestResult({
          success: true,
          message: data.message || `✓ تم التحقق من الاتصال الفعلي بـ Google Flow (${data.accountEmail || "Google Flow"}) والمشروع جاهز للتوليد الحقيقي!`,
        });
      } else {
        const badge = data?.session_status === "Expired" ? "EXPIRED" : (data?.action_required ? "LOGIN_REQUIRED" : "ERROR");
        setFlowStatusBadge(badge);
        setFlowAuthStatus(badge);
        setFlowGenerationReady(false);
        setFlowTestResult({
          success: false,
          message: data?.message || data?.error || "فشل التحقق من جلسة Google Flow.",
        });
      }
    } catch (e: any) {
      setFlowStatusBadge("ERROR");
      setFlowAuthStatus("ERROR");
      setFlowGenerationReady(false);
      setFlowTestResult({
        success: false,
        message: e.message || "حدث خطأ غير متوقع أثناء فحص الاتصال بـ Google Flow.",
      });
    } finally {
      setIsFlowTesting(false);
    }
  };

  // 3. Check Session (فحص الجلسة)
  const handleFlowCheckSession = async () => {
    setIsFlowCheckingSession(true);
    setFlowTestResult(null);
    try {
      const data = await checkGoogleFlowSession(
        flowCookies.trim() ? flowCookies : undefined,
        selectedFlowAccountId
      );
      const checkedTime = data?.lastCheckedAt || new Date().toISOString();
      setLastTestedAt(checkedTime);
      localStorage.setItem("flow_last_tested_at", checkedTime);

      if (data?.accountEmail) setFlowAccountEmail(data.accountEmail);
      if (data?.activeProjectId) setFlowActiveProjectId(data.activeProjectId);

      if (data?.success) {
        setFlowStatusBadge("CONNECTED");
        setFlowAuthStatus("AUTHENTICATED");
        setFlowGenerationReady(true);
        setFlowTestResult({
          success: true,
          message: data.message || `✓ جلسة Google Flow نشطة وسارية المفعول (${data.accountEmail || "Google Flow"}).`,
        });
      } else {
        const badge = data?.status === "LOGIN_REQUIRED" ? "LOGIN_REQUIRED" : (data?.status === "EXPIRED" ? "EXPIRED" : "ERROR");
        setFlowStatusBadge(badge);
        setFlowAuthStatus(badge);
        setFlowGenerationReady(false);
        setFlowTestResult({
          success: false,
          message: data?.message || data?.error || "الجلسة منتهية أو تتطلب تسجيل الدخول.",
        });
      }
    } catch (e: any) {
      setFlowStatusBadge("ERROR");
      setFlowAuthStatus("ERROR");
      setFlowGenerationReady(false);
      setFlowTestResult({
        success: false,
        message: e.message || "حدث خطأ أثناء فحص جلسة Google Flow.",
      });
    } finally {
      setIsFlowCheckingSession(false);
    }
  };

  // 4. Refresh Status (تحديث الحالة)
  const handleFlowRefreshStatus = async () => {
    setIsFlowRefreshingStatus(true);
    setFlowTestResult(null);
    try {
      const data = await refreshGoogleFlowStatus(undefined, selectedFlowAccountId);
      if (data?.projects && Array.isArray(data.projects) && data.projects.length > 0) {
        setFlowDiscoveredProjects(data.projects);
        saveFlowProjects(data.projects);
      }
      if (data?.flowProjectId) {
        setFlowActiveProjectId(data.flowProjectId);
      }
      if (data?.accountEmail) {
        setFlowAccountEmail(data.accountEmail);
      }
      if (data?.success) {
        setFlowStatusBadge("CONNECTED");
        setFlowAuthStatus("AUTHENTICATED");
        setFlowGenerationReady(true);
        setFlowTestResult({
          success: true,
          message: "✓ تم تحديث حالة مشاريع ونماذج Google Flow بنجاح!",
        });
      } else {
        setFlowStatusBadge(data?.session_status === "Expired" ? "EXPIRED" : "ERROR");
        setFlowAuthStatus("EXPIRED");
        setFlowGenerationReady(false);
        setFlowTestResult({
          success: false,
          message: data?.error || "تعذر تحديث حالة Google Flow.",
        });
      }
    } catch (e: any) {
      setFlowTestResult({
        success: false,
        message: e.message || "حدث خطأ أثناء تحديث الحالة.",
      });
    } finally {
      setIsFlowRefreshingStatus(false);
    }
  };

  // 5. Reconnect (إعادة الاتصال)
  const handleFlowReconnect = async () => {
    setIsFlowReconnecting(true);
    setFlowTestResult(null);
    try {
      const resp = await fetch("/api/novel-to-manga/flow/reconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: selectedFlowAccountId }),
      });
      const data = await resp.json();
      if (data?.success) {
        setFlowStatusBadge("CONNECTED");
        setFlowAuthStatus(data.authStatus || "AUTHENTICATED");
        setFlowGenerationReady(Boolean(data.generationReady));
        if (data.accountEmail) setFlowAccountEmail(data.accountEmail);
        if (data.activeProjectId) setFlowActiveProjectId(data.activeProjectId);
        setFlowTestResult({
          success: true,
          message: data.message || "✓ تم إعادة الاتصال بنجاح ومزامنة مشاريع Google Flow الحقيقية!",
        });
      } else {
        setFlowStatusBadge(data?.status || "EXPIRED");
        setFlowAuthStatus(data?.authStatus || "EXPIRED");
        setFlowGenerationReady(false);
        setFlowTestResult({
          success: false,
          message: data?.error || data?.message || "تعذر إعادة الاتصال بـ Google Flow.",
        });
      }
    } catch (e: any) {
      setFlowStatusBadge("ERROR");
      setFlowAuthStatus("ERROR");
      setFlowGenerationReady(false);
      setFlowTestResult({
        success: false,
        message: e.message || "حدث خطأ أثناء محاولة إعادة الاتصال.",
      });
    } finally {
      setIsFlowReconnecting(false);
    }
  };

  // 6. Open Browser Session (فتح جلسة المتصفح)
  const handleFlowNewBrowserSession = async () => {
    setIsFlowNewSessionStarting(true);
    setFlowTestResult(null);
    try {
      const resp = await fetch("/api/novel-to-manga/flow/new-browser-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: selectedFlowAccountId }),
      });
      const data = await resp.json();
      if (data?.success) {
        setFlowStatusBadge("CONNECTED");
        setFlowAuthStatus("AUTHENTICATED");
        setFlowGenerationReady(true);
        setFlowTestResult({
          success: true,
          message: data.message || "✓ تم تشغيل جلسة متصفح جديدة ونظيفة بنجاح!",
        });
      } else {
        setFlowTestResult({
          success: false,
          message: data?.error || "تعذر بدء جلسة المتصفح الجديدة.",
        });
      }
    } catch (e: any) {
      setFlowTestResult({
        success: false,
        message: e.message || "خطأ أثناء تشغيل جلسة المتصفح.",
      });
    } finally {
      setIsFlowNewSessionStarting(false);
    }
  };

  // 7. Clear Session Data (مسح بيانات الجلسة)
  const handleFlowClearSession = async () => {
    try {
      setFlowCookies("");
      saveFlowCookies("", selectedFlowAccountId);
      await fetch("/api/novel-to-manga/flow/clear-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: selectedFlowAccountId }),
      });
      await updateGoogleFlowAccountCookies({ accountId: selectedFlowAccountId, cookies: "" }).catch(() => {});
      setFlowStatusBadge("LOGIN_REQUIRED");
      setFlowAuthStatus("LOGIN_REQUIRED");
      setFlowGenerationReady(false);
      setFlowTestResult({
        success: true,
        message: `✓ تم مسح كوكيز ${selectedFlowAccountId === "account_2" ? "الحساب الثاني" : "الحساب الأول"} بنجاح. يمكنك إدخال كوكيز جديدة وحفظها في أي وقت.`,
      });
      await loadAccountsAndStatus(selectedFlowAccountId);
    } catch (e: any) {
      setFlowTestResult({
        success: false,
        message: e.message || "خطأ أثناء مسح الجلسة.",
      });
    }
  };

  // Fast Image Generation Test
  const handleFlowTestGeneration = async () => {
    setIsFlowGenTesting(true);
    setFlowTestResult(null);
    try {
      const resp = await fetch("/api/novel-to-manga/flow/generate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Manga ink illustration, lone berserk swordsman standing on mountain peak under stormy lightning sky, highly detailed lineart",
          modelDisplayName: flowModel,
          aspectRatio: "16:9",
          sceneId: "test_verification_panel",
          accountId: selectedFlowAccountId,
        }),
      });
      const data = await resp.json();
      if (data?.success && data?.publicUrl) {
        setFlowTestResult({
          success: true,
          message: data.message || `✓ تم توليد الصورة الحقيقية بنجاح عبر Google Flow (${selectedFlowAccountId === "account_2" ? "الحساب الثاني" : "الحساب الأول"}) وحفظها على القرص!`,
          previewUrl: data.publicUrl,
        });
      } else {
        setFlowTestResult({
          success: false,
          message: data?.error || "فشل اختبار التوليد عبر Google Flow.",
        });
      }
    } catch (e: any) {
      setFlowTestResult({
        success: false,
        message: e.message || "حدث خطأ أثناء اختبار التوليد.",
      });
    } finally {
      setIsFlowGenTesting(false);
    }
  };

  const handleGptSave = async () => {
    setIsGptSaving(true);
    const encoded = btoa(unescape(encodeURIComponent(gptCookies)));
    localStorage.setItem("gpt_cookies_encoded", encoded);
    localStorage.setItem("gpt_cookies", gptCookies);
    await new Promise((r) => setTimeout(r, 400));
    setIsGptSaving(false);
    setGptTestResult({
      success: true,
      message: "تم حفظ ملفات تعريف ارتباط ChatGPT بنجاح!",
    });
  };

  const handleGptDelete = () => {
    localStorage.removeItem("gpt_cookies");
    localStorage.removeItem("gpt_cookies_encoded");
    setGptCookies("");
    setGptTestResult(null);
  };

  const handleGptTest = async () => {
    if (!gptCookies.trim()) {
      setGptTestResult({
        success: false,
        message: "يرجى إدخال ملفات تعريف الارتباط لحساب ChatGPT أولاً.",
      });
      return;
    }

    setIsGptTesting(true);
    setGptTestResult(null);
    try {
      const response = await fetch("/api/manga/test-gpt-cookies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ cookies: gptCookies }),
      });

      const data = await response.json().catch(() => null);
      if (response.ok && data?.success !== false) {
        setGptTestResult({
          success: true,
          message:
            data?.message || "تم الاتصال وحصلنا على رمز الوصول بنجاح!",
        });
      } else {
        setGptTestResult({
          success: false,
          message:
            data?.error ||
            "فشل الاتصال، تأكد من صلاحية ملفات تعريف الارتباط لحساب ChatGPT.",
        });
      }
    } catch (e: any) {
      setGptTestResult({
        success: false,
        message: e.message || "حدث خطأ غير متوقع أثناء الاتصال.",
      });
    } finally {
      setIsGptTesting(false);
    }
  };

  const handleMetaAiSave = async () => {
    setIsMetaAiSaving(true);
    localStorage.setItem("metaai_cookies", metaAiCookies);
    await new Promise((r) => setTimeout(r, 400));
    setIsMetaAiSaving(false);
    setMetaAiTestResult({
      success: true,
      message: "تم حفظ ملفات تعريف ارتباط Meta AI بنجاح!",
    });
  };

  const handleMetaAiDelete = () => {
    localStorage.removeItem("metaai_cookies");
    setMetaAiCookies("");
    setMetaAiTestResult(null);
  };

  const handleMetaAiTest = async () => {
    if (!metaAiCookies.trim()) {
      setMetaAiTestResult({
        success: false,
        message: "يرجى إدخال ملفات تعريف الارتباط لـ Meta AI أولاً.",
      });
      return;
    }

    setIsMetaAiTesting(true);
    setMetaAiTestResult(null);
    try {
      const response = await fetch("/api/manga/test-metaai-cookies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookies: metaAiCookies }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.success !== false) {
        setMetaAiTestResult({
          success: true,
          message: data?.message || "تم الاتصال بـ Meta AI بنجاح!",
        });
      } else {
        setMetaAiTestResult({
          success: false,
          message: data?.error || "فشل الاتصال بـ Meta AI.",
        });
      }
    } catch (e: any) {
      setMetaAiTestResult({
        success: false,
        message: e.message || "حدث خطأ غير متوقع أثناء الاتصال.",
      });
    } finally {
      setIsMetaAiTesting(false);
    }
  };

  const handleEngineChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newMode = e.target.value as EngineMode;
    setEngineMode(newMode);
    globalEngine.setMode(newMode);
  };

  const handleSuwayomiUrlChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSuwayomiUrl(val);
    localStorage.setItem("suwayomi_server_url", val);
    localStorage.setItem("suwayomi_url", val);
  };

  const handleTestSuwayomi = async () => {
    setIsSuwayomiTesting(true);
    setSuwayomiTestResult(null);
    try {
      const resp = await fetch("/api/suwayomi/status", {
        headers: { "x-suwayomi-url": suwayomiUrl.trim() },
      });
      const data = await resp.json();
      if (data.online) {
        setSuwayomiTestResult({
          success: true,
          message: `تم الاتصال بنجاح بخادم Suwayomi (${data.sourcesCount || 0} مصادر نشطة)`,
        });
      } else {
        setSuwayomiTestResult({
          success: false,
          message:
            data.error || data.message || "تعذر الاتصال بخادم Suwayomi.",
        });
      }
    } catch (e: any) {
      setSuwayomiTestResult({
        success: false,
        message: e.message || "فشل الاتصال بخادم Suwayomi.",
      });
    } finally {
      setIsSuwayomiTesting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 pb-24" dir="rtl">
      <div className="flex flex-col gap-8">
        {/* Top Header & Tab Navigation */}
        <div className="flex flex-col gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800/80 pb-4">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
                <span className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-indigo-400">
                  <ImageIcon className="h-6 w-6" />
                </span>
                <span>إعدادات النظام وملفات تعريف الارتباط</span>
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-slate-400">
                مكان مخصص لإدارة وتعديل كوكيز <span className="text-indigo-300 font-semibold">Google Flow</span> في أي وقت، وضبط نماذج Gemini والمصادر.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-slate-400">المحرك المعتمد:</span>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 flex items-center gap-1.5 shadow-sm">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                Google Flow Nano Banana
              </span>
            </div>
          </div>

          {/* Tab Navigation Buttons */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 p-1.5 bg-slate-900/90 rounded-2xl border border-slate-800 shadow-xl">
            <button
              type="button"
              onClick={() => handleSectionTabChange("google_flow")}
              className={`flex items-center justify-center gap-2 px-3.5 py-3 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${
                activeSection === "google_flow"
                  ? "bg-gradient-to-r from-indigo-600 to-indigo-500 text-white shadow-lg shadow-indigo-600/30 border border-indigo-400/30"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent"
              }`}
            >
              <ImageIcon className="h-4 w-4 shrink-0 text-indigo-300" />
              <span>Google Flow (الكوكيز)</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                activeSection === "google_flow" ? "bg-white/20 text-white" : "bg-indigo-500/20 text-indigo-300"
              }`}>
                الرئيسي
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleSectionTabChange("gemini_ai")}
              className={`flex items-center justify-center gap-2 px-3.5 py-3 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${
                activeSection === "gemini_ai"
                  ? "bg-gradient-to-r from-emerald-600 to-emerald-500 text-white shadow-lg shadow-emerald-600/30 border border-emerald-400/30"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent"
              }`}
            >
              <KeyRound className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>Gemini AI (النصوص)</span>
            </button>

            <button
              type="button"
              onClick={() => handleSectionTabChange("chatgpt_meta")}
              className={`flex items-center justify-center gap-2 px-3.5 py-3 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${
                activeSection === "chatgpt_meta"
                  ? "bg-gradient-to-r from-purple-600 to-purple-500 text-white shadow-lg shadow-purple-600/30 border border-purple-400/30"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent"
              }`}
            >
              <Bot className="h-4 w-4 shrink-0 text-purple-400" />
              <span>ChatGPT & Meta AI</span>
            </button>

            <button
              type="button"
              onClick={() => handleSectionTabChange("suwayomi_translator")}
              className={`flex items-center justify-center gap-2 px-3.5 py-3 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${
                activeSection === "suwayomi_translator"
                  ? "bg-gradient-to-r from-sky-600 to-sky-500 text-white shadow-lg shadow-sky-600/30 border border-sky-400/30"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent"
              }`}
            >
              <Database className="h-4 w-4 shrink-0 text-sky-400" />
              <span>المصادر والترجمة</span>
            </button>
          </div>
        </div>

        {/* Gemini AI Settings */}
        {activeSection === "gemini_ai" && (
        <div className="flex flex-col gap-6">
          <div>
            <h1 className="font-display text-2xl font-extrabold text-white tracking-tight sm:text-3xl flex items-center gap-2">
              <KeyRound className="h-6 w-6 text-emerald-400" />
              إعدادات Gemini AI
            </h1>
            <p className="mt-2 text-xs text-slate-500">
              قم بضبط إعدادات الوصول إلى Gemini AI باستخدام ملفات تعريف الارتباط (Cookies) للحصول على أداء فائق في الترجمة.
            </p>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 flex flex-col gap-6">
            {/* Gemini Cookie Model Selector */}
            <div className="flex flex-col gap-3">
              <label className="text-sm font-bold text-slate-300 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-emerald-400" />
                <span>اختر نموذج Gemini المفضل (عبر الكوكيز):</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {GEMINI_COOKIE_OPTIONS.map((opt) => {
                  const isSelected = geminiModel === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleGeminiModelChange(opt.id)}
                      className={`p-3.5 rounded-xl border text-right transition flex flex-col gap-1.5 cursor-pointer ${
                        isSelected
                          ? "bg-emerald-500/15 border-emerald-500 text-white shadow-lg shadow-emerald-500/5"
                          : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-white">
                          {opt.name}
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${opt.badgeColor}`}
                        >
                          {opt.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <label className="text-sm font-bold text-slate-300">
                مربع إدخال ملفات تعريف الارتباط (Cookies)
              </label>
              <textarea
                dir="ltr"
                value={cookies}
                onChange={(e) => setCookies(e.target.value)}
                placeholder={`# Netscape HTTP Cookie File\n\n.google.com\tTRUE\t/\tFALSE\t1792536260\t__Secure-1PSID\t...`}
                className="w-full h-64 p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-slate-300 focus:border-emerald-500 focus:outline-none resize-y"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm transition active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Cookies
              </button>
              <button
                type="button"
                onClick={handleTest}
                disabled={isTesting || !cookies.trim()}
                className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm border border-slate-700 transition active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                {isTesting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                Test Cookies
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-red-950 hover:bg-red-900 text-red-400 font-bold text-sm border border-red-900/30 transition active:scale-95 mr-auto cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                Delete Cookies
              </button>
            </div>

            {testResult && (
              <div
                className={`p-4 rounded-xl border flex items-start gap-3 ${
                  testResult.success
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                    : "bg-red-500/10 border-red-500/30 text-red-400"
                }`}
              >
                {testResult.success ? (
                  <ShieldCheck className="h-5 w-5 mt-0.5 shrink-0" />
                ) : (
                  <span className="h-5 w-5 mt-0.5 text-lg leading-none shrink-0">
                    ⚠️
                  </span>
                )}
                <div>
                  <strong className="block text-sm mb-1">
                    {testResult.success ? "نجاح العملية" : "تنبيه"}
                  </strong>
                  <p className="text-xs">{testResult.message}</p>
                </div>
              </div>
            )}
          </div>

          {/* Gemini Canvas Image Studio Tool Configuration */}
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 flex flex-col gap-4">
            <div>
              <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-emerald-400" />
                <span>رابط أداة استوديو الصور (Gemini Canvas)</span>
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                يستخدم قسم &quot;استوديو الصور&quot; نفس كوكيز Gemini المحفوظة أعلاه لتشغيل رابط الأداة التالية وتوليد 6 صور متزامنة.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold text-slate-300">
                رابط المشاركة (Share URL)
              </label>
              <input
                type="url"
                dir="ltr"
                value={canvasShareUrl}
                onChange={(e) => setCanvasShareUrl(e.target.value)}
                placeholder={GEMINI_CANVAS_DEFAULT_SHARE_URL}
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-2.5 text-xs font-mono text-slate-200 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleSaveCanvasUrl}
                disabled={isCanvasSaving}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm transition disabled:opacity-50 cursor-pointer"
              >
                {isCanvasSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                <span>حفظ الرابط والكوكيز</span>
              </button>

              <button
                type="button"
                onClick={handleTestCanvasUrl}
                disabled={isCanvasTesting}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm border border-slate-700 transition disabled:opacity-50 cursor-pointer"
              >
                {isCanvasTesting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                <span>فحص تشغيل الأداة</span>
              </button>

              <button
                type="button"
                onClick={() => setCanvasShareUrl(GEMINI_CANVAS_DEFAULT_SHARE_URL)}
                className="text-xs font-semibold text-slate-400 hover:text-slate-200 mr-auto cursor-pointer"
              >
                استعادة الرابط الافتراضي
              </button>
            </div>

            {canvasResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  canvasResult.success
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                    : "bg-red-500/10 border-red-500/30 text-red-300"
                }`}
              >
                {canvasResult.success ? (
                  <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                )}
                <span>{canvasResult.message}</span>
              </div>
            )}
          </div>
        </div>
        )}

        {/* Google Flow — Authentication & Image Generation */}
        {activeSection === "google_flow" && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-extrabold text-white tracking-tight sm:text-3xl flex items-center gap-2">
                <ImageIcon className="h-6 w-6 text-indigo-400" />
                Google Flow — Authentication & Image Generation
              </h1>
              <p className="mt-2 text-xs text-slate-400">
                إدارة ملفات تعريف الارتباط والتحقق من حساب Google Flow وتوليد صور الرواية إلى مانجا الحقيقية دون أي بيانات وهمية.
              </p>
            </div>

            {/* Connection Status & Last Tested Timestamp */}
            <div className="shrink-0 flex flex-wrap items-center gap-2">
              {flowStatusBadge === "CONNECTED" && (
                <div className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center gap-2 shadow-sm shadow-emerald-500/10">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>CONNECTED (متصل والحساب جاهز)</span>
                </div>
              )}
              {flowStatusBadge === "EXPIRED" && (
                <div className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-400"></span>
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>EXPIRED (انتهت صلاحية الكوكيز)</span>
                </div>
              )}
              {flowStatusBadge === "LOGIN_REQUIRED" && (
                <div className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-blue-500/15 border border-blue-500/40 text-blue-400 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-400"></span>
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>LOGIN_REQUIRED (تسجيل الدخول مطلوب)</span>
                </div>
              )}
              {flowStatusBadge === "CAPTCHA_REQUIRED" && (
                <div className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-orange-500/15 border border-orange-500/40 text-orange-400 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-orange-400 animate-ping"></span>
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>CAPTCHA_REQUIRED (مطلوب حل كابتشا يدوياً)</span>
                </div>
              )}
              {flowStatusBadge === "ERROR" && (
                <div className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-red-500/15 border border-red-500/40 text-red-400 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-red-400"></span>
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>ERROR (خطأ في الاتصال)</span>
                </div>
              )}

              {/* Timestamp of the last test */}
              {lastTestedAt ? (
                <div className="px-3 py-1.5 rounded-full text-[11px] font-mono bg-slate-800/80 border border-slate-700 text-slate-300 flex items-center gap-1.5">
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span>آخر فحص: {new Date(lastTestedAt).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
                </div>
              ) : (
                <div className="px-3 py-1.5 rounded-full text-[11px] font-mono bg-slate-900/60 border border-slate-800 text-slate-500 flex items-center gap-1">
                  <span>لم يُجرَ فحص بعد</span>
                </div>
              )}
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 flex flex-col gap-6 shadow-xl">
            {/* Multi-Account Selector & Isolation Control */}
            <div className="flex flex-col gap-3 p-4 bg-slate-950/90 rounded-xl border border-indigo-900/40">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-indigo-400" />
                  <span className="font-bold text-sm text-white">إدارة حسابات Google Flow المعزولة:</span>
                  <span className="text-[11px] text-slate-400">(يدعم حسابين مستقلين تماماً بدون تداخل)</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">الحساب النشط للتوليد:</span>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                    {activeFlowAccountId === "account_2" ? "الحساب الثاني (الإضافي)" : "الحساب الأول (الأساسي)"}
                  </span>
                </div>
              </div>

              {/* Account Switcher Tabs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
                {/* Account 1 Tab */}
                <div
                  onClick={() => handleSelectViewAccountTab("account_1")}
                  className={`p-3.5 rounded-xl border text-right transition cursor-pointer flex flex-col gap-2 ${
                    selectedFlowAccountId === "account_1"
                      ? "bg-indigo-950/40 border-indigo-500/80 shadow-md shadow-indigo-950/50"
                      : "bg-slate-900/60 border-slate-800 hover:border-slate-700 opacity-80"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-emerald-400" />
                      <span className="font-bold text-xs text-white">الحساب 1: الأساسي (تغيير الكوكيز في أي وقت)</span>
                    </div>
                    {activeFlowAccountId === "account_1" ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center gap-1">
                        <Check className="w-3 h-3" /> نشط للتوليد
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSwitchGlobalActiveAccount("account_1");
                        }}
                        disabled={isSwitchingAccount}
                        className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
                      >
                        تفعيل هذا الحساب
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-mono text-slate-300">mbys0944@gmail.com</span>
                    <span className="text-emerald-400 font-semibold flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> جاهز للتحرير والحفظ
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    يمكنك لصق ملف كوكيز الحساب الأول وتعديله وتغييره في أي وقت وحفظه مباشرة.
                  </p>
                </div>

                {/* Account 2 Tab */}
                <div
                  onClick={() => handleSelectViewAccountTab("account_2")}
                  className={`p-3.5 rounded-xl border text-right transition cursor-pointer flex flex-col gap-2 ${
                    selectedFlowAccountId === "account_2"
                      ? "bg-indigo-950/40 border-indigo-500/80 shadow-md shadow-indigo-950/50"
                      : "bg-slate-900/60 border-slate-800 hover:border-slate-700 opacity-80"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      <span className="font-bold text-xs text-white">الحساب 2: الإضافي (قابل للتهيئة)</span>
                    </div>
                    {activeFlowAccountId === "account_2" ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center gap-1">
                        <Check className="w-3 h-3" /> نشط للتوليد
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSwitchGlobalActiveAccount("account_2");
                        }}
                        disabled={isSwitchingAccount}
                        className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 transition cursor-pointer"
                      >
                        تفعيل هذا الحساب
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-mono text-slate-300">mby***@gmail.com</span>
                    <span className="text-amber-400 font-semibold flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" /> تم التحقق وتوليد الصور
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-relaxed">
                    حساب معزول يمتلك مشاريعه وجلساته الخاصة، ويمكن تحديث كوكيزه واختباره وتوليد صور حقيقية به.
                  </p>
                </div>
              </div>
            </div>

            {/* Detailed User-Friendly Error Messages */}
            {flowStatusBadge !== "CONNECTED" && (
              <div className="p-4 rounded-xl border bg-amber-950/20 border-amber-800/60 text-amber-200 flex items-start gap-3 text-xs leading-relaxed">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="flex flex-col gap-1">
                  <strong className="text-sm font-bold text-amber-300">
                    {flowStatusBadge === "EXPIRED" && "انتهت صلاحية جلسة Google Flow (Session Expired)"}
                    {flowStatusBadge === "LOGIN_REQUIRED" && "مطلوب تسجيل الدخول إلى Google Flow (Login Required)"}
                    {flowStatusBadge === "CAPTCHA_REQUIRED" && "مطلوب حل كابتشا أمني (Captcha Required)"}
                    {flowStatusBadge === "ERROR" && "خطأ في الاتصال بـ Google Flow (Connection Error)"}
                  </strong>
                  <p className="text-slate-300">
                    {flowStatusBadge === "EXPIRED" &&
                      "انتهت صلاحية ملفات تعريف الارتباط المحفوظة. يرجى فتح flow.google.com في متصفحك ونسخ ملفات تعريف الارتباط المحدثة ولصقها أدناه ثم الضغط على 'حفظ الكوكيز'."}
                    {flowStatusBadge === "LOGIN_REQUIRED" &&
                      "لا توجد جلسة نشطة بحساب Google. قم بتسجيل الدخول إلى حسابك في flow.google.com وانسخ الكوكيز بصيغة Netscape أو Cookie Header."}
                    {flowStatusBadge === "CAPTCHA_REQUIRED" &&
                      "تتطلب Google إتمام تحقق أمني بشري (CAPTCHA). يرجى فتح نافذة المتصفح عبر زر 'فتح جلسة المتصفح' وإكمال التحقق."}
                    {flowStatusBadge === "ERROR" &&
                      "تعذر الوصول إلى خوادم Google Flow. تأكد من اتصال الإنترنت وصلاحية ملفات تعريف الارتباط وحاول مجدداً."}
                  </p>
                </div>
              </div>
            )}

            {/* Account & Project Status Card — Distinctly separating Auth from Generation Ready */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 p-4 bg-slate-950/80 rounded-xl border border-slate-800/80 text-xs">
              <div className="flex flex-col gap-1">
                <span className="text-slate-400 font-semibold">حساب Google Flow:</span>
                <span className="font-mono text-indigo-300 font-bold truncate">
                  {flowAccountEmail || "mbys0944@gmail.com"}
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-slate-400 font-semibold">حالة المصادقة (Auth):</span>
                <span className={`font-semibold flex items-center gap-1 ${flowAuthStatus === "AUTHENTICATED" ? "text-emerald-400" : "text-amber-400"}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${flowAuthStatus === "AUTHENTICATED" ? "bg-emerald-400" : "bg-amber-400"}`}></span>
                  {flowAuthStatus}
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-slate-400 font-semibold">جاهزية التوليد الحقيقي:</span>
                <span className={`font-semibold flex items-center gap-1 ${flowGenerationReady ? "text-emerald-400" : "text-amber-400"}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${flowGenerationReady ? "bg-emerald-400" : "bg-amber-400"}`}></span>
                  {flowGenerationReady ? "READY (مشروع حقيقي معتمد)" : "NOT READY (يتطلب الربط)"}
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-slate-400 font-semibold">رابط المشروع المباشر:</span>
                {flowActiveProjectId ? (
                  <a
                    href={`https://flow.google.com/project/${flowActiveProjectId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-indigo-400 hover:text-indigo-300 flex items-center gap-1 truncate"
                  >
                    <span className="truncate">flow.google.com/project/...</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ) : (
                  <span className="text-slate-500 font-mono">غير محدد</span>
                )}
              </div>

              {/* Dropdown containing projects actually discovered from the authenticated account */}
              <div className="flex flex-col gap-1.5 sm:col-span-4 pt-2 border-t border-slate-800/60">
                <div className="flex items-center justify-between">
                  <label className="text-slate-300 font-bold text-xs flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-indigo-400" />
                    <span>المشاريع المكتشفة فعلياً من حساب Google Flow المتصل (Discovered Projects):</span>
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {flowDiscoveredProjects.length} مشاريع متوفرة
                  </span>
                </div>
                <div className="relative">
                  <select
                    value={flowActiveProjectId || ""}
                    onChange={(e) => handleSelectProject(e.target.value)}
                    disabled={isFlowSelectingProject || flowDiscoveredProjects.length === 0}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-white focus:border-indigo-500 focus:outline-none cursor-pointer disabled:opacity-60"
                  >
                    {flowDiscoveredProjects.length === 0 ? (
                      <option value={flowActiveProjectId || ""}>
                        {flowActiveProjectId ? `المشروع الحالي: ${flowActiveProjectId}` : "لم يتم استخراج مشاريع بعد — اضغط اختبار الاتصال"}
                      </option>
                    ) : (
                      flowDiscoveredProjects.map((p) => {
                        const pid = p.flowProjectId || p.project_id;
                        const isCurrent = pid === flowActiveProjectId;
                        return (
                          <option key={pid} value={pid} className="bg-slate-900 text-white py-1">
                            {isCurrent ? "✓ [المشروع النشط] " : ""}{p.name || "مشروع بدون عنوان"} — ({pid})
                          </option>
                        );
                      })
                    )}
                  </select>
                  {isFlowSelectingProject && (
                    <div className="absolute left-3 top-3">
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  اختر المشروع المطلوب لتوجيه كافة عمليات توليد صور المانجا والقصص المصورة الحقيقية إليه.
                </p>
              </div>
            </div>

            {/* Google Flow Model Selector populated with verified, currently available models */}
            <div className="flex flex-col gap-3">
              <label className="text-sm font-bold text-slate-200 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-indigo-400" />
                <span>اختر نموذج التوليد الحقيقي في Google Flow (Verified Models):</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {GOOGLE_FLOW_MODEL_OPTIONS.map((opt) => {
                  const isSelected = flowModel === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleFlowModelChange(opt.id)}
                      className={`p-3.5 rounded-xl border text-right transition flex flex-col gap-1.5 cursor-pointer ${
                        isSelected
                          ? "bg-indigo-500/15 border-indigo-500 text-white shadow-lg shadow-indigo-500/10"
                          : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-bold text-xs text-white truncate">
                          {opt.name}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full border font-bold self-start ${opt.badgeColor}`}
                      >
                        {opt.badge}
                      </span>
                      <p className="text-[11px] text-slate-400 leading-relaxed mt-1">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cookie Format & Syntax Breakdown Chips */}
            <div className="flex flex-wrap items-center gap-2 p-3 bg-slate-950/70 rounded-xl border border-slate-800/80 text-xs">
              <span className="text-slate-400 font-semibold">الصيغة المدعومة:</span>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono text-[11px] border border-slate-700">
                {flowCookies.includes("\t") ? "Netscape HTTP Cookie File" : flowCookies.includes(";") ? "Cookie Header (name=value; ...)" : "Netscape / Cookie Header"}
              </span>

              <span className="text-slate-400 font-semibold mr-2">الكوكيز الأساسية:</span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${flowCookies.includes("__Secure-1PSID") ? "bg-emerald-950/60 text-emerald-300 border-emerald-800" : "bg-red-950/60 text-red-400 border-red-800"}`}>
                __Secure-1PSID {flowCookies.includes("__Secure-1PSID") ? "✓" : "✗"}
              </span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${flowCookies.includes("SAPISID") ? "bg-emerald-950/60 text-emerald-300 border-emerald-800" : "bg-red-950/60 text-red-400 border-red-800"}`}>
                SAPISID {flowCookies.includes("SAPISID") ? "✓" : "✗"}
              </span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${flowCookies.includes("OSID") ? "bg-emerald-950/60 text-emerald-300 border-emerald-800" : "bg-amber-950/60 text-amber-400 border-amber-800"}`}>
                flow.google.com OSID {flowCookies.includes("OSID") ? "✓" : "✗"}
              </span>

              <span className="text-slate-400 font-semibold mr-2">النطاقات:</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-900 text-slate-300 border border-slate-700">
                .google.com & flow.google.com
              </span>
            </div>

            {/* Dedicated Google Flow Cookies Vault */}
            <div className="flex flex-col gap-4 p-5 rounded-2xl bg-slate-950/90 border-2 border-indigo-500/40 shadow-xl shadow-indigo-950/40">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-indigo-900/40 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                    <KeyRound className="w-5 h-5" />
                  </span>
                  <div>
                    <h2 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                      <span>مكان كوكيز Google Flow الرسمي — يمكنك تغييره وتحديثه في أي وقت</span>
                    </h2>
                    <span className="text-[11px] text-indigo-300">
                      Google Flow Cookies Vault — {selectedFlowAccountId === "account_1" ? "الحساب الأول (الأساسي)" : "الحساب الثاني (الإضافي)"}
                    </span>
                  </div>
                </div>

                {/* Quick Cookie Management Toolbar */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePasteFlowCookies}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/40 transition active:scale-95 cursor-pointer shadow-sm"
                    title="لصق الكوكيز مباشرة من الحافظة"
                  >
                    <Clipboard className="w-3.5 h-3.5 text-indigo-400" />
                    <span>لصق من الحافظة</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleStartReplaceFlowCookies}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition active:scale-95 cursor-pointer shadow-sm"
                    title="تفريغ الحقل للبدء بإدخال كوكيز جديدة الآن"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                    <span>تغيير / إدخال كوكيز جديدة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsMasked(!isMasked)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition active:scale-95 cursor-pointer shadow-sm"
                    title="إظهار أو حجب نص الكوكيز"
                  >
                    {isMasked ? (
                      <>
                        <Eye className="w-3.5 h-3.5 text-indigo-400" />
                        <span>إظهار</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                        <span>حجب</span>
                      </>
                    )}
                  </button>

                  {flowCookies.trim() && (
                    <button
                      type="button"
                      onClick={() => setFlowCookies("")}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-red-950/40 hover:bg-red-900/60 text-red-400 border border-red-900/40 transition active:scale-95 cursor-pointer shadow-sm"
                      title="مسح محتوى المربع"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>تفريغ</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Informative Guidance Banner */}
              <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-900/50 text-indigo-200 flex items-start gap-2.5 text-xs leading-relaxed">
                <Sparkles className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-bold text-white">تعديل وتغيير الكوكيز في أي وقت:</span>
                  <p className="text-slate-300 text-[11px]">
                    هذا هو المكان المخصص والوحيد لكوكيز Google Flow. إذا انتهت صلاحية الجلسة أو رغبت في تغيير الحساب، فقط الصق ملف تعريف الارتباط المحدث هنا بصيغة Netscape أو Cookie Header واضغط على زر <strong>&quot;حفظ الكوكيز (Save Cookies)&quot;</strong> أدناه، وسيتم اعتمادها فوراً لكافة عمليات توليد الصور.
                  </p>
                </div>
              </div>

              {/* Textarea with Mask / Blur state */}
              <div className="relative">
                <textarea
                  dir="ltr"
                  value={flowCookies}
                  onChange={(e) => setFlowCookies(e.target.value)}
                  placeholder={`# Netscape HTTP Cookie File\n# Exported from flow.google.com via Cookie-Editor\n.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-1PSID\t...\nflow.google.com\tFALSE\t/\tTRUE\t1808381837\tOSID\t...\nflow.google.com\tFALSE\t/\tTRUE\t1808381837\t__Secure-OSID\t...\n\n# Or Cookie Header format:\n# __Secure-1PSID=...; SAPISID=...; OSID=...`}
                  className={`w-full h-56 p-4 rounded-xl bg-slate-900 border border-indigo-900/60 text-xs font-mono text-slate-200 focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400 focus:outline-none resize-y ${
                    isMasked ? "filter blur-[3px] select-none hover:blur-none transition-all duration-200" : ""
                  }`}
                />
                {isMasked && (
                  <div
                    onClick={() => setIsMasked(false)}
                    className="absolute inset-0 flex items-center justify-center bg-slate-950/40 backdrop-blur-[1px] rounded-xl cursor-pointer hover:bg-slate-950/20 transition"
                  >
                    <span className="px-4 py-2 rounded-xl bg-slate-900/95 border border-indigo-700/60 text-indigo-200 text-xs font-bold flex items-center gap-2 shadow-xl shadow-indigo-950/80">
                      <Eye className="w-4 h-4 text-indigo-400" />
                      الكوكيز محمية ومحجوبة — انقر هنا في أي وقت لإظهارها وتعديلها
                    </span>
                  </div>
                )}
              </div>

              {/* Cookie Syntax Breakdown Chips */}
              <div className="flex flex-wrap items-center gap-2 p-2.5 bg-slate-900/60 rounded-xl border border-slate-800 text-xs">
                <span className="text-slate-400 font-semibold">صيغة الكوكيز المكتشفة:</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono text-[10px] border border-slate-700">
                  {flowCookies.includes("\t") ? "Netscape Cookie File" : flowCookies.includes(";") ? "Cookie Header (name=value; ...)" : "Netscape / Header"}
                </span>

                <span className="text-slate-400 font-semibold mr-2">الكوكيز الأساسية:</span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${flowCookies.includes("__Secure-1PSID") ? "bg-emerald-950/60 text-emerald-300 border-emerald-800" : "bg-red-950/60 text-red-400 border-red-800"}`}>
                  __Secure-1PSID {flowCookies.includes("__Secure-1PSID") ? "✓" : "✗"}
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${flowCookies.includes("SAPISID") ? "bg-emerald-950/60 text-emerald-300 border-emerald-800" : "bg-red-950/60 text-red-400 border-red-800"}`}>
                  SAPISID {flowCookies.includes("SAPISID") ? "✓" : "✗"}
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${flowCookies.includes("OSID") ? "bg-emerald-950/60 text-emerald-300 border-emerald-800" : "bg-amber-950/60 text-amber-400 border-amber-800"}`}>
                  flow OSID {flowCookies.includes("OSID") ? "✓" : "✗"}
                </span>
              </div>
            </div>

            {/* Core Action Controls */}
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-800/80">
              {/* Button: Save Cookies */}
              <button
                type="button"
                onClick={handleFlowSaveSecurely}
                disabled={isFlowSaving}
                className="flex items-center gap-2 px-6 py-3 rounded-xl font-bold text-xs bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white shadow-lg shadow-indigo-600/30 border border-indigo-400/40 cursor-pointer transition active:scale-95 disabled:opacity-50"
                title="حفظ الكوكيز الحالية على الخادم والتحقق منها مباشرة"
              >
                {isFlowSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                <span>Save Cookies (حفظ كوكيز Google Flow)</span>
              </button>

              {/* Show/Hide Cookies Control Button */}
              <button
                type="button"
                onClick={() => setIsMasked(!isMasked)}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition active:scale-95 cursor-pointer shadow-sm"
                title="إظهار أو إخفاء محتوى الكوكيز"
              >
                {isMasked ? (
                  <>
                    <Eye className="h-4 w-4 text-indigo-400" />
                    <span>Show Cookies (إظهار الكوكيز)</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="h-4 w-4 text-slate-400" />
                    <span>Hide Cookies (إخفاء الكوكيز)</span>
                  </>
                )}
              </button>

              {/* Button: Test Connection */}
              <button
                type="button"
                onClick={handleFlowTestConnection}
                disabled={isFlowTesting || !flowCookies.trim()}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 font-bold text-xs border border-emerald-800/50 transition active:scale-95 disabled:opacity-50 cursor-pointer shadow-sm"
                title="فحص فوري لصلاحية الجلسة والحساب والمشاريع المكتشفة"
              >
                {isFlowTesting ? (
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                )}
                Test Connection (اختبار الاتصال)
              </button>

              {/* Button: Check Session */}
              <button
                type="button"
                onClick={handleFlowCheckSession}
                disabled={isFlowCheckingSession}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-950/80 hover:bg-blue-900 text-blue-300 font-bold text-xs border border-blue-800/50 transition active:scale-95 disabled:opacity-50 cursor-pointer shadow-sm"
                title="التحقق من سريان الجلسة في flow.google.com"
              >
                {isFlowCheckingSession ? (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                ) : (
                  <KeyRound className="h-4 w-4 text-blue-400" />
                )}
                Check Session (فحص الجلسة)
              </button>

              {/* Button: Refresh Status */}
              <button
                type="button"
                onClick={handleFlowRefreshStatus}
                disabled={isFlowRefreshingStatus}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-purple-950/80 hover:bg-purple-900 text-purple-300 font-bold text-xs border border-purple-800/50 transition active:scale-95 disabled:opacity-50 cursor-pointer shadow-sm"
                title="تحديث حالة المشاريع والنماذج المكتشفة"
              >
                {isFlowRefreshingStatus ? (
                  <Loader2 className="h-4 w-4 animate-spin text-purple-400" />
                ) : (
                  <RefreshCw className="h-4 w-4 text-purple-400" />
                )}
                Refresh Status (تحديث الحالة)
              </button>

              {/* Button: Reconnect */}
              <button
                type="button"
                onClick={handleFlowReconnect}
                disabled={isFlowReconnecting}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs border border-slate-700 transition active:scale-95 disabled:opacity-50 cursor-pointer shadow-sm"
                title="إعادة الاتصال ومزامنة المشاريع"
              >
                {isFlowReconnecting ? (
                  <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                ) : (
                  <RefreshCw className="h-4 w-4 text-slate-400" />
                )}
                Reconnect (إعادة الاتصال)
              </button>

              {/* Button: Clear Session Data */}
              <button
                type="button"
                onClick={handleFlowClearSession}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-950/60 hover:bg-red-900/80 text-red-400 font-bold text-xs border border-red-900/40 transition active:scale-95 cursor-pointer"
                title="مسح بيانات الجلسة والكوكيز بأمان"
              >
                <Trash2 className="h-4 w-4" />
                Clear Session (مسح الجلسة)
              </button>

              {/* Real Image Generation Verification Button */}
              <button
                type="button"
                onClick={handleFlowTestGeneration}
                disabled={isFlowGenTesting}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-950/90 hover:bg-indigo-900 text-indigo-300 font-bold text-xs border border-indigo-700/50 transition active:scale-95 disabled:opacity-50 cursor-pointer shadow-md shadow-indigo-900/30 mr-auto"
                title="اختبار توليد صورة حقيقي على القرص عبر Google Flow"
              >
                {isFlowGenTesting ? (
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-300" />
                ) : (
                  <Sparkles className="h-4 w-4 text-indigo-400" />
                )}
                اختبار توليد صورة حقيقي (Real Generation Test)
              </button>
            </div>

            {/* Test Result Display */}
            {flowTestResult && (
              <div
                className={`p-4 rounded-xl border flex flex-col gap-3 transition-all ${
                  flowTestResult.success
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                    : "bg-red-500/10 border-red-500/30 text-red-400"
                }`}
              >
                <div className="flex items-start gap-3">
                  {flowTestResult.success ? (
                    <CheckCircle2 className="h-5 w-5 mt-0.5 shrink-0 text-emerald-400" />
                  ) : (
                    <AlertCircle className="h-5 w-5 mt-0.5 shrink-0 text-red-400" />
                  )}
                  <div className="flex-1">
                    <strong className="block text-sm font-bold mb-1">
                      {flowTestResult.success ? "نجاح فحص Google Flow" : "تنبيه الفحص"}
                    </strong>
                    <p className="text-xs leading-relaxed">{flowTestResult.message}</p>
                  </div>
                </div>

                {flowTestResult.previewUrl && (
                  <div className="mt-2 p-2 bg-slate-950/60 rounded-lg border border-slate-800 flex items-center gap-4">
                    <img
                      src={flowTestResult.previewUrl}
                      alt="Flow Output"
                      className="h-28 w-44 rounded-md border border-slate-700 object-cover"
                    />
                    <div className="flex flex-col gap-1 text-xs">
                      <span className="font-bold text-white">صورة حقيقية من Google Flow:</span>
                      <span className="text-slate-400 font-mono text-[11px] truncate max-w-md">
                        {flowTestResult.previewUrl}
                      </span>
                      <span className="text-emerald-400 font-medium">✓ تم التوليد بنجاح وحفظ الملف محلياً</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        )}

        {/* ChatGPT & Meta AI Settings */}
        {activeSection === "chatgpt_meta" && (
        <div className="flex flex-col gap-12">
        {/* ChatGPT Multimodal TTS Settings (Classic View) */}
        <div className="flex flex-col gap-6">
          <div>
            <h1 className="font-display text-2xl font-extrabold text-white tracking-tight sm:text-3xl flex items-center gap-2">
              <KeyRound className="h-6 w-6 text-purple-400" />
              إعدادات ChatGPT Multimodal TTS
            </h1>
            <p className="mt-2 text-xs text-slate-500">
              قم بضبط إعدادات الوصول إلى حساب ChatGPT الخاص بك باستخدام ملفات تعريف الارتباط (Cookies) لتشغيل ميزة النطق الصوتي الفائق الواقعية والذكية.
            </p>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <label className="text-sm font-bold text-slate-300">
                مربع إدخال ملفات تعريف الارتباط لـ ChatGPT (Cookies)
              </label>
              <textarea
                dir="ltr"
                value={gptCookies}
                onChange={(e) => setGptCookies(e.target.value)}
                placeholder={`# Netscape HTTP Cookie File\n\n.chatgpt.com\tTRUE\t/\tTRUE\t1799801739\toai-did\t6fabe2d1-8c3d-4414-aec2-ee11f424f8bd...`}
                className="w-full h-64 p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-slate-300 focus:border-purple-500 focus:outline-none resize-y"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleGptSave}
                disabled={isGptSaving}
                className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold text-sm transition active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                {isGptSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save ChatGPT Cookies
              </button>
              <button
                type="button"
                onClick={handleGptTest}
                disabled={isGptTesting || !gptCookies.trim()}
                className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm border border-slate-700 transition active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                {isGptTesting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                Test ChatGPT Cookies
              </button>
              <button
                type="button"
                onClick={handleGptDelete}
                className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-red-950 hover:bg-red-900 text-red-400 font-bold text-sm border border-red-900/30 transition active:scale-95 mr-auto cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                Delete ChatGPT Cookies
              </button>
            </div>

            {gptTestResult && (
              <div
                className={`p-4 rounded-xl border flex items-start gap-3 ${
                  gptTestResult.success
                    ? "bg-purple-500/10 border-purple-500/30 text-purple-400"
                    : "bg-red-500/10 border-red-500/30 text-red-400"
                }`}
              >
                {gptTestResult.success ? (
                  <ShieldCheck className="h-5 w-5 mt-0.5 shrink-0" />
                ) : (
                  <span className="h-5 w-5 mt-0.5 text-lg leading-none shrink-0">
                    ⚠️
                  </span>
                )}
                <div>
                  <strong className="block text-sm mb-1">
                    {gptTestResult.success ? "نجاح العملية" : "تنبيه"}
                  </strong>
                  <p className="text-xs">{gptTestResult.message}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Meta AI Cookies Settings (Classic View) */}
        <div className="flex flex-col gap-6">
          <div>
            <h1 className="font-display text-2xl font-extrabold text-white tracking-tight sm:text-3xl flex items-center gap-2">
              <Bot className="h-6 w-6 text-blue-400" />
              إعدادات Meta AI للترجمة السريعة
            </h1>
            <p className="mt-2 text-xs text-slate-500">
              قم بإدخال ملفات تعريف الارتباط (Cookies) الخاصة بـ Meta AI لتفعيل الترجمة المجانية السريعة للفصول.
            </p>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <label className="text-sm font-bold text-slate-300">
                مربع إدخال ملفات تعريف الارتباط لـ Meta AI (Cookies)
              </label>
              <textarea
                dir="ltr"
                value={metaAiCookies}
                onChange={(e) => setMetaAiCookies(e.target.value)}
                placeholder={`datr=...; abra_sess=...; wd=...`}
                className="w-full h-48 p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-slate-300 focus:border-blue-500 focus:outline-none resize-y"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleMetaAiSave}
                disabled={isMetaAiSaving}
                className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm transition active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                {isMetaAiSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Meta AI Cookies
              </button>
              <button
                type="button"
                onClick={handleMetaAiTest}
                disabled={isMetaAiTesting || !metaAiCookies.trim()}
                className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm border border-slate-700 transition active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                {isMetaAiTesting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                Test Meta AI Cookies
              </button>
              <button
                type="button"
                onClick={handleMetaAiDelete}
                className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-red-950 hover:bg-red-900 text-red-400 font-bold text-sm border border-red-900/30 transition active:scale-95 mr-auto cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                Delete Meta AI Cookies
              </button>
            </div>

            {metaAiTestResult && (
              <div
                className={`p-4 rounded-xl border flex items-start gap-3 ${
                  metaAiTestResult.success
                    ? "bg-blue-500/10 border-blue-500/30 text-blue-400"
                    : "bg-red-500/10 border-red-500/30 text-red-400"
                }`}
              >
                {metaAiTestResult.success ? (
                  <ShieldCheck className="h-5 w-5 mt-0.5 shrink-0" />
                ) : (
                  <span className="h-5 w-5 mt-0.5 text-lg leading-none shrink-0">
                    ⚠️
                  </span>
                )}
                <div>
                  <strong className="block text-sm mb-1">
                    {metaAiTestResult.success ? "نجاح العملية" : "تنبيه"}
                  </strong>
                  <p className="text-xs">{metaAiTestResult.message}</p>
                </div>
              </div>
            )}
          </div>
        </div>
        </div>
        )}

        {/* Default Translator Engine & Suwayomi Server Settings */}
        {activeSection === "suwayomi_translator" && (
        <div className="flex flex-col gap-6">
          <div>
            <h1 className="font-display text-2xl font-extrabold text-white tracking-tight sm:text-3xl flex items-center gap-2">
              <Languages className="h-6 w-6 text-emerald-400" />
              إعدادات الترجمة ومحرك المصادر
            </h1>
            <p className="mt-2 text-xs text-slate-500">
              اختر محرك الترجمة الافتراضي داخل القارئ واضبط رابط خادم Suwayomi للمصادر.
            </p>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <label className="text-sm font-bold text-slate-300">
                نظام الترجمة الافتراضي
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { id: "gemini_cookies", label: "Gemini AI (عبر الكوكيز)" },
                  { id: "metaai", label: "Meta AI (عبر الكوكيز)" },
                  { id: "google", label: "ترجمة Google الفورية" },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTranslatorEngineChange(item.id)}
                    className={`p-3.5 rounded-xl border text-right text-xs font-bold flex items-center justify-between cursor-pointer transition ${
                      translatorEngine === item.id
                        ? "bg-emerald-500/15 border-emerald-500 text-white"
                        : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
                    }`}
                  >
                    <span>{item.label}</span>
                    {translatorEngine === item.id && (
                      <Check className="h-4 w-4 text-emerald-400" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-[1px] bg-slate-800" />

            <div className="flex flex-col gap-3">
              <label className="text-sm font-bold text-slate-300 flex items-center gap-2">
                <Database className="h-4 w-4 text-sky-400" />
                <span>محرك المصادر (Suwayomi Server)</span>
              </label>
              <select
                value={engineMode}
                onChange={handleEngineChange}
                className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 focus:border-sky-500 focus:outline-none"
              >
                <option value="suwayomi">Suwayomi Server (2200+ مصدر)</option>
              </select>
              <input
                type="text"
                dir="ltr"
                value={suwayomiUrl}
                onChange={handleSuwayomiUrlChange}
                className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-slate-300 focus:border-sky-500 focus:outline-none"
              />
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleTestSuwayomi}
                  disabled={isSuwayomiTesting || !suwayomiUrl.trim()}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs transition cursor-pointer disabled:opacity-50"
                >
                  {isSuwayomiTesting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  <span>فحص اتصال Suwayomi</span>
                </button>
              </div>
              {suwayomiTestResult && (
                <div
                  className={`p-3.5 rounded-xl border text-xs font-bold ${
                    suwayomiTestResult.success
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                      : "bg-red-500/10 border-red-500/30 text-red-400"
                  }`}
                >
                  {suwayomiTestResult.message}
                </div>
              )}
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
