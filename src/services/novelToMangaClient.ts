import type {
  FlowAuthStatus,
  FlowConnectionStatus,
  FlowDisplayModelName,
  FlowErrorEntry,
  FlowHistoryEntry,
  FlowSessionStatus,
  FlowTaskModelMap,
  GeminiCookieModelId,
  GeminiNovelTaskType,
  GeminiTaskModelMap,
  GoogleFlowModelDescriptor,
  GoogleFlowProject,
  NovelChapterBlock,
  PageGenerationMode,
  ProductionElementType,
  StudioAspectRatio,
  StudioCheckpointState,
  StudioElementVerificationResult,
  StudioLocationItem,
  StudioLocationType,
  StudioPipelineTelemetry,
  StudioProductionElement,
  StudioSceneItem,
  StudioStylePreset,
  StudioStyleSettings,
  ManhwaPagePlan,
  ManhwaPageLayoutType,
  ChapterManhwaLayoutPlan,
  ChapterScenePerPageLayoutPlan,
  FlowBackgroundTask,
  SceneCandidateImage,
  ReferencePdfPackManifest,
  ReferencePdfPackBuildResult,
  DuckAiTaskExecutionLog,
  GoogleFlowAccountInfo,
  GoogleFlowAccountsSummary,
  ReferenceAtlasManifest,
  SceneAtlasesBundle,
  VpnConnectionStatus,
} from "../types/novelToManga";
import {
  DEFAULT_FLOW_TASK_MODELS,
  DEFAULT_GEMINI_TASK_MODELS,
} from "../types/novelToManga";

export const DEFAULT_USER_FLOW_COOKIES = "";

export async function safeJsonParse<T = any>(
  res: Response | string | null | undefined,
  endpointContext?: string | number
): Promise<T> {
  if (res === null || res === undefined) {
    return {
      success: false,
      status: "EMPTY_RESPONSE",
      errorCode: "NO_RESPONSE",
      error: "لم يتم استلام أي استجابة من الخادم.",
      message: "لم يتم استلام أي استجابة من الخادم.",
    } as unknown as T;
  }

  const isString = typeof res === "string";
  let rawText = "";
  let status = 200;
  let isOk = true;

  if (isString) {
    rawText = res;
    status = typeof endpointContext === "number" ? endpointContext : 200;
    isOk = status >= 200 && status < 300;
  } else {
    try {
      rawText = await res.text();
    } catch (_) {
      rawText = "";
    }
    status = res.status || 200;
    isOk = res.ok;
  }

  const trimmed = (rawText || "").trim();
  const lower = trimmed.toLowerCase();
  const effectiveContext = isString ? String(endpointContext || "") : ((res as Response).url || String(endpointContext || ""));

  // 1. First priority: Check for 503 Service Unavailable (via status code OR body content)
  const is503 = status === 503 || lower.includes("service unavailable") || lower.startsWith("503");
  if (is503) {
    // If it is JSON-formatted 503, try parsing it
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const errorData = JSON.parse(trimmed);
        if (errorData && typeof errorData === "object") {
          return {
            success: false,
            status: "SERVICE_UNAVAILABLE",
            authStatus: "TEMPORARILY_UNAVAILABLE",
            errorCode: "UPSTREAM_UNAVAILABLE",
            connected: false,
            connection_status: "NOT CONNECTED",
            authentication_status: "Service Unavailable",
            ...errorData,
            error: errorData.error || errorData.message || "الخدمة غير متوفرة مؤقتاً في Google Flow (503 Service Unavailable). يرجى إعادة المحاولة بعد قليل دون تعديل الكوكيز.",
            message: errorData.message || errorData.error || "الخدمة غير متوفرة مؤقتاً في Google Flow (503 Service Unavailable). يرجى إعادة المحاولة بعد قليل دون تعديل الكوكيز.",
          } as unknown as T;
        }
      } catch (_) {}
    }

    return {
      success: false,
      status: "SERVICE_UNAVAILABLE",
      authStatus: "TEMPORARILY_UNAVAILABLE",
      errorCode: "UPSTREAM_UNAVAILABLE",
      connected: false,
      connection_status: "NOT CONNECTED",
      authentication_status: "Service Unavailable",
      error: "الخدمة غير متوفرة مؤقتاً في Google Flow (503 Service Unavailable). يرجى إعادة المحاولة بعد قليل دون تعديل الكوكيز.",
      message: "الخدمة غير متوفرة مؤقتاً في Google Flow (503 Service Unavailable). يرجى إعادة المحاولة بعد قليل دون تعديل الكوكيز.",
    } as unknown as T;
  }

  // 2. 504 Gateway Timeout
  const is504 = status === 504 || lower.includes("gateway timeout");
  if (is504) {
    return {
      success: false,
      status: "GATEWAY_TIMEOUT",
      errorCode: "GATEWAY_TIMEOUT",
      connected: false,
      connection_status: "NOT CONNECTED",
      error: "انتهت مهلة استجابة البوابة (504 Gateway Timeout). يرجى إعادة المحاولة.",
      message: "انتهت مهلة استجابة البوابة (504 Gateway Timeout). يرجى إعادة المحاولة.",
    } as unknown as T;
  }

  // 3. HTML responses (e.g. error pages, proxy pages, sign-in redirects)
  if (trimmed.startsWith("<!") || lower.includes("<html") || lower.includes("<!doctype")) {
    return {
      success: false,
      status: `HTTP_${status}`,
      errorCode: "HTML_RESPONSE",
      error: `استجابة غير متوقعة من الخادم (HTTP ${status}): استلم التطبيق صفحة HTML بدلاً من JSON (${effectiveContext}).`,
      message: `استجابة غير متوقعة من الخادم (HTTP ${status}): استلم التطبيق صفحة HTML بدلاً من JSON (${effectiveContext}).`,
    } as unknown as T;
  }

  // 4. Empty responses
  if (!trimmed) {
    return {
      success: isOk,
      status: isOk ? "OK" : `HTTP_${status}`,
    } as unknown as T;
  }

  // 5. Try JSON parsing
  try {
    return JSON.parse(trimmed) as T;
  } catch (parseErr) {
    return {
      success: false,
      status: "INVALID_JSON",
      errorCode: "PARSE_ERROR",
      error: `استجابة نصية غير قابلة للتحويل إلى JSON: ${trimmed.slice(0, 140)}`,
      message: `استجابة نصية غير قابلة للتحويل إلى JSON: ${trimmed.slice(0, 140)}`,
    } as unknown as T;
  }
}

function getStoredGeminiCookies(): string {
  try {
    return localStorage.getItem("gemini_cookies") || "";
  } catch {
    return "";
  }
}

export function loadFlowCookies(accountId?: string): string {
  try {
    if (accountId === "account_2") {
      const acct2 = localStorage.getItem("google_flow_cookies_account_2");
      if (acct2) return acct2;
    } else if (accountId === "account_1") {
      const acct1 = localStorage.getItem("google_flow_cookies_account_1");
      if (acct1) return acct1;
    }
    return (
      localStorage.getItem("google_flow_cookies") ||
      localStorage.getItem("flow_cookies") ||
      ""
    );
  } catch {
    return "";
  }
}

export function saveFlowCookies(cookies: string, accountId?: string): void {
  try {
    if (accountId === "account_2") {
      localStorage.setItem("google_flow_cookies_account_2", cookies);
    } else if (accountId === "account_1") {
      localStorage.setItem("google_flow_cookies_account_1", cookies);
      localStorage.setItem("google_flow_cookies", cookies);
      localStorage.setItem("flow_cookies", cookies);
    } else {
      localStorage.setItem("google_flow_cookies", cookies);
      localStorage.setItem("flow_cookies", cookies);
    }
  } catch {}
}

export function loadFlowProjects(): GoogleFlowProject[] {
  try {
    const raw =
      localStorage.getItem("google_flow_projects") ||
      localStorage.getItem("flow_projects");
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveFlowProjects(projects: GoogleFlowProject[]): void {
  try {
    localStorage.setItem("google_flow_projects", JSON.stringify(projects));
    localStorage.setItem("flow_projects", JSON.stringify(projects));
  } catch {}
}

export function loadFlowTaskModels(): FlowTaskModelMap {
  try {
    const raw = localStorage.getItem("flow_task_models");
    return raw
      ? { ...DEFAULT_FLOW_TASK_MODELS, ...JSON.parse(raw) }
      : { ...DEFAULT_FLOW_TASK_MODELS };
  } catch {
    return { ...DEFAULT_FLOW_TASK_MODELS };
  }
}

export function saveFlowTaskModels(models: FlowTaskModelMap): void {
  try {
    localStorage.setItem("flow_task_models", JSON.stringify(models));
  } catch {}
}

export function loadGeminiTaskModels(): GeminiTaskModelMap {
  try {
    const raw = localStorage.getItem("gemini_task_models");
    return raw
      ? { ...DEFAULT_GEMINI_TASK_MODELS, ...JSON.parse(raw) }
      : { ...DEFAULT_GEMINI_TASK_MODELS };
  } catch {
    return { ...DEFAULT_GEMINI_TASK_MODELS };
  }
}

export function saveGeminiTaskModels(models: GeminiTaskModelMap): void {
  try {
    localStorage.setItem("gemini_task_models", JSON.stringify(models));
  } catch {}
}

export function loadPreferredGeminiModel(): GeminiCookieModelId {
  try {
    return (
      (localStorage.getItem("preferred_gemini_model") as GeminiCookieModelId) ||
      (localStorage.getItem("gemini_cookie_model") as GeminiCookieModelId) ||
      "3.6-flash"
    );
  } catch {
    return "3.6-flash";
  }
}

export function savePreferredGeminiModel(model: GeminiCookieModelId): void {
  try {
    localStorage.setItem("preferred_gemini_model", model);
    localStorage.setItem("gemini_cookie_model", model);
  } catch {}
}

// ============================================================================
// CONCURRENCY QUEUE RUNNER
// ============================================================================

export async function runParallelQueueWithLimit<T, R>(
  items: T[],
  limit: number,
  taskFn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (!items || items.length === 0) return [];
  const results: R[] = new Array(items.length);
  let currentIndex = 0;
  const executing: Promise<void>[] = [];

  const worker = async (): Promise<void> => {
    while (currentIndex < items.length) {
      const idx = currentIndex++;
      results[idx] = await taskFn(items[idx], idx);
    }
  };

  const poolSize = Math.max(1, Math.min(limit || 2, items.length));
  for (let i = 0; i < poolSize; i++) {
    executing.push(worker());
  }

  await Promise.all(executing);
  return results;
}

// ============================================================================
// GOOGLE FLOW SESSION & PROJECT APIS (MULTI-ACCOUNT AWARE)
// ============================================================================

export function loadActiveFlowAccountId(): string {
  try {
    return localStorage.getItem("google_flow_active_account_id") || "account_1";
  } catch {
    return "account_1";
  }
}

export function saveActiveFlowAccountId(id: string): void {
  try {
    localStorage.setItem("google_flow_active_account_id", id);
  } catch {}
}

export async function fetchGoogleFlowAccounts(): Promise<{
  success: boolean;
  activeAccountId: string;
  accounts: GoogleFlowAccountInfo[];
}> {
  const res = await fetch("/api/google-flow/accounts", {
    method: "GET",
    headers: { "Content-Type": "application/json" },
  });
  return await safeJsonParse(res, "/api/google-flow/accounts");
}

export async function switchGoogleFlowAccount(accountId: string): Promise<{
  success: boolean;
  activeAccountId: string;
  message: string;
  accounts: GoogleFlowAccountInfo[];
}> {
  const res = await fetch("/api/google-flow/accounts/switch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accountId }),
  });
  const data = await safeJsonParse(res, "/api/google-flow/accounts/switch");
  if (data?.success && data?.activeAccountId) {
    saveActiveFlowAccountId(data.activeAccountId);
  }
  return data;
}

export async function updateGoogleFlowAccountCookies(payload: {
  accountId: string;
  cookies: string;
}): Promise<{
  success: boolean;
  accountId: string;
  message: string;
  accounts: GoogleFlowAccountInfo[];
  diagnostics?: any;
  error?: string;
}> {
  const res = await fetch("/api/google-flow/accounts/update", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return await safeJsonParse(res, "/api/google-flow/accounts/update");
}

export async function fetchGoogleFlowCookies(accountId?: string): Promise<{
  success: boolean;
  accountId: string;
  cookies: string;
}> {
  const query = accountId ? `?accountId=${encodeURIComponent(accountId)}` : "";
  const res = await fetch(`/api/google-flow/cookies${query}`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
  });
  return await safeJsonParse(res, `/api/google-flow/cookies${query}`);
}

export async function fetchGoogleFlowStatus(rawSession?: string, accountId?: string) {
  const session = rawSession ?? loadFlowCookies();
  const res = await fetch("/api/google-flow/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawSession: session, flowCookies: session, accountId }),
  });
  return await safeJsonParse(res, "/api/google-flow/status");
}

export async function testGoogleFlowConnection(rawSession?: string, projectId?: string, accountId?: string) {
  const session = rawSession ?? loadFlowCookies();
  const res = await fetch("/api/google-flow/test-connection", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawSession: session, flowCookies: session, projectId, accountId }),
  });
  return await safeJsonParse(res, "/api/google-flow/test-connection");
}

export async function checkGoogleFlowSession(rawSession?: string, accountId?: string) {
  const session = rawSession ?? loadFlowCookies();
  const res = await fetch("/api/google-flow/check-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawCookies: session, flowCookies: session, accountId }),
  });
  return await safeJsonParse(res, "/api/google-flow/check-session");
}

export async function refreshGoogleFlowStatus(rawSession?: string, accountId?: string) {
  const session = rawSession ?? loadFlowCookies();
  const res = await fetch("/api/google-flow/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawSession: session, flowCookies: session, accountId }),
  });
  return await safeJsonParse(res, "/api/google-flow/status");
}

export async function selectGoogleFlowProject(projectId: string, accountId?: string) {
  const res = await fetch("/api/google-flow/select-project", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, accountId }),
  });
  const data = await safeJsonParse(res, "/api/google-flow/select-project");
  if (data?.success && data?.activeProjectId) {
    try {
      localStorage.setItem("google_flow_active_project_id", data.activeProjectId);
    } catch (_) {}
  }
  return data;
}

export async function testGoogleFlowUpload(payload: {
  flowCookies?: string;
  rawSession?: string;
  projectId?: string;
  accountId?: string;
}) {
  const session = payload.flowCookies || payload.rawSession || loadFlowCookies();
  const res = await fetch("/api/google-flow/test-upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawSession: session, flowCookies: session, projectId: payload.projectId, accountId: payload.accountId }),
  });
  return await safeJsonParse(res, "/api/google-flow/test-upload");
}

export async function testGoogleFlowGeneration(payload: {
  flowCookies?: string;
  rawSession?: string;
  projectId?: string;
  modelDisplayName?: string;
  aspectRatio?: string;
  prompt?: string;
  accountId?: string;
}) {
  const session = payload.flowCookies || payload.rawSession || loadFlowCookies();
  const res = await fetch("/api/google-flow/test-generation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      rawSession: session,
      flowCookies: session,
      projectId: payload.projectId,
      modelDisplayName: payload.modelDisplayName,
      aspectRatio: payload.aspectRatio,
      prompt: payload.prompt,
      accountId: payload.accountId,
    }),
  });
  return await safeJsonParse(res, "/api/google-flow/test-generation");
}

export async function discoverGoogleFlowModels(rawSession?: string) {
  const session = rawSession ?? loadFlowCookies();
  const res = await fetch("/api/google-flow/discover-models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawSession: session, flowCookies: session }),
  });
  return await safeJsonParse(res, "/api/google-flow/discover-models");
}

export async function addGoogleFlowProject(payload: {
  name?: string;
  rawSession?: string;
  enabled?: boolean;
}) {
  const session = payload.rawSession ?? loadFlowCookies();
  const res = await fetch("/api/google-flow/projects/add", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: payload.name,
      rawSession: session,
      enabled: payload.enabled,
    }),
  });
  return await safeJsonParse(res, "/api/google-flow/projects/add");
}

export async function verifyAssetInGoogleFlowApi(payload: any) {
  const session = payload.rawSession || payload.flowCookies || loadFlowCookies();
  const res = await fetch("/api/google-flow/verify-asset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      rawSession: session,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/google-flow/verify-asset");
}

// ============================================================================
// NOVEL TO MANGA STUDIO APIS
// ============================================================================

export async function generateStudioScriptApi(payload: {
  projectTitle: string;
  novelText: string;
  targetSceneCount?: number;
  modelId?: string;
  geminiCookies?: string;
  [key: string]: any;
}) {
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/script", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/script");
}

export async function extractLocationsAndElementsFromScriptApi(payload: {
  scriptText: string;
  existingScenes?: StudioSceneItem[];
  existingLocations?: StudioLocationItem[];
  existingElements?: StudioProductionElement[];
  modelId?: string;
  geminiCookies?: string;
  [key: string]: any;
}) {
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/extract-from-script", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/extract-from-script");
}

// Production Elements
export async function generateStudioElementPromptApi(payload: any) {
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/element/generate-prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/element/generate-prompt");
}

export async function generateStudioElementsPromptsBatchApi(payload: any) {
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/elements/generate-prompts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/elements/generate-prompts");
}

export async function generateStudioElementImageApi(payload: any) {
  const flowCookies = payload.flowCookies || payload.rawSession || loadFlowCookies();
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/element/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      flowCookies,
      rawSession: flowCookies,
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/element/generate");
}

export async function verifyStudioElementImageApi(payload: any) {
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/element/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/element/verify");
}

export async function lockStudioElementApi(payload: any) {
  const res = await fetch("/api/novel-to-manga/studio/element/lock", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/element/lock");
}

// Locations
export async function generateStudioLocationPromptApi(payload: any) {
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/location/generate-prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/location/generate-prompt");
}

export async function generateStudioLocationsPromptsBatchApi(payload: any) {
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/locations/generate-prompts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/locations/generate-prompts");
}

export async function generateStudioLocationImageApi(payload: any) {
  const flowCookies = payload.flowCookies || payload.rawSession || loadFlowCookies();
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/location/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      flowCookies,
      rawSession: flowCookies,
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/location/generate");
}

export async function verifyStudioLocationImageApi(payload: any) {
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/location/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/location/verify");
}

export async function lockStudioLocationApi(payload: any) {
  const res = await fetch("/api/novel-to-manga/studio/location/lock", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/location/lock");
}

export async function lockAllStudioReferencesApi(payload?: any) {
  const res = await fetch("/api/novel-to-manga/studio/references/lock-all", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/references/lock-all");
}

// Scenes
export async function generateAndVerifyStudioSceneApi(payload: any) {
  const flowCookies = payload.flowCookies || payload.rawSession || loadFlowCookies();
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/generate-scene", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      flowCookies,
      rawSession: flowCookies,
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/generate-scene");
}

export async function verifyStudioSceneImageApi(payload: any) {
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/scene/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/scene/verify");
}

// Studio Checkpoints & Telemetry
export async function loadStudioCheckpointApi() {
  const res = await fetch("/api/novel-to-manga/studio/checkpoint", {
    headers: { Accept: "application/json" },
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/checkpoint");
}

export async function saveStudioCheckpointApi(state: any) {
  const res = await fetch("/api/novel-to-manga/studio/checkpoint", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(state || {}),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/checkpoint");
}

export async function getStudioTelemetryApi(): Promise<StudioPipelineTelemetry> {
  const res = await fetch("/api/novel-to-manga/studio/telemetry", {
    headers: { Accept: "application/json" },
  });
  const data = await safeJsonParse(res, "/api/novel-to-manga/studio/telemetry");
  return data?.telemetry || data;
}

export async function getStudioPerformanceReportApi() {
  const res = await fetch("/api/novel-to-manga/studio/performance-report", {
    headers: { Accept: "application/json" },
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/performance-report");
}

export async function runStudioPerformanceBenchmarkApi(payload?: any) {
  const rawSession = payload?.rawSession || loadFlowCookies();
  const res = await fetch("/api/novel-to-manga/studio/performance-benchmark", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      rawSession,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/performance-benchmark");
}

export async function getBackgroundVerificationStatusApi(targetId: string) {
  const res = await fetch(
    `/api/novel-to-manga/studio/background-verification/${encodeURIComponent(targetId)}`,
    {
      headers: { Accept: "application/json" },
    }
  );
  return await safeJsonParse(res, `/api/novel-to-manga/studio/background-verification/${targetId}`);
}

export async function runStudioFullPipelineApi(payload: any) {
  const rawSession = payload.rawSession || payload.flowCookies || loadFlowCookies();
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/novel-to-manga/studio/run-full-pipeline", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      rawSession,
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/novel-to-manga/studio/run-full-pipeline");
}

// Manhwa Pages Layout Engine APIs
export async function planChapterManhwaPagesApi(payload: {
  chapter_id?: string;
  chapter_title?: string;
  scenes?: StudioSceneItem[];
  blocks?: NovelChapterBlock[];
  elements?: StudioProductionElement[];
  locations?: StudioLocationItem[];
  preferred_style?: string;
  page_mode?: PageGenerationMode;
  aspect_ratio?: string;
  [key: string]: any;
}) {
  const res = await fetch("/api/manhwa-pages/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return await safeJsonParse(res, "/api/manhwa-pages/plan");
}

export async function verifyManhwaPageApi(payload: any) {
  const geminiCookies = payload.geminiCookies || getStoredGeminiCookies();
  const res = await fetch("/api/manhwa-pages/verify-page", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      geminiCookies,
      ...payload,
    }),
  });
  return await safeJsonParse(res, "/api/manhwa-pages/verify-page");
}

export async function replanManhwaPageLayoutApi(payload: {
  page: ManhwaPagePlan;
  new_layout_type: ManhwaPageLayoutType;
  [key: string]: any;
}) {
  const res = await fetch("/api/manhwa-pages/replan-layout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return await safeJsonParse(res, "/api/manhwa-pages/replan-layout");
}

// ============================================================================
// REAL CHROMIUM GOOGLE FLOW BROWSER CLIENT APIS
// ============================================================================

export interface FlowBrowserStatusData {
  isRunning: boolean;
  currentUrl: string;
  pageTitle: string;
  viewport: { width: number; height: number };
  activeClientsCount: number;
  hasPersistentProfile: boolean;
  userDataDir: string;
  isAutomated: boolean;
  lastError: string | null;
  hasSavedSession?: boolean;
  hasGoogleAuth?: boolean;
  savedCookiesCount?: number;
  lastSessionSavedAt?: string | null;
}

async function safeFetchJson<T = any>(
  input: RequestInfo | URL,
  init?: RequestInit,
  retries: number = 2,
  backoffMs: number = 1500
): Promise<T> {
  let lastError: any = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(input, init);
      const text = await res.text();

      const isRateLimited =
        res.status === 429 ||
        text.includes("Rate exceeded") ||
        text.includes("Too Many Requests");

      if (isRateLimited) {
        if (attempt < retries) {
          console.warn(`[safeFetchJson] Rate limit detected (attempt ${attempt + 1}/${retries + 1}), retrying in ${backoffMs}ms...`);
          await new Promise((r) => setTimeout(r, backoffMs));
          backoffMs *= 1.5;
          continue;
        }
        throw new Error("تم تجاوز معدل الطلبات مؤقتًا (Rate exceeded). يرجى الانتظار 3 ثوانٍ قبل المحاولة مجددًا.");
      }

      if (!text || text.trim() === "") {
        return {} as T;
      }

      try {
        return JSON.parse(text) as T;
      } catch (_jsonErr) {
        if (res.status === 503 || text.toLowerCase().includes("service unavailable")) {
          return {
            success: false,
            status: "SERVICE_UNAVAILABLE",
            errorCode: "UPSTREAM_UNAVAILABLE",
            message: "الخدمة غير متوفرة مؤقتاً (503 Service Unavailable). يرجى إعادة المحاولة بعد لحظات.",
            error: "الخدمة غير متوفرة مؤقتاً (503 Service Unavailable). يرجى إعادة المحاولة بعد لحظات.",
          } as unknown as T;
        }
        if (text.includes("Rate exceeded")) {
          throw new Error("تم تجاوز معدل الطلبات مؤقتًا (Rate exceeded). يرجى الانتظار 3 ثوانٍ قبل المحاولة مجددًا.");
        }
        if (!res.ok) {
          throw new Error(`خطأ استجابة (${res.status}): ${text.slice(0, 120)}`);
        }
        throw new Error(`استجابة غير صالحة من الخادم: ${text.slice(0, 80)}`);
      }
    } catch (err: any) {
      lastError = err;
      const isRetryable =
        err?.message?.includes("Rate exceeded") ||
        err?.message?.includes("Failed to fetch") ||
        err?.name === "TimeoutError";

      if (attempt < retries && isRetryable) {
        await new Promise((r) => setTimeout(r, backoffMs));
        backoffMs *= 1.5;
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error("فشل الاتصال بالخادم.");
}

export const DUCK_AI_URL = "https://duck.ai/chat";

export async function fetchFlowBrowserStatusApi(): Promise<{
  success: boolean;
  status: FlowBrowserStatusData;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/status", { signal: AbortSignal.timeout(8000) });
  } catch (err: any) {
    return { success: false, status: {} as any, error: err?.message || String(err) };
  }
}

export async function launchFlowBrowserApi(url: string = DUCK_AI_URL): Promise<{
  success: boolean;
  url: string;
  status: FlowBrowserStatusData;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/launch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url || DUCK_AI_URL }),
      signal: AbortSignal.timeout(28000),
    });
  } catch (err: any) {
    return { success: false, url, status: {} as any, error: err?.message || String(err) };
  }
}

export async function navigateFlowBrowserApi(url: string, signal?: AbortSignal): Promise<{
  success: boolean;
  status: FlowBrowserStatusData;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/navigate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
      signal: signal || AbortSignal.timeout(15000),
    });
  } catch (err: any) {
    return { success: false, status: {} as any, error: err?.message || String(err) };
  }
}

export async function sendFlowBrowserActionApi(action: any): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action),
      signal: AbortSignal.timeout(10000),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function injectFlowBrowserPromptApi(prompt: string): Promise<{
  success: boolean;
  message: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/type-prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err: any) {
    return { success: false, message: "", error: err?.message || String(err) };
  }
}

export async function extractFlowBrowserImagesApi(): Promise<{
  success: boolean;
  images: Array<{ url: string; alt?: string; width?: number; height?: number }>;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/extract-images", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
    });
  } catch (err: any) {
    return { success: false, images: [], error: err?.message || String(err) };
  }
}

export async function bindFlowBrowserImageToSceneApi(payload: {
  imageUrl: string;
  sceneId?: string;
  elementId?: string;
  locationId?: string;
}): Promise<{
  success: boolean;
  localUrl: string;
  sceneId?: string;
  elementId?: string;
  locationId?: string;
  message: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/bind-image-to-scene", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
  } catch (err: any) {
    return { success: false, localUrl: "", message: "", error: err?.message || String(err) };
  }
}

export async function generateInteractiveImageApi(payload: {
  pageId: string;
  prompt: string;
  taskId?: string;
  sceneId?: string;
  timeoutMs?: number;
}): Promise<{
  success: boolean;
  status: "READY" | "GENERATING" | "SUCCEEDED" | "FAILED" | "RECOVERING" | "BLOCKED";
  pageId: string;
  taskId: string;
  localUrl?: string;
  filename?: string;
  dimensions?: { width: number; height: number };
  fileSizeKb?: number;
  sha256?: string;
  durationMs: number;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/generate-interactive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(120000),
    });
  } catch (err: any) {
    return {
      success: false,
      status: "FAILED",
      pageId: payload.pageId,
      taskId: payload.taskId || "",
      durationMs: 0,
      error: err?.message || String(err),
    };
  }
}

export async function runInteractive20ImagesTestApi(options?: {
  resume?: boolean;
  forceFresh?: boolean;
}): Promise<{
  success: boolean;
  message: string;
  status?: any;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/run-20-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(options || {}),
      signal: AbortSignal.timeout(20000),
    });
  } catch (err: any) {
    return { success: false, message: "", error: err?.message || String(err) };
  }
}

export async function resumeInteractive20ImagesTestApi(): Promise<{
  success: boolean;
  message: string;
  status?: any;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/resume-20-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(20000),
    });
  } catch (err: any) {
    return { success: false, message: "", error: err?.message || String(err) };
  }
}

export async function resetInteractive20ImagesTestApi(): Promise<{
  success: boolean;
  message: string;
  status?: any;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/reset-20-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(20000),
    });
  } catch (err: any) {
    return { success: false, message: "", error: err?.message || String(err) };
  }
}

export async function getInteractiveTestStatusApi(): Promise<{
  success: boolean;
  status: any;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/interactive-test-status", {
      method: "GET",
      signal: AbortSignal.timeout(10000),
    });
  } catch (err: any) {
    return { success: false, status: null, error: err?.message || String(err) };
  }
}

export async function restartFlowBrowserApi(): Promise<{
  success: boolean;
  status: FlowBrowserStatusData;
  message: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/restart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(28000),
    });
  } catch (err: any) {
    return { success: false, status: {} as any, message: "", error: err?.message || String(err) };
  }
}

export async function stopFlowBrowserApi(): Promise<{
  success: boolean;
  status: FlowBrowserStatusData;
  message: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
    });
  } catch (err: any) {
    return { success: false, status: {} as any, message: "", error: err?.message || String(err) };
  }
}

export async function toggleFlowBrowserAutomationApi(enabled: boolean): Promise<{
  success: boolean;
  isAutomated: boolean;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/automation-toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (err: any) {
    return { success: false, isAutomated: enabled, error: err?.message || String(err) };
  }
}

export async function saveFlowBrowserSessionApi(): Promise<{
  success: boolean;
  count: number;
  hasGoogleAuth: boolean;
  timestamp: number;
  status: FlowBrowserStatusData;
  message: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/save-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
    });
  } catch (err: any) {
    return {
      success: false,
      count: 0,
      hasGoogleAuth: false,
      timestamp: Date.now(),
      status: {} as any,
      message: "",
      error: err?.message || String(err),
    };
  }
}

export async function importFlowBrowserSessionApi(rawCookies: string): Promise<{
  success: boolean;
  count: number;
  hasGoogleAuth: boolean;
  status: FlowBrowserStatusData;
  message: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/import-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rawCookies }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err: any) {
    return {
      success: false,
      count: 0,
      hasGoogleAuth: false,
      status: {} as any,
      message: "",
      error: err?.message || String(err),
    };
  }
}

export async function fetchFlowBrowserSessionInfoApi(): Promise<{
  success: boolean;
  sessionInfo: {
    hasSavedSession: boolean;
    hasGoogleAuth: boolean;
    cookieCount: number;
    savedAt: string | null;
  };
  status: FlowBrowserStatusData;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/session-info", { signal: AbortSignal.timeout(8000) });
  } catch (err: any) {
    return {
      success: false,
      sessionInfo: { hasSavedSession: false, hasGoogleAuth: false, cookieCount: 0, savedAt: null },
      status: {} as any,
      error: err?.message || String(err),
    };
  }
}

export async function restoreFlowBrowserSessionApi(): Promise<{
  success: boolean;
  count: number;
  hasGoogleAuth: boolean;
  status: FlowBrowserStatusData;
  message: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/flow-browser/restore-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(12000),
    });
  } catch (err: any) {
    return {
      success: false,
      count: 0,
      hasGoogleAuth: false,
      status: {} as any,
      message: "",
      error: err?.message || String(err),
    };
  }
}

// ============================================================================
// AUTO MANGA GENERATOR & 4-CANDIDATES BACKGROUND TASK CLIENT APIS
// ============================================================================

export async function createAutoGeneratorTaskApi(payload: {
  sceneId: string;
  pageId?: string;
  sceneTitle?: string;
  prompt: string;
  stylePreset?: string;
  aspectRatio?: string;
  modelDisplayName?: string;
  referenceFilePaths?: string[];
  projectId?: string;
  maxAttempts?: number;
}): Promise<{
  success: boolean;
  task?: FlowBackgroundTask;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/auto-generator/create-task", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function createAutoGeneratorTasksBatchApi(tasks: Array<{
  sceneId: string;
  pageId?: string;
  sceneTitle?: string;
  prompt: string;
  stylePreset?: string;
  aspectRatio?: string;
  modelDisplayName?: string;
  referenceFilePaths?: string[];
  projectId?: string;
  maxAttempts?: number;
}>): Promise<{
  success: boolean;
  tasks?: FlowBackgroundTask[];
  count?: number;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/auto-generator/create-tasks-batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tasks }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function fetchAutoGeneratorTasksApi(): Promise<{
  success: boolean;
  tasks: FlowBackgroundTask[];
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/auto-generator/tasks");
  } catch (err: any) {
    return { success: false, tasks: [], error: err?.message || String(err) };
  }
}

export async function fetchAutoGeneratorTaskApi(taskId: string): Promise<{
  success: boolean;
  task?: FlowBackgroundTask;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/auto-generator/task/${encodeURIComponent(taskId)}`);
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function fetchAutoGeneratorTaskBySceneApi(sceneId: string): Promise<{
  success: boolean;
  task?: FlowBackgroundTask | null;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/auto-generator/task-by-scene/${encodeURIComponent(sceneId)}`);
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function inspectAutoGeneratorCandidatesApi(
  taskId: string,
  payload?: {
    geminiCookies?: string;
    maxHealAttempts?: number;
    sceneOverride?: any;
    locationOverride?: any;
    productionElements?: any[];
  }
): Promise<{
  success: boolean;
  task?: FlowBackgroundTask;
  summary?: {
    total: number;
    approvedCount: number;
    rejectedCount: number;
    healedCount: number;
  };
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(
      `/api/novel-to-manga/auto-generator/task/${encodeURIComponent(taskId)}/inspect-candidates`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload || {}),
      }
    );
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function bindAutoGeneratorCandidateApi(
  taskId: string,
  candidateId: string
): Promise<{
  success: boolean;
  task?: FlowBackgroundTask;
  selectedCandidate?: SceneCandidateImage;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(
      `/api/novel-to-manga/auto-generator/task/${encodeURIComponent(taskId)}/bind-candidate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateId }),
      }
    );
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function retryAutoGeneratorTaskApi(taskId: string): Promise<{
  success: boolean;
  task?: FlowBackgroundTask;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(
      `/api/novel-to-manga/auto-generator/task/${encodeURIComponent(taskId)}/retry`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }
    );
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function cancelAutoGeneratorTaskApi(taskId: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    return await safeFetchJson(
      `/api/novel-to-manga/auto-generator/task/${encodeURIComponent(taskId)}/cancel`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }
    );
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

// ============================================================================
// DUCK.AI CLIENT APIS (Phase 2 - 5 Real Browser Pages & Performance)
// ============================================================================

export interface DuckPageSlotDto {
  id: "duck_page_1" | "duck_page_2" | "duck_page_3" | "duck_page_4" | "duck_page_5";
  name: string;
  workerTitle?: string;
  index: number;
  isInitialized: boolean;
  isBusy?: boolean;
  status:
    | "IDLE"
    | "INITIALIZING"
    | "READY"
    | "RUNNING"
    | "WAITING"
    | "CAPTCHA_REQUIRED"
    | "ERROR"
    | "CLOSED"
    | "GENERATING"
    | "SAVING"
    | "LOADING"
    | "CAPTCHA"
    | "RATE_LIMITED"
    | "BLOCKED"
    | "FAILED"
    | "RECOVERING";
  currentUrl: string;
  pageTitle: string;
  activeTaskId: string | null;
  assignedSceneId: string | null;
  sceneTitle?: string | null;
  currentPrompt?: string | null;
  lastImageUrl?: string | null;
  lastCandidateUrl?: string | null;
  lastError: string | null;
  taskStartedAt?: number | null;
  taskDurationMs?: number | null;
  loadDurationMs: number | null;
  readinessDurationMs: number | null;
  lastUsedAt: string | null;
  completedTasksCount?: number;
  failedTasksCount?: number;
  progressPercent?: number;
  executionStage?: string;
  country?: string;
  ip?: string | null;
  serverHost?: string;
  proxyUrl?: string;
  completedTasks?: number;
  failedTasks?: number;
  captchaWatcherActive?: boolean;
  instantImageActive?: boolean;
}

export interface DuckAiTaskDto {
  taskId: string;
  sceneId: string;
  sceneTitle?: string;
  elementId?: string;
  sessionSlotId?: string;
  batchNumber?: number;
  batchTotal?: number;
  batchSize?: number;
  prompt: string;
  referenceImages?: string[];
  referencePdfs?: string[];
  status: "WAITING" | "ASSIGNED" | "GENERATING" | "SAVING" | "COMPLETED" | "FAILED" | "CANCELLED";
  assignedSessionId?: string;
  imageUrl?: string;
  candidateUrl?: string;
  width?: number;
  height?: number;
  format?: string;
  error?: string;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  retryCount?: number;
  currentUrl?: string;
  pageTitle?: string;
}

export type CaptchaIncidentStatus =
  | "CAPTCHA_DETECTED"
  | "SCREENSHOT_CAPTURED"
  | "GEMINI_ANALYZING"
  | "USER_ACTION_REQUIRED"
  | "VERIFICATION_PENDING"
  | "READY_TO_RESUME"
  | "RESOLVED"
  | "FAILED";

export interface CaptchaIncidentRecord {
  incidentId: string;
  slotId: string;
  taskId: string | null;
  status: CaptchaIncidentStatus;
  detectedAt: string;
  screenshotUrl: string | null;
  screenshotDiskPath: string | null;
  challengeType: string;
  instructionsAr: string | null;
  geminiModelUsed: string | null;
  userPromptToResume: string | null;
  lastCheckedAt: string | null;
  resolvedAt: string | null;
  error: string | null;
}

export interface DuckAiDashboardData {
  success: boolean;
  browserConnected: boolean;
  duckAi2ApiReady?: boolean;
  activeExecutionChannels?: number;
  relayService?: string;
  isDispatcherPaused: boolean;
  subsystemStatus?: "RUNNING" | "STOPPING" | "STOPPED" | "PARTIALLY_STOPPED" | "FAILED";
  isSubsystemStopped?: boolean;
  sessions: DuckPageSlotDto[];
  slots?: DuckPageSlotDto[];
  captchaIncidents?: CaptchaIncidentRecord[];
  stats: {
    totalSessions: number;
    readyCount: number;
    generatingCount: number;
    savingCount: number;
    waitingCount: number;
    idleCount?: number;
    errorCount: number;
    captchaCount: number;
    completedCount: number;
    failedCount: number;
  };
  pendingQueue: DuckAiTaskDto[];
  activeTasks: DuckAiTaskDto[];
  recentCompleted: DuckAiTaskDto[];
  recentFailed: DuckAiTaskDto[];
  tasks?: DuckAiTaskDto[];
  checkedAt: string;
}

export interface DuckAiStatusData {
  isReady: boolean;
  currentUrl: string;
  pageTitle: string;
  hasCaptchaChallenge: boolean;
  challengeDetails: string | null;
  isRateLimited: boolean;
  rateLimitMessage: string | null;
  isGenerating: boolean;
  lastError: string | null;
  activePageId?: string;
  loadDurationMs?: number | null;
  readinessDurationMs?: number | null;
  checkedAt: string;
  pages?: DuckPageSlotDto[];
}

export async function fetchDuckAiStatusApi(): Promise<{
  success: boolean;
  status?: DuckAiStatusData;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/status");
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function fetchDuckAiPagesApi(): Promise<{
  success: boolean;
  activePageId?: string;
  pages?: DuckPageSlotDto[];
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/pages");
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function selectDuckAiPageApi(pageId: string): Promise<{
  success: boolean;
  message?: string;
  status?: DuckAiStatusData;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/select`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function resetDuckAiPageApi(pageId: string): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function probeDuckAiPageApi(pageId: string): Promise<{
  success: boolean;
  message?: string;
  status?: DuckAiStatusData;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/probe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function refreshDuckAiWorkerStatusApi(pageId: string): Promise<{
  success: boolean;
  slot?: DuckPageSlotDto;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/status`);
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function navigateDuckAiWorkerPageApi(pageId: string, url?: string): Promise<{
  success: boolean;
  status?: DuckPageSlotDto;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/navigate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function dismissDuckAiConsentApi(pageId: string): Promise<{
  success: boolean;
  dismissed?: boolean;
  slot?: DuckPageSlotDto;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/dismiss-consent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function closeDuckAiWorkerPageApi(pageId: string): Promise<{
  success: boolean;
  status?: DuckPageSlotDto;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/close`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function reinitializeDuckAiWorkerPageApi(pageId: string): Promise<{
  success: boolean;
  status?: DuckPageSlotDto;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/reinitialize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function triggerDuckAiKeepAliveApi(): Promise<{
  success: boolean;
  message?: string;
  pages?: DuckPageSlotDto[];
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/pages/keep-alive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function startDuckAiWorkerTaskApi(
  pageId: string,
  prompt: string,
  options?: any
): Promise<{
  success: boolean;
  status: string;
  localUrl?: string;
  candidateUrl?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/start-task`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, options }),
    });
  } catch (err: any) {
    return { success: false, status: "ERROR", error: err?.message || String(err) };
  }
}

export async function stopDuckAiWorkerTaskApi(pageId: string): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/stop-task`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function retryDuckAiWorkerTaskApi(pageId: string): Promise<{
  success: boolean;
  message?: string;
  task?: DuckAiTaskDto;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/retry-task`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function run5ParallelWorkersSelfTestApi(): Promise<{
  success: boolean;
  durationMs: number;
  summary: string;
  results: Array<{
    pageId: string;
    workerTitle: string;
    tabUrl: string;
    domReady: boolean;
    status: string;
    latencyMs: number;
    passed: boolean;
  }>;
  chromiumProcessId: number | null;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/test-5-parallel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return {
      success: false,
      durationMs: 0,
      summary: "فشل استدعاء فحص التوازي: " + (err?.message || String(err)),
      results: [],
      chromiumProcessId: null,
      error: err?.message || String(err),
    };
  }
}

export async function navigateDuckAiApi(force: boolean = false): Promise<{
  success: boolean;
  status?: DuckAiStatusData;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/navigate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

// In-flight deduplication cache to eliminate duplicate network requests
const inFlightDuckAiImageGenerations = new Map<string, Promise<any>>();

export async function generateDuckAiImageApi(params: {
  prompt: string;
  sceneId?: string;
  sceneTitle?: string;
  elementId?: string;
  locationId?: string;
  batchNumber?: number;
  taskId?: string;
  count?: number;
  n?: number;
  referenceImages?: string[];
  referencePdfs?: string[];
  pdfPackManifest?: ReferencePdfPackManifest | null;
  elements?: any[];
  locations?: any[];
  scene?: any;
  element?: any;
  location?: any;
  timeoutMs?: number;
  preferredPageId?: string;
}): Promise<{
  success: boolean;
  localUrl?: string;
  localUrls?: string[];
  originalUrl?: string;
  width?: number;
  height?: number;
  format?: string;
  sceneId?: string;
  sceneTitle?: string;
  elementId?: string;
  locationId?: string;
  sessionSlotId?: string;
  batchNumber?: number;
  currentUrl?: string;
  pageTitle?: string;
  prompt?: string;
  sceneCandidateUrl?: string;
  locationCandidateUrl?: string;
  candidateUrl?: string;
  candidateUrls?: string[];
  candidateImages?: string[];
  candidateDetails?: Array<{
    slotId?: string;
    slotNumber?: number;
    url: string;
    index?: number;
    status?: string;
  }>;
  pageId?: string;
  durationMs?: number;
  provider?: string;
  status: string;
  count?: number;
  requestedCount?: number;
  succeededCount?: number;
  challengeDetails?: string;
  pdfPackManifest?: ReferencePdfPackManifest | null;
  taskLog?: DuckAiTaskExecutionLog;
  error?: string;
}> {
  const trimmed = (params.prompt || "").trim();
  const effectiveSlot = (params as any).preferredPageId || (params as any).pageId || (params as any).slotId || "auto";
  const dedupKey = (params as any).taskId
    ? `task_${(params as any).taskId}`
    : `slot_${effectiveSlot}_prompt_${trimmed.slice(0, 60)}_scene_${params.sceneId || params.locationId || params.elementId || "none"}`;

  if (inFlightDuckAiImageGenerations.has(dedupKey)) {
    console.log(`[novelToMangaClient] Reusing active in-flight request for key: "${dedupKey}"`);
    return await inFlightDuckAiImageGenerations.get(dedupKey)!;
  }

  const reqPromise = (async () => {
    try {
      return await safeFetchJson("/api/novel-to-manga/duck-ai/generate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      }, 0); // 0 retries to prevent artificial delay
    } catch (err: any) {
      return {
        success: false,
        status: "ERROR",
        error: err?.message || String(err),
      };
    }
  })();

  inFlightDuckAiImageGenerations.set(dedupKey, reqPromise);
  try {
    return await reqPromise;
  } finally {
    inFlightDuckAiImageGenerations.delete(dedupKey);
  }
}

/**
 * Builds and validates a Reference PDF Pack for Duck.ai visual generation
 */
export async function buildReferencePdfPackApi(params: {
  targetType: "SCENE" | "ELEMENT" | "LOCATION";
  targetId: string;
  targetTitle?: string;
  elements?: any[];
  locations?: any[];
  scene?: any;
  element?: any;
  location?: any;
  globalStyle?: string;
}): Promise<{
  success: boolean;
  manifest?: ReferencePdfPackManifest;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/build-reference-pdf-pack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || String(err),
    };
  }
}

/**
 * Fetches all candidate images for a given scene directly from disk storage
 */
export async function fetchSceneCandidatesApi(sceneId: string): Promise<{
  success: boolean;
  sceneId?: string;
  candidates?: Array<{ id: string; fileName: string; url: string; sizeBytes: number; createdAt: number }>;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/scenes/${encodeURIComponent(sceneId)}/candidates`);
  } catch (err: any) {
    return { success: false, candidates: [], error: err?.message || String(err) };
  }
}

// 🦆 5-SESSION DASHBOARD CLIENT APIS
export async function fetchDuckAiDashboardStatusApi(): Promise<DuckAiDashboardData> {
  try {
    const res = await safeFetchJson("/api/novel-to-manga/duck-ai/dashboard-status");
    return res as DuckAiDashboardData;
  } catch (err: any) {
    return {
      success: false,
      browserConnected: false,
      isDispatcherPaused: false,
      sessions: [],
      stats: {
        totalSessions: 5,
        readyCount: 0,
        generatingCount: 0,
        savingCount: 0,
        waitingCount: 0,
        errorCount: 0,
        captchaCount: 0,
        completedCount: 0,
        failedCount: 0,
      },
      pendingQueue: [],
      activeTasks: [],
      recentCompleted: [],
      recentFailed: [],
      checkedAt: new Date().toISOString(),
    };
  }
}

export async function startAllDuckAiSessionsApi(): Promise<{
  success: boolean;
  message?: string;
  sessions?: DuckPageSlotDto[];
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/sessions/start-all", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function restartDuckAiBrowserApi(): Promise<{
  success: boolean;
  message?: string;
  sessions?: DuckPageSlotDto[];
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/sessions/restart-all", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function pauseDuckAiDispatcherApi(): Promise<{
  success: boolean;
  isDispatcherPaused?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/dispatcher/pause", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function resumeDuckAiDispatcherApi(): Promise<{
  success: boolean;
  isDispatcherPaused?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/dispatcher/resume", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

/**
 * Real Stop Control: Stops all five interactive Duck.ai Chromium pages
 */
export async function stopAllDuckAiPagesApi(): Promise<{
  success: boolean;
  status?: string;
  stoppedCount?: number;
  failedCount?: number;
  perPageStatus?: Record<string, string>;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/pages/stop-all", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

/**
 * Real Stop Control: Resumes all five interactive Duck.ai Chromium pages
 */
export async function resumeAllDuckAiPagesApi(): Promise<{
  success: boolean;
  status?: string;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/pages/resume-all", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function batchQueueDuckAiScenesApi(
  scenes: Array<{ sceneId: string; title?: string; prompt: string; referenceImages?: string[]; elementId?: string }>,
  options?: { batchSize?: number; totalLimit?: number }
): Promise<{
  success: boolean;
  count?: number;
  batchCount?: number;
  tasks?: DuckAiTaskDto[];
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/tasks/batch-scenes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenes,
        batchSize: options?.batchSize,
        totalLimit: options?.totalLimit,
      }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function retryFailedDuckAiTasksApi(): Promise<{
  success: boolean;
  count?: number;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/tasks/retry-failed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function cancelAllDuckAiTasksApi(): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/tasks/cancel-all", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function cancelDuckAiTaskApi(taskId: string): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/tasks/${taskId}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function flagCheckpointApi(name: string, metadata?: Record<string, any>): Promise<{
  success: boolean;
  checkpoint?: any;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/checkpoint/flag", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, metadata }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function fetchCheckpointsApi(): Promise<{
  success: boolean;
  checkpoints?: Array<{
    name: string;
    createdAt: string;
    phase: string;
    buildStatus: string;
    filePath: string;
  }>;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/checkpoint/flags");
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function getCheckpointApi(name: string): Promise<{
  success: boolean;
  checkpoint?: any;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/checkpoint/flag/${encodeURIComponent(name)}`);
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function startAutonomousBatchApi(payload: any): Promise<{
  success: boolean;
  batchId?: string;
  message?: string;
  batch?: any;
  error?: string;
}> {
  const res = await fetch("/api/novel-to-manga/studio/autonomous-batch/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return await safeJsonParse(res, "startAutonomousBatchApi");
}

export async function fetchAutonomousBatchStatusApi(batchId: string): Promise<{
  success: boolean;
  batch?: any;
  error?: string;
}> {
  return await safeFetchJson(`/api/novel-to-manga/studio/autonomous-batch/status/${encodeURIComponent(batchId)}`);
}

export async function fetchActiveAutonomousBatchApi(): Promise<{
  success: boolean;
  activeBatch?: any;
  workers?: any[];
  error?: string;
}> {
  return await safeFetchJson("/api/novel-to-manga/studio/autonomous-batch/active");
}

export async function cancelAutonomousBatchApi(batchId: string): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  const res = await fetch(`/api/novel-to-manga/studio/autonomous-batch/${encodeURIComponent(batchId)}/cancel`, {
    method: "POST",
  });
  return await safeJsonParse(res, "cancelAutonomousBatchApi");
}

export async function fetchAutonomousWorkersApi(): Promise<{
  success: boolean;
  workers?: any[];
  error?: string;
}> {
  return await safeFetchJson("/api/novel-to-manga/studio/autonomous-batch/workers");
}

// 🛡️ DUCK.AI CAPTCHA CLIENT APIS
export async function fetchDuckAiCaptchaIncidentsApi(): Promise<{
  success: boolean;
  incidents: CaptchaIncidentRecord[];
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/captcha/incidents");
  } catch (err: any) {
    return { success: false, incidents: [], error: err?.message || String(err) };
  }
}

export async function verifyAndResumeDuckAiCaptchaApi(slotId: string): Promise<{
  success: boolean;
  cleared: boolean;
  message: string;
  incident?: CaptchaIncidentRecord;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/captcha/verify-and-resume", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slotId }),
    });
  } catch (err: any) {
    return { success: false, cleared: false, message: err?.message || String(err) };
  }
}


export async function fetchDuckAiConcurrencyApi(): Promise<{
  success: boolean;
  maxConcurrentGenerations: number;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/concurrency");
  } catch (err: any) {
    return { success: false, maxConcurrentGenerations: 2, error: err?.message || String(err) };
  }
}

export async function setDuckAiConcurrencyApi(maxConcurrentGenerations: number): Promise<{
  success: boolean;
  maxConcurrentGenerations: number;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/duck-ai/concurrency", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maxConcurrentGenerations }),
    });
  } catch (err: any) {
    return { success: false, maxConcurrentGenerations: 2, error: err?.message || String(err) };
  }
}

// ============================================================================
// MULTI-REFERENCE IMAGE ATLAS APIS (Section 5 & 6)
// ============================================================================

export async function buildSceneReferenceAtlasApi(params: {
  scene: StudioSceneItem;
  elements?: StudioProductionElement[];
  locations?: StudioLocationItem[];
  targetResolution?: 8192 | 4096;
}): Promise<{
  success: boolean;
  bundle?: SceneAtlasesBundle;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/reference-atlas/build-scene", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function startFreshDuckAiConversationApi(
  pageId: string,
  sceneId?: string
): Promise<{
  success: boolean;
  conversationClean?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/fresh-conversation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sceneId }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function fetchDuckAiSlotScreenshotApi(pageId: string): Promise<{
  success: boolean;
  screenshotUrl?: string;
  diskPath?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/screenshot`);
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function duckAiClickCoordinatesApi(pageId: string, x: number, y: number) {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/click-coordinates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ x, y }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function duckAiPromptClickApi(pageId: string, prompt: string) {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/prompt-click`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function duckAiAutoSolveAllCaptchasApi(pageId: string) {
  try {
    return await safeFetchJson(`/api/novel-to-manga/duck-ai/pages/${pageId}/auto-solve-all`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function interactiveBrowserClickCoordinatesApi(x: number, y: number) {
  try {
    return await safeFetchJson(`/api/novel-to-manga/flow-browser/click-coordinates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ x, y }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function interactiveBrowserPromptClickApi(prompt: string) {
  try {
    return await safeFetchJson(`/api/novel-to-manga/flow-browser/prompt-click`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function interactiveBrowserAutoSolveCaptchaApi() {
  try {
    return await safeFetchJson(`/api/novel-to-manga/flow-browser/auto-solve-captcha`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

// ============================================================================
// REAL VPN INTEGRATION APIS (Section 12)
// ============================================================================

export async function fetchVpnStatusApi(): Promise<{
  success: boolean;
  status: VpnConnectionStatus;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/vpn/status");
  } catch (err: any) {
    return {
      success: false,
      status: {
        status: "DISCONNECTED",
        provider: "Unknown",
        current_ip: null,
        country: null,
        country_code: null,
        city: null,
        current_server: null,
        available_countries: [],
        available_servers: [],
        auto_rotate_enabled: false,
        auto_rotate_interval_sec: 60,
        seconds_until_next_rotation: 60,
        is_generation_locked: false,
        active_generating_workers_count: 0,
        last_connected_at: null,
        last_checked_at: null,
        external_connectivity_verified: false,
        last_error: err?.message || String(err),
      },
      error: err?.message || String(err),
    };
  }
}

export async function connectVpnApi(serverId?: string): Promise<{
  success: boolean;
  status: VpnConnectionStatus;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/vpn/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serverId }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) } as any;
  }
}

export async function disconnectVpnApi(): Promise<{
  success: boolean;
  status: VpnConnectionStatus;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/vpn/disconnect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) } as any;
  }
}

export async function selectVpnServerApi(serverId: string): Promise<{
  success: boolean;
  status: VpnConnectionStatus;
  message?: string;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/vpn/select-server", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serverId }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) } as any;
  }
}

export async function toggleVpnAutoRotateApi(
  enabled?: boolean,
  intervalSec?: number
): Promise<{
  success: boolean;
  status: VpnConnectionStatus;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/vpn/toggle-autorotate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled, intervalSec }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) } as any;
  }
}

export async function checkVpnConnectivityApi(): Promise<{
  success: boolean;
  identity?: { ip: string | null; country: string | null };
  status: VpnConnectionStatus;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/vpn/check-connectivity");
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) } as any;
  }
}

export async function toggleVpnFeatureApi(
  feature: "adblocker" | "trackers" | "autoConnect" | "killswitch",
  value?: boolean
): Promise<{
  success: boolean;
  status: VpnConnectionStatus;
  error?: string;
}> {
  try {
    return await safeFetchJson("/api/novel-to-manga/vpn/toggle-feature", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feature, value }),
    });
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) } as any;
  }
}

