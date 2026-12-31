export interface PublicAspectRatioOption {
  id: string;
  label: string;
  cssRatio: string;
}

export interface OwnerShareLinkInfo {
  hasLink: boolean;
  token: string | null;
  enabled: boolean;
  createdAt: string | null;
  updatedAt: string;
  revokedAt: string | null;
  totalGenerations: number;
  totalImages: number;
  activeVisitorJobs: number;
  cookiesReady?: boolean;
}

export interface OwnerShareLinkResponse {
  success: boolean;
  shareLink: OwnerShareLinkInfo;
  message?: string;
  error?: string;
}

export interface PublicStatusResponse {
  success: boolean;
  active: boolean;
  aspectRatios: PublicAspectRatioOption[];
  error?: string;
}

export interface PublicSessionResponse {
  success: boolean;
  visitorSession: string;
  aspectRatios: PublicAspectRatioOption[];
  error?: string;
}

export interface PublicJobSlot {
  slotIndex: number;
  status: "queued" | "generating" | "completed" | "failed";
  imageUrl?: string;
  historyItemId?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
}

export interface PublicJob {
  id: string;
  status: "starting" | "generating" | "completed" | "partial" | "failed";
  statusMessage: string;
  unavailable?: boolean;
  prompt: string;
  aspectRatio: string;
  referenceCount: number;
  slots: PublicJobSlot[];
  completedCount: number;
  failedCount: number;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface PublicHistoryItem {
  id: string;
  jobId: string;
  slotIndex: number;
  prompt: string;
  aspectRatio: string;
  imageUrl: string;
  width?: number;
  height?: number;
  sizeBytes: number;
  referenceCount: number;
  createdAt: string;
}

export interface PublicReferencePayload {
  name?: string;
  dataUrl?: string;
  imageUrl?: string;
}

export class ShareHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function safeFetchJson<T>(
  url: string,
  init: RequestInit = {},
  fallbackError = "تعذر الاتصال بالخادم حالياً.",
  retries = 0
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    if (retries > 0) {
      await new Promise((r) => setTimeout(r, 1200));
      return safeFetchJson<T>(url, init, fallbackError, retries - 1);
    }
    throw new ShareHttpError("تعذر الاتصال بالخادم. يرجى المحاولة مرة أخرى.", 0);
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
    throw new ShareHttpError("الخدمة غير متاحة مؤقتاً. يرجى المحاولة بعد لحظات.", res.status || 503);
  }

  let data: any = null;
  if (trimmed) {
    try {
      data = JSON.parse(trimmed);
    } catch {
      throw new ShareHttpError(fallbackError, res.status || 500);
    }
  }

  if (!res.ok) {
    const errMsg =
      data && typeof data.error === "string" && data.error.trim()
        ? data.error
        : fallbackError;
    throw new ShareHttpError(errMsg, res.status);
  }

  return data as T;
}

const OWNER_BASE = "/api/gemini-canvas/share-link";

export function fetchShareLinkInfo(): Promise<OwnerShareLinkResponse> {
  return safeFetchJson<OwnerShareLinkResponse>(
    OWNER_BASE,
    { method: "GET", cache: "no-store" },
    "تعذر تحميل بيانات الرابط العام.",
    1
  );
}

export async function syncOwnerCookiesToServer(): Promise<void> {
  let cookies = "";
  try {
    cookies = (window.localStorage.getItem("gemini_cookies") || "").trim();
  } catch {
    return;
  }
  if (!cookies) return;
  try {
    await safeFetchJson(
      `${OWNER_BASE}/sync-cookies`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookies }),
      },
      "تعذر حفظ الكوكيز على الخادم."
    );
  } catch {
    // reported through cookiesReady in the link info
  }
}

export function createShareLink(): Promise<OwnerShareLinkResponse> {
  return safeFetchJson<OwnerShareLinkResponse>(
    `${OWNER_BASE}/create`,
    { method: "POST", headers: { "Content-Type": "application/json" } },
    "تعذر إنشاء الرابط العام."
  );
}

export function regenerateShareLink(): Promise<OwnerShareLinkResponse> {
  return safeFetchJson<OwnerShareLinkResponse>(
    `${OWNER_BASE}/regenerate`,
    { method: "POST", headers: { "Content-Type": "application/json" } },
    "تعذر إنشاء رابط جديد."
  );
}

export function toggleShareLink(enabled: boolean): Promise<OwnerShareLinkResponse> {
  return safeFetchJson<OwnerShareLinkResponse>(
    `${OWNER_BASE}/toggle`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    },
    "تعذر تحديث حالة الرابط العام."
  );
}

export function deleteShareLink(): Promise<OwnerShareLinkResponse> {
  return safeFetchJson<OwnerShareLinkResponse>(
    OWNER_BASE,
    { method: "DELETE" },
    "تعذر حذف الرابط العام."
  );
}

function publicBase(token: string): string {
  return `/api/public-share/${encodeURIComponent(token)}`;
}

export function checkPublicShareStatus(token: string): Promise<PublicStatusResponse> {
  return safeFetchJson<PublicStatusResponse>(
    `${publicBase(token)}/status`,
    { method: "GET", cache: "no-store" },
    "هذا الرابط غير متاح أو تم تعطيله من قِبل المالك.",
    1
  );
}

export function initPublicVisitorSession(
  token: string,
  visitorSession?: string
): Promise<PublicSessionResponse> {
  return safeFetchJson<PublicSessionResponse>(
    `${publicBase(token)}/session`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(visitorSession ? { visitorSession } : {}),
    },
    "تعذر تهيئة جلسة الاستخدام."
  );
}

export function startPublicGenerationApi(
  token: string,
  visitorSession: string,
  payload: {
    prompt: string;
    aspectRatio: string;
    resolution?: string;
    toolModel?: string;
    proactiveness?: string;
    referenceImages: PublicReferencePayload[];
  }
): Promise<{ success: boolean; jobId: string; job: PublicJob }> {
  return safeFetchJson(
    `${publicBase(token)}/generate`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-visitor-session": visitorSession,
      },
      body: JSON.stringify(payload),
    },
    "تعذر بدء إنشاء الصور حالياً."
  );
}

export function fetchPublicJobApi(
  token: string,
  visitorSession: string,
  jobId: string
): Promise<{ success: boolean; job: PublicJob }> {
  return safeFetchJson(
    `${publicBase(token)}/jobs/${encodeURIComponent(jobId)}`,
    {
      method: "GET",
      cache: "no-store",
      headers: { "x-visitor-session": visitorSession },
    },
    "تعذر متابعة حالة الطلب."
  );
}

export function fetchPublicHistoryApi(
  token: string,
  visitorSession: string
): Promise<{ success: boolean; items: PublicHistoryItem[]; totalCount: number }> {
  return safeFetchJson(
    `${publicBase(token)}/history`,
    {
      method: "GET",
      cache: "no-store",
      headers: { "x-visitor-session": visitorSession },
    },
    "تعذر تحميل سجل الصور.",
    1
  );
}

export function deletePublicHistoryItemApi(
  token: string,
  visitorSession: string,
  id: string
): Promise<{ success: boolean; message?: string }> {
  return safeFetchJson(
    `${publicBase(token)}/history/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: { "x-visitor-session": visitorSession },
    },
    "تعذر حذف الصورة."
  );
}

export function clearPublicHistoryApi(
  token: string,
  visitorSession: string
): Promise<{ success: boolean; deletedCount: number; message?: string }> {
  return safeFetchJson(
    `${publicBase(token)}/history`,
    {
      method: "DELETE",
      headers: { "x-visitor-session": visitorSession },
    },
    "تعذر مسح سجل الصور."
  );
}
