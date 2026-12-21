export interface AspectRatioOption {
  id: string;
  label: string;
  cssRatio: string;
}

export const GEMINI_CANVAS_DEFAULT_SHARE_URL =
  "https://gemini.google.com/share/792165fbdab09c3f5edf66ca51054918?skid=e4ae2800-f413-47b6-8378-8ef35013dc0b";

export const GEMINI_CANVAS_ASPECT_RATIOS: AspectRatioOption[] = [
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

export interface GeminiCanvasConfig {
  shareUrl: string;
  updatedAt: string;
  lastLoginCheck?: {
    ok: boolean;
    email?: string | null;
    iframeFound?: boolean;
    checkedAt: string;
    message: string;
  } | null;
}

export interface GeminiCanvasCookiesSummary {
  configured: boolean;
  cookieCount: number;
  hasPrimaryAuth: boolean;
  updatedAt: string | null;
}

export interface GeminiCanvasConfigResponse {
  success: boolean;
  config: GeminiCanvasConfig;
  defaultShareUrl: string;
  model: string;
  batchSize: number;
  batchCostUsd: number;
  aspectRatios: AspectRatioOption[];
  cookies: GeminiCanvasCookiesSummary;
  error?: string;
}

export interface GeminiCanvasTestLoginResponse {
  success: boolean;
  loggedIn: boolean;
  email: string | null;
  iframeFound: boolean;
  shareUrl: string;
  hasSignInButton: boolean;
  message: string;
  checkedAt: string;
}

export interface GeminiCanvasJobSlot {
  slotIndex: number;
  status: "queued" | "generating" | "completed" | "failed";
  imageUrl?: string;
  historyItemId?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  error?: string;
}

export interface GeminiCanvasJob {
  id: string;
  status: "starting" | "loading_tool" | "uploading_refs" | "generating" | "completed" | "partial" | "failed";
  statusMessage: string;
  prompt: string;
  aspectRatio: string;
  model: string;
  referenceCount: number;
  shareUrl: string;
  slots: GeminiCanvasJobSlot[];
  completedCount: number;
  failedCount: number;
  costUsd: number;
  error?: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface GeminiCanvasHistoryItem {
  id: string;
  jobId: string;
  slotIndex: number;
  prompt: string;
  aspectRatio: string;
  model: string;
  imageUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  referenceCount: number;
  costUsd: number;
  createdAt: string;
}

export interface GeminiCanvasHistoryResponse {
  success: boolean;
  items: GeminiCanvasHistoryItem[];
  totalCount: number;
  totalCostUsd: number;
  batchCostUsd: number;
}

export interface CanvasReferencePayload {
  name?: string;
  dataUrl?: string;
  imageUrl?: string;
}

const API_BASE = "/api/gemini-canvas";

async function safeFetchJson<T>(
  url: string,
  init: RequestInit = {},
  fallbackError = "تعذر الاتصال بخادم استوديو الصور.",
  retries = 0
): Promise<{ res: Response; data: T | null; rawText: string; isHtml: boolean }> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch (networkErr: any) {
    if (retries > 0) {
      await new Promise((r) => setTimeout(r, 1500));
      return safeFetchJson<T>(url, init, fallbackError, retries - 1);
    }
    throw new Error(networkErr?.message || "تعذر الوصول إلى الخادم. تأكد من أن التطبيق يعمل وحاول مجدداً.");
  }

  const rawText = await res.text();
  const trimmed = rawText.trim();
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const isHtml =
    contentType.includes("text/html") ||
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html/i.test(trimmed);

  if (isHtml) {
    if (retries > 0 && (res.status === 502 || res.status === 503 || res.status === 504)) {
      await new Promise((r) => setTimeout(r, 1500));
      return safeFetchJson<T>(url, init, fallbackError, retries - 1);
    }
    if (res.status === 502 || res.status === 503) {
      throw new Error("الخادم يعيد التشغيل أو غير جاهز بعد (502). انتظر لحظات ثم أعد المحاولة.");
    }
    if (res.status === 504) {
      throw new Error("انتهت مهلة استجابة الخادم (504). يرجى المحاولة مرة أخرى.");
    }
    throw new Error(`الخادم أعاد صفحة HTML بدلاً من JSON (HTTP ${res.status}). يرجى إعادة تحميل الصفحة والمحاولة مجدداً.`);
  }

  if (!trimmed) {
    return { res, data: null, rawText, isHtml: false };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return { res, data: parsed, rawText, isHtml: false };
  } catch {
    throw new Error(`${fallbackError} (استجابة غير صالحة من الخادم: HTTP ${res.status})`);
  }
}

export async function fetchGeminiCanvasConfig(): Promise<GeminiCanvasConfigResponse> {
  const { res, data } = await safeFetchJson<GeminiCanvasConfigResponse>(
    `${API_BASE}/config`,
    { method: "GET" },
    "تعذر تحميل إعدادات أداة Gemini Canvas.",
    1
  );
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "تعذر تحميل إعدادات أداة Gemini Canvas.");
  }
  return data;
}

export async function saveGeminiCanvasConfig(payload: {
  shareUrl?: string;
  cookies?: string;
}): Promise<{
  success: boolean;
  config: GeminiCanvasConfig;
  cookies: GeminiCanvasCookiesSummary;
  message?: string;
  error?: string;
}> {
  const { res, data } = await safeFetchJson<{
    success: boolean;
    config: GeminiCanvasConfig;
    cookies: GeminiCanvasCookiesSummary;
    message?: string;
    error?: string;
  }>(
    `${API_BASE}/config`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    "تعذر حفظ إعدادات أداة Gemini Canvas."
  );
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "تعذر حفظ إعدادات أداة Gemini Canvas.");
  }
  return data;
}

export async function testGeminiCanvasLogin(payload?: {
  shareUrl?: string;
  cookies?: string;
}): Promise<GeminiCanvasTestLoginResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 95_000);
  try {
    const { data } = await safeFetchJson<GeminiCanvasTestLoginResponse>(
      `${API_BASE}/test-login`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload || {}),
        signal: controller.signal,
      },
      "تعذر اختبار تسجيل الدخول عبر الكوكيز."
    );
    if (!data) {
      throw new Error("لم يعِد الخادم نتيجة فحص الجلسة.");
    }
    return data;
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("انتهت مهلة فحص الاتصال بالأداة (95 ثانية). يرجى المحاولة مرة أخرى.");
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function startGeminiCanvasGeneration(payload: {
  prompt: string;
  aspectRatio: string;
  referenceImages: CanvasReferencePayload[];
  cookies?: string;
  shareUrl?: string;
}): Promise<{ success: boolean; jobId: string; job: GeminiCanvasJob }> {
  const { res, data } = await safeFetchJson<{
    success: boolean;
    jobId: string;
    job: GeminiCanvasJob;
    error?: string;
  }>(
    `${API_BASE}/generate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    "تعذر بدء توليد الصور عبر أداة Gemini Canvas."
  );
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "تعذر بدء توليد الصور عبر أداة Gemini Canvas.");
  }
  return data;
}

export async function fetchGeminiCanvasJob(jobId: string): Promise<GeminiCanvasJob> {
  const { res, data } = await safeFetchJson<{
    success: boolean;
    job?: GeminiCanvasJob;
    error?: string;
  }>(
    `${API_BASE}/jobs/${encodeURIComponent(jobId)}`,
    { method: "GET" },
    "تعذر متابعة حالة التوليد.",
    1
  );
  if (!res.ok || !data?.success || !data?.job) {
    throw new Error(data?.error || "تعذر متابعة حالة التوليد.");
  }
  return data.job;
}

export async function fetchGeminiCanvasHistory(): Promise<GeminiCanvasHistoryResponse> {
  const { res, data } = await safeFetchJson<GeminiCanvasHistoryResponse & { error?: string }>(
    `${API_BASE}/history`,
    { method: "GET" },
    "تعذر تحميل معرض الصور.",
    1
  );
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "تعذر تحميل معرض الصور.");
  }
  return data;
}

export async function deleteGeminiCanvasHistoryItem(id: string): Promise<void> {
  const { res, data } = await safeFetchJson<{ success?: boolean; error?: string }>(
    `${API_BASE}/history/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    "تعذر حذف الصورة."
  );
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "تعذر حذف الصورة.");
  }
}

export async function clearGeminiCanvasHistory(): Promise<void> {
  const { res, data } = await safeFetchJson<{ success?: boolean; error?: string }>(
    `${API_BASE}/history`,
    { method: "DELETE" },
    "تعذر مسح سجل الصور."
  );
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "تعذر مسح سجل الصور.");
  }
}
