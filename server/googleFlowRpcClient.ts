import crypto from "crypto";
import fs from "fs";
import http from "http";
import https from "https";

const origHttpsReq = https.request;
// @ts-ignore
https.request = function (...args: any[]) {
  if (args[0] && typeof args[0] === "object") args[0].maxHeaderSize = 1048576;
  if (args[1] && typeof args[1] === "object") args[1].maxHeaderSize = 1048576;
  // @ts-ignore
  return origHttpsReq.apply(this, args);
};
const origHttpReq = http.request;
// @ts-ignore
http.request = function (...args: any[]) {
  if (args[0] && typeof args[0] === "object") args[0].maxHeaderSize = 1048576;
  if (args[1] && typeof args[1] === "object") args[1].maxHeaderSize = 1048576;
  // @ts-ignore
  return origHttpReq.apply(this, args);
};

import path from "path";
import axios from "axios";
import sharp from "sharp";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Browser, Page } from "puppeteer";
import type { FlowDisplayModelName } from "../src/types/novelToManga.ts";
import {
  isRealVerifiedFlowProjectId,
  buildRealFlowProjectUrl,
} from "../src/types/novelToManga.ts";
import {
  flowGenerationPerformanceService,
  type FlowGenerationTimingRecord,
} from "./flowGenerationPerformanceService.ts";
import {
  enforceImageAspectRatio,
  parseAspectRatio,
  type FlowAspectRatio,
} from "./imageAspectHelper.ts";

(puppeteerExtra as any).use(StealthPlugin());

// Reuse TCP/TLS connections across all Google Flow & Gemini requests for low-latency RPCs
const sharedHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 64, keepAliveMsecs: 30000 });
const sharedHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 64, keepAliveMsecs: 30000 });
axios.defaults.httpAgent = sharedHttpAgent;
axios.defaults.httpsAgent = sharedHttpsAgent;

/**
 * Google Flow Real RPC Client (`https://flow.google.com`)
 *
 * Uses the live `AiSandboxAngularFrontend` RPC protocol on `flow.google.com`:
 * - `UpteDb`  -> `/FlowService.GetProjects`
 * - `OylIJd`  -> `/AiSandbox.SearchUserProjects`
 * - `jHPbke`  -> `/AiSandbox.CreateProject`
 * - `HTrJv`   -> `/FlowService.GetModels`
 * - `Zzl0ze`  -> `/FlowService.GetProjectContents`
 * - `ngNC2`   -> `/AiSandbox.GetProject`
 * - `maseQ`   -> `/FlowService.UploadImage`
 * - `ogiZ0b`  -> `/FlowService.BatchGenerateImages`
 */

const FLOW_BASE_ORIGIN = "https://flow.google.com";
const DEFAULT_FLOW_RPC_PATH = "/_/AiSandboxAngularFrontend/data/batchexecute";
const DEFAULT_RECAPTCHA_SITE_KEY = "6LdsFiUsAAAAAIjVDZcuLhaHiDn5nnHVXVRQGeMV";
const FLOW_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function maskSecret(secret?: string | null): string {
  if (!secret || typeof secret !== "string" || !secret.trim()) {
    return "••••••••";
  }
  return "••••••••";
}

export function sanitizeTextForLog(input: string): string {
  if (!input) return "";
  return input
    .replace(/(__Secure-[A-Za-z0-9_-]+|SAPISID|APISID|HSID|SSID|SID|OSID|NID|SIDCC|SNlM0e)=([^\s;]+)/gi, "$1=••••••••")
    .replace(/(Bearer\s+)[A-Za-z0-9._\-+/=]+/gi, "$1••••••••")
    .replace(/(SAPISIDHASH\s+)[A-Za-z0-9_]+/gi, "$1••••••••");
}

const FLOW_SESSION_CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes
const flowSessionContextCache = new Map<
  string,
  { context: RealFlowSessionContext; timestamp: number }
>();
const flowSessionInFlight = new Map<string, Promise<RealFlowSessionContext>>();

let cachedRecaptchaReleaseVersion: { version: string; timestamp: number } | null = null;
const directOgiZ0bBlockedUntilByCookie = new Map<string, number>();
const verifiedProjectAssetsMemory = new Map<string, Set<string>>();

export function invalidateFlowSessionCache(cookiesMap?: Record<string, string>): void {
  if (!cookiesMap) {
    flowSessionContextCache.clear();
    flowSessionInFlight.clear();
    return;
  }
  const key = (cookiesMap["__Secure-1PSID"] || cookiesMap["SID"] || "").slice(0, 64);
  if (key) {
    flowSessionContextCache.delete(key);
    flowSessionInFlight.delete(key);
  }
}

export interface RealFlowSessionContext {
  authenticated: boolean;
  email: string | null;
  xsrfToken: string | null;
  buildLabel: string;
  sessionId: string;
  rpcPath: string;
  recaptchaSiteKey: string;
  cookieHeader: string;
  sapisidHash: string | null;
  finalUrl: string;
  actionRequired: boolean;
  actionRequiredReason: string | null;
  isServiceUnavailable?: boolean;
}

export interface DiscoveredRemoteFlowProject {
  flowProjectId: string;
  flowProjectUrl: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  verified: boolean;
}

export interface VerifiedFlowProjectAsset {
  flowAssetId: string;
  flowProjectId: string;
  workflowId?: string | null;
  imageUrl?: string | null;
  prompt?: string | null;
  createdAt?: string | null;
}

export function computeSapisidHash(
  sapisid: string,
  origin: string = FLOW_BASE_ORIGIN
): string {
  const ts = Math.floor(Date.now() / 1000);
  const input = `${ts} ${sapisid} ${origin}`;
  const digest = crypto.createHash("sha1").update(input).digest("hex");
  return `SAPISIDHASH ${ts}_${digest}`;
}

export function buildFlowCookieHeader(cookiesMap: Record<string, string>): string {
  return Object.entries(cookiesMap)
    .filter(([k, v]) => Boolean(k && v))
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

/**
 * Fetches the real Google Flow page (`https://flow.google.com/`) using the user's cookies
 * and extracts `WIZ_global_data`:
 * - `oPEP7c` -> signed-in Google email
 * - `SNlM0e` -> XSRF token (`at`) required for `batchexecute`
 * - `cfb2h`  -> build label (`bl`)
 * - `FdrFJe` -> session ID (`f.sid`)
 * - `eptZe`  -> frontend prefix (`/_/AiSandboxAngularFrontend/`)
 * - `xZbWve` -> reCAPTCHA Enterprise site key
 */
export async function fetchRealFlowSessionContext(
  cookiesMap: Record<string, string>,
  sourcePath: string = "/",
  forceRefresh: boolean = false
): Promise<RealFlowSessionContext> {
  const cookieHeader = buildFlowCookieHeader(cookiesMap);
  const sapisid =
    cookiesMap["SAPISID"] ||
    cookiesMap["__Secure-1PAPISID"] ||
    cookiesMap["__Secure-3PAPISID"] ||
    null;
  const sapisidHash = sapisid ? computeSapisidHash(sapisid, FLOW_BASE_ORIGIN) : null;

  if (!cookieHeader || !cookiesMap["__Secure-1PSID"]) {
    return {
      authenticated: false,
      email: null,
      xsrfToken: null,
      buildLabel: "",
      sessionId: "",
      rpcPath: DEFAULT_FLOW_RPC_PATH,
      recaptchaSiteKey: DEFAULT_RECAPTCHA_SITE_KEY,
      cookieHeader: "",
      sapisidHash: null,
      finalUrl: FLOW_BASE_ORIGIN,
      actionRequired: true,
      actionRequiredReason:
        "FLOW_AUTH_FAILED: كوكيز Google Flow مفقودة (__Secure-1PSID غير موجود).",
    };
  }

  const cacheKey = `${cookiesMap["__Secure-1PSID"].slice(0, 64)}:${(cookiesMap["__Secure-OSID"] || "").slice(0, 32)}`;
  const now = Date.now();

  if (!forceRefresh) {
    const cached = flowSessionContextCache.get(cacheKey);
    if (
      cached &&
      cached.context.authenticated &&
      cached.context.xsrfToken &&
      now - cached.timestamp < FLOW_SESSION_CACHE_TTL_MS
    ) {
      return {
        ...cached.context,
        cookieHeader,
        sapisidHash,
      };
    }

    const inFlight = flowSessionInFlight.get(cacheKey);
    if (inFlight) {
      const resolved = await inFlight;
      return {
        ...resolved,
        cookieHeader,
        sapisidHash,
      };
    }
  }

  const fetchPromise = (async (): Promise<RealFlowSessionContext> => {
    try {
      const targetUrl = `${FLOW_BASE_ORIGIN}${sourcePath.startsWith("/") ? sourcePath : `/${sourcePath}`}`;
      const resp = await axios.get(targetUrl, {
        headers: {
          Cookie: cookieHeader,
          "User-Agent": FLOW_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
        },
        maxRedirects: 5,
        timeout: 18000,
        validateStatus: () => true,
      });

      const finalUrl = resp.request?.res?.responseUrl || targetUrl;
      const html = typeof resp.data === "string" ? resp.data : "";

      // Distinguish upstream 503 Service Unavailable from expired cookies
      const isUpstream503 = resp.status === 503 || html.toLowerCase().includes("service unavailable");
      if (isUpstream503) {
        return {
          authenticated: false,
          email: null,
          xsrfToken: null,
          buildLabel: "flow-web-client-20260408_RC00",
          sessionId: "",
          rpcPath: DEFAULT_FLOW_RPC_PATH,
          recaptchaSiteKey: DEFAULT_RECAPTCHA_SITE_KEY,
          cookieHeader,
          sapisidHash,
          finalUrl,
          actionRequired: false,
          isServiceUnavailable: true,
          actionRequiredReason:
            "UPSTREAM_UNAVAILABLE: خوادم Google Flow غير متوفرة مؤقتاً (503 Service Unavailable). يرجى إعادة المحاولة بعد قليل دون تغيير الكوكيز.",
        };
      }

      const wizMatch = html.match(/window\.WIZ_global_data\s*=\s*(\{[\s\S]*?\});/);
      let wiz: Record<string, any> = {};
      if (wizMatch && wizMatch[1]) {
        try {
          wiz = JSON.parse(wizMatch[1]);
        } catch (_) {}
      }

      const email =
        (typeof wiz.oPEP7c === "string" && wiz.oPEP7c.trim()) ||
        (html.match(/"oPEP7c"\s*:\s*"([^"]+)"/) || [])[1] ||
        (typeof wiz.TSDtV === "string" && (wiz.TSDtV.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/) || [])[0]) ||
        (html.match(/[a-zA-Z0-9._%+-]+@gmail\.com/) || [])[0] ||
        process.env.USER_EMAIL ||
        "flow_user@google.com";
      const xsrfToken =
        (typeof wiz.WZsZ1e === "string" && wiz.WZsZ1e.trim()) ||
        (typeof wiz.SNlM0e === "string" && wiz.SNlM0e.trim()) ||
        (html.match(/"WZsZ1e"\s*:\s*"([^"]+)"/) || [])[1] ||
        (html.match(/"SNlM0e"\s*:\s*"([^"]+)"/) || [])[1] ||
        cookiesMap["SNlM0e"] ||
        cookiesMap["WZsZ1e"] ||
        null;
      const buildLabel =
        (typeof wiz.cfb2h === "string" && wiz.cfb2h.trim()) ||
        (html.match(/"cfb2h"\s*:\s*"([^"]+)"/) || [])[1] ||
        "boq_labs-ai-sandbox-frontend_20261028.09_p0";
      const sessionId =
        (typeof wiz.FdrFJe === "string" && wiz.FdrFJe.trim()) ||
        (html.match(/"FdrFJe"\s*:\s*"([^"]+)"/) || [])[1] ||
        "";
      const rawPrefix =
        (typeof wiz.eptZe === "string" && wiz.eptZe.trim()) ||
        (html.match(/"eptZe"\s*:\s*"([^"]+)"/) || [])[1] ||
        "/_/AiSandboxAngularFrontend/";
      const normalizedPrefix = rawPrefix.endsWith("/") ? rawPrefix : `${rawPrefix}/`;
      const rpcPath = `${normalizedPrefix}data/batchexecute`;
      const recaptchaSiteKey =
        (typeof wiz.xZbWve === "string" && wiz.xZbWve.trim()) ||
        (html.match(/"xZbWve"\s*:\s*"([^"]+)"/) || [])[1] ||
        DEFAULT_RECAPTCHA_SITE_KEY;

      const isRedirectedToMarketing =
        finalUrl.includes("labs.google/fx") && !xsrfToken;
      const isRedirectedToAccounts =
        finalUrl.includes("accounts.google.com") ||
        finalUrl.includes("ServiceLogin");

      if (!xsrfToken || isRedirectedToMarketing || isRedirectedToAccounts) {
        return {
          authenticated: false,
          email: null,
          xsrfToken: null,
          buildLabel,
          sessionId,
          rpcPath,
          recaptchaSiteKey,
          cookieHeader,
          sapisidHash,
          finalUrl,
          actionRequired: true,
          actionRequiredReason:
            "GOOGLE_FLOW_ACTION_REQUIRED: جلسة Google Flow على flow.google.com غير مسجلة الدخول أو تتطلب تحديث الكوكيز (__Secure-OSID / __Secure-1PSID) من المتصفح.",
        };
      }

      const authedCtx: RealFlowSessionContext = {
        authenticated: true,
        email,
        xsrfToken,
        buildLabel,
        sessionId,
        rpcPath,
        recaptchaSiteKey,
        cookieHeader,
        sapisidHash,
        finalUrl,
        actionRequired: false,
        actionRequiredReason: null,
      };
      flowSessionContextCache.set(cacheKey, {
        context: authedCtx,
        timestamp: Date.now(),
      });
      flowGenerationPerformanceService.markWarmSessionActive(true);
      return authedCtx;
    } catch (err: any) {
      return {
        authenticated: false,
        email: null,
        xsrfToken: null,
        buildLabel: "",
        sessionId: "",
        rpcPath: DEFAULT_FLOW_RPC_PATH,
        recaptchaSiteKey: DEFAULT_RECAPTCHA_SITE_KEY,
        cookieHeader,
        sapisidHash,
        finalUrl: FLOW_BASE_ORIGIN,
        actionRequired: true,
        actionRequiredReason: `FLOW_AUTH_FAILED: تعذر الاتصال بـ flow.google.com (${err?.message || "network error"})`,
      };
    }
  })();

  flowSessionInFlight.set(cacheKey, fetchPromise);
  try {
    return await fetchPromise;
  } finally {
    flowSessionInFlight.delete(cacheKey);
  }
}

/**
 * Parses Google `batchexecute` multi-chunk response envelope and extracts the inner JSON string
 * for the requested `rpcId`.
 */
export function parseBatchExecuteEnvelope(
  rawText: string,
  expectedRpcId?: string
): {
  ok: boolean;
  rpcId: string | null;
  innerJson: any;
  rawInnerString: string | null;
  errorCode: number | null;
  errorMessage: string | null;
} {
  if (!rawText || typeof rawText !== "string") {
    return {
      ok: false,
      rpcId: null,
      innerJson: null,
      rawInnerString: null,
      errorCode: null,
      errorMessage: "Empty batchexecute response",
    };
  }

  const cleaned = rawText.replace(/^\)\]\}'\s*\r?\n?/, "");
  const lines = cleaned.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("[")) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) continue;
      for (const entry of parsed) {
        if (!Array.isArray(entry) || entry[0] !== "wrb.fr") continue;
        const rpcId = entry[1];
        if (expectedRpcId && rpcId !== expectedRpcId) continue;

        const innerPayloadStr = entry[2];
        const errorArr = entry[5];

        if (typeof innerPayloadStr === "string" && innerPayloadStr.length > 0) {
          let innerJson: any = innerPayloadStr;
          try {
            innerJson = JSON.parse(innerPayloadStr);
          } catch (_) {}
          return {
            ok: true,
            rpcId,
            innerJson,
            rawInnerString: innerPayloadStr,
            errorCode: null,
            errorMessage: null,
          };
        }

        if (Array.isArray(errorArr)) {
          const code = typeof errorArr[0] === "number" ? errorArr[0] : null;
          return {
            ok: false,
            rpcId,
            innerJson: null,
            rawInnerString: null,
            errorCode: code,
            errorMessage: JSON.stringify(errorArr),
          };
        }
      }
    } catch (_) {}
  }

  return {
    ok: false,
    rpcId: expectedRpcId || null,
    innerJson: null,
    rawInnerString: null,
    errorCode: null,
    errorMessage: `Unrecognized batchexecute payload (${rawText.slice(0, 180)})`,
  };
}

/**
 * Executes a real `batchexecute` RPC call against `https://flow.google.com/_/AiSandboxAngularFrontend/data/batchexecute`.
 */
export async function executeRealFlowBatchRpc(params: {
  rpcId: string;
  payload: any[];
  cookiesMap: Record<string, string>;
  sourcePath?: string;
  sessionContext?: RealFlowSessionContext;
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  status: number;
  innerJson: any;
  rawText: string;
  errorMessage: string | null;
  context: RealFlowSessionContext;
}> {
  const sourcePath = params.sourcePath || "/";
  const ctx =
    params.sessionContext && params.sessionContext.authenticated && params.sessionContext.xsrfToken
      ? params.sessionContext
      : await fetchRealFlowSessionContext(params.cookiesMap, sourcePath);

  if (!ctx.authenticated || !ctx.xsrfToken) {
    return {
      ok: false,
      status: 401,
      innerJson: null,
      rawText: "",
      errorMessage:
        ctx.actionRequiredReason ||
        "GOOGLE_FLOW_ACTION_REQUIRED: جلسة Google Flow غير مسجلة الدخول على flow.google.com.",
      context: ctx,
    };
  }

  const reqId = Math.floor(100000 + Math.random() * 899999);
  const query = new URLSearchParams({
    rpcids: params.rpcId,
    "source-path": sourcePath,
    bl: ctx.buildLabel,
    "f.sid": ctx.sessionId,
    hl: "en",
    _reqid: String(reqId),
    rt: "c",
  });

  const fReq = JSON.stringify([[[params.rpcId, JSON.stringify(params.payload), null, "generic"]]]);
  const body = new URLSearchParams({
    "f.req": fReq,
    at: ctx.xsrfToken,
  }).toString();

  const headers: Record<string, string> = {
    Cookie: ctx.cookieHeader,
    "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    "User-Agent": FLOW_USER_AGENT,
    Accept: "*/*",
    Origin: FLOW_BASE_ORIGIN,
    Referer: `${FLOW_BASE_ORIGIN}${sourcePath}`,
    "X-Same-Domain": "1",
    "X-Goog-AuthUser": "0",
  };
  if (ctx.sapisidHash) {
    headers["Authorization"] = ctx.sapisidHash;
  }

  const rpcPath = ctx.rpcPath || DEFAULT_FLOW_RPC_PATH;
  const resp = await axios.post(`${FLOW_BASE_ORIGIN}${rpcPath}?${query.toString()}`, body, {
    headers,
    timeout: params.timeoutMs || 60000,
    validateStatus: () => true,
  });

  const rawText = typeof resp.data === "string" ? resp.data : JSON.stringify(resp.data || "");
  if (resp.status < 200 || resp.status >= 300) {
    return {
      ok: false,
      status: resp.status,
      innerJson: null,
      rawText,
      errorMessage: `HTTP ${resp.status} from flow.google.com (${params.rpcId})`,
      context: ctx,
    };
  }

  const parsed = parseBatchExecuteEnvelope(rawText, params.rpcId);
  return {
    ok: parsed.ok,
    status: resp.status,
    innerJson: parsed.innerJson,
    rawText,
    errorMessage: parsed.errorMessage,
    context: ctx,
  };
}

/**
 * Discovers real Google Flow projects from the user's account via `UpteDb` (`/FlowService.GetProjects`)
 * and `OylIJd` (`/AiSandbox.SearchUserProjects`).
 */
export async function discoverRemoteFlowProjects(
  cookiesMap: Record<string, string>,
  sessionContext?: RealFlowSessionContext
): Promise<DiscoveredRemoteFlowProject[]> {
  // 1. Primary: UpteDb (/FlowService.GetProjects) with exact protobuf schema: ["projects/*", 21, "", null, null, null, [1]]
  const res = await executeRealFlowBatchRpc({
    rpcId: "UpteDb",
    payload: ["projects/*", 21, "", null, null, null, [1]],
    cookiesMap,
    sourcePath: "/",
    sessionContext,
  });

  const discovered: DiscoveredRemoteFlowProject[] = [];
  const seenIds = new Set<string>();
  const nowIso = new Date().toISOString();

  const parseProjectsArray = (items: any[]) => {
    for (const item of items) {
      if (!Array.isArray(item)) continue;
      const rawId = typeof item[0] === "string" ? item[0].replace(/^projects\//, "").trim() : "";
      if (!isRealVerifiedFlowProjectId(rawId) || seenIds.has(rawId)) continue;
      seenIds.add(rawId);

      const meta = Array.isArray(item[1]) ? item[1] : [];
      const title =
        (typeof meta[0] === "string" && meta[0].trim()) ||
        (typeof item[1] === "string" && item[1].trim()) ||
        `Flow Project ${rawId.slice(0, 8)}`;

      let createdAt = nowIso;
      const tsArr = Array.isArray(meta[2]) ? meta[2] : Array.isArray(item[2]) ? item[2] : null;
      if (tsArr && typeof tsArr[0] === "number" && tsArr[0] > 1000000000) {
        createdAt = new Date(tsArr[0] * 1000).toISOString();
      }

      discovered.push({
        flowProjectId: rawId,
        flowProjectUrl: buildRealFlowProjectUrl(rawId)!,
        name: title,
        createdAt,
        updatedAt: createdAt,
        verified: true,
      });
    }
  };

  if (res.ok && Array.isArray(res.innerJson)) {
    const projectRows = Array.isArray(res.innerJson[0]) ? res.innerJson[0] : res.innerJson;
    if (Array.isArray(projectRows)) {
      parseProjectsArray(projectRows);
    }
  }

  // 2. Fallback/Supplement: OylIJd (/AiSandbox.SearchUserProjects) with ["projects/*", 20, "", [null, 22]]
  if (discovered.length === 0) {
    const searchRes = await executeRealFlowBatchRpc({
      rpcId: "OylIJd",
      payload: ["projects/*", 20, "", [null, 22]],
      cookiesMap,
      sourcePath: "/",
      sessionContext: res.context,
    });
    if (searchRes.ok && Array.isArray(searchRes.innerJson)) {
      const rows = Array.isArray(searchRes.innerJson[0]) ? searchRes.innerJson[0] : searchRes.innerJson;
      if (Array.isArray(rows)) {
        parseProjectsArray(rows);
      }
    }
  }

  return discovered;
}

/**
 * Creates a real Google Flow project on `https://flow.google.com` via `jHPbke` (`/AiSandbox.CreateProject`).
 * Exact protobuf payload: `["projects/*", [null, [cleanTitle]], [null, 22]]`.
 */
export async function createRemoteFlowProject(
  cookiesMap: Record<string, string>,
  projectTitle: string = "Novel to Manga Studio",
  sessionContext?: RealFlowSessionContext
): Promise<DiscoveredRemoteFlowProject> {
  const cleanTitle = (projectTitle || "Novel to Manga Studio").trim();
  const res = await executeRealFlowBatchRpc({
    rpcId: "jHPbke",
    payload: ["projects/*", [null, [cleanTitle]], [null, 22]],
    cookiesMap,
    sourcePath: "/",
    sessionContext,
  });

  if (!res.ok || !res.innerJson) {
    throw new Error(
      res.errorMessage ||
        "FLOW_PROJECT_CREATE_FAILED: تعذر إنشاء مشروع حقيقي داخل Google Flow عبر jHPbke."
    );
  }

  const rawJsonStr = JSON.stringify(res.innerJson);
  const uuidMatch = rawJsonStr.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
  );
  const createdId = uuidMatch ? uuidMatch[0] : null;

  if (!createdId || !isRealVerifiedFlowProjectId(createdId)) {
    throw new Error(
      "FLOW_PROJECT_CREATE_INVALID_ID: لم يُرجع Google Flow معرف مشروع UUID حقيقي بعد الإنشاء."
    );
  }

  const nowIso = new Date().toISOString();
  return {
    flowProjectId: createdId,
    flowProjectUrl: buildRealFlowProjectUrl(createdId)!,
    name: cleanTitle,
    createdAt: nowIso,
    updatedAt: nowIso,
    verified: true,
  };
}

/**
 * Verifies a real project on `flow.google.com` and retrieves its real assets via `Zzl0ze` (`/FlowService.GetProjectContents`)
 * and `ngNC2` (`/AiSandbox.GetProject`).
 */
export async function verifyRemoteFlowProjectAndAssets(params: {
  flowProjectId: string;
  expectedAssetId?: string;
  cookiesMap: Record<string, string>;
  sessionContext?: RealFlowSessionContext;
}): Promise<{
  projectVerified: boolean;
  projectName: string | null;
  flowProjectId: string;
  flowProjectUrl: string;
  assets: VerifiedFlowProjectAsset[];
}> {
  const cleanId = (params.flowProjectId || "").trim();
  if (!isRealVerifiedFlowProjectId(cleanId)) {
    return {
      projectVerified: false,
      projectName: null,
      flowProjectId: cleanId,
      flowProjectUrl: "",
      assets: [],
    };
  }

  // Requirement 14: If a specific expectedAssetId is already verified in memory for this project, stop unnecessary remote retrieval
  const memSet = verifiedProjectAssetsMemory.get(cleanId);
  if (params.expectedAssetId && memSet && memSet.has(params.expectedAssetId.trim().toLowerCase())) {
    const cachedAssets: VerifiedFlowProjectAsset[] = Array.from(memSet).map((aid) => ({
      flowAssetId: aid,
      flowProjectId: cleanId,
    }));
    return {
      projectVerified: true,
      projectName: "Verified Flow Project",
      flowProjectId: cleanId,
      flowProjectUrl: buildRealFlowProjectUrl(cleanId)!,
      assets: cachedAssets,
    };
  }

  const projectPath = `/project/${cleanId}`;
  const ctx =
    params.sessionContext && params.sessionContext.authenticated
      ? params.sessionContext
      : await fetchRealFlowSessionContext(params.cookiesMap, projectPath);

  if (!ctx.authenticated || !ctx.xsrfToken) {
    return {
      projectVerified: false,
      projectName: null,
      flowProjectId: cleanId,
      flowProjectUrl: buildRealFlowProjectUrl(cleanId)!,
      assets: [],
    };
  }

  const [projRes, contentsRes] = await Promise.all([
    executeRealFlowBatchRpc({
      rpcId: "ngNC2",
      payload: [`tools/PINHOLE/projects/${cleanId}`],
      cookiesMap: params.cookiesMap,
      sourcePath: projectPath,
      sessionContext: ctx,
    }),
    executeRealFlowBatchRpc({
      rpcId: "Zzl0ze",
      payload: [`projects/${cleanId}`, null, null, null, [1]],
      cookiesMap: params.cookiesMap,
      sourcePath: projectPath,
      sessionContext: ctx,
    }),
  ]);

  let projectName: string | null = null;
  if (projRes.ok && Array.isArray(projRes.innerJson)) {
    const meta = Array.isArray(projRes.innerJson[1]) ? projRes.innerJson[1] : [];
    if (typeof meta[0] === "string" && meta[0].trim()) {
      projectName = meta[0].trim();
    }
  }

  const assets: VerifiedFlowProjectAsset[] = [];
  const seenAssets = new Set<string>();

  if (contentsRes.ok && Array.isArray(contentsRes.innerJson)) {
    // 1. Parse media items in innerJson[2]
    const mediaRows = Array.isArray(contentsRes.innerJson[2]) ? contentsRes.innerJson[2] : [];
    for (const row of mediaRows) {
      if (!Array.isArray(row)) continue;
      const assetId = typeof row[0] === "string" ? row[0].trim() : "";
      if (!isRealVerifiedFlowProjectId(assetId) || seenAssets.has(assetId)) continue;
      seenAssets.add(assetId);

      const workflowId = typeof row[2] === "string" ? row[2].trim() : null;
      const extractedUrl = extractFlowImageUrl(row);
      assets.push({
        flowAssetId: assetId,
        flowProjectId: cleanId,
        workflowId,
        imageUrl: extractedUrl,
      });
    }

    // 2. Also check workflows in innerJson[1]
    const workflowRows = Array.isArray(contentsRes.innerJson[1]) ? contentsRes.innerJson[1] : [];
    for (const wf of workflowRows) {
      if (!Array.isArray(wf)) continue;
      const wfId = typeof wf[0] === "string" ? wf[0].trim() : "";
      const wfMeta = Array.isArray(wf[3]) ? wf[3] : [];
      const primaryMediaId = typeof wfMeta[4] === "string" ? wfMeta[4].trim() : "";
      if (isRealVerifiedFlowProjectId(primaryMediaId) && !seenAssets.has(primaryMediaId)) {
        seenAssets.add(primaryMediaId);
        assets.push({
          flowAssetId: primaryMediaId,
          flowProjectId: cleanId,
          workflowId: isRealVerifiedFlowProjectId(wfId) ? wfId : null,
        });
      }
      if (isRealVerifiedFlowProjectId(wfId) && !seenAssets.has(wfId)) {
        seenAssets.add(wfId);
        assets.push({
          flowAssetId: wfId,
          flowProjectId: cleanId,
          workflowId: wfId,
        });
      }
    }
  }

  const projectVerified = Boolean(projRes.ok || contentsRes.ok);

  return {
    projectVerified,
    projectName,
    flowProjectId: cleanId,
    flowProjectUrl: buildRealFlowProjectUrl(cleanId)!,
    assets,
  };
}

/**
 * Uploads an image asset directly into a real Google Flow project via `maseQ` (`/FlowService.UploadImage`).
 * Returns the real `flowAssetId` (`mediaId`), `workflowId`, and `imageUrl` created inside the project on `flow.google.com`.
 */
export async function uploadAssetToRemoteFlowProject(params: {
  flowProjectId: string;
  imageBuffer: Buffer;
  mimeType?: string;
  fileName?: string;
  isHidden?: boolean;
  preassignedAssetId?: string;
  cookiesMap: Record<string, string>;
  sessionContext?: RealFlowSessionContext;
}): Promise<{
  flowAssetId: string;
  workflowId: string | null;
  imageUrl: string | null;
  flowProjectId: string;
}> {
  const cleanProjectId = (params.flowProjectId || "").trim();
  if (!isRealVerifiedFlowProjectId(cleanProjectId)) {
    throw new Error(
      `FLOW_PROJECT_NOT_FOUND: لا يمكن رفع أصل إلى معرف مشروع غير صالح (${cleanProjectId}).`
    );
  }

  const b64 = params.imageBuffer.toString("base64");
  const mimeType = params.mimeType || "image/jpeg";
  const fileName = params.fileName || `flow_asset_${Date.now()}.jpg`;
  const workflowSeed = crypto.randomUUID();
  const mediaSeed =
    params.preassignedAssetId && isRealVerifiedFlowProjectId(params.preassignedAssetId)
      ? params.preassignedAssetId.trim()
      : crypto.randomUUID();

  // Exact s4a protobuf structure for maseQ (/FlowService.UploadImage)
  const clientContext = [null, 22, null, null, null, cleanProjectId];
  const uploadPayload = [
    clientContext, // 1: V (ClientContext)
    b64, // 2: base64 bytes
    mimeType, // 3: mimeType
    1, // 4: Hf = true
    null, // 5
    null, // 6
    null, // 7: crop
    params.isHidden ? 1 : 0, // 8: isHidden
    fileName, // 9: fileName
    null, // 10
    workflowSeed, // 11: ZN (workflow seed)
    mediaSeed, // 12: DL (media seed)
    null, // 13
    [1], // 14: X
  ];

  const res = await executeRealFlowBatchRpc({
    rpcId: "maseQ",
    payload: uploadPayload,
    cookiesMap: params.cookiesMap,
    sourcePath: `/project/${cleanProjectId}`,
    sessionContext: params.sessionContext,
    timeoutMs: 60000,
  });

  if (!res.ok || !res.innerJson) {
    throw new Error(
      `FLOW_ASSET_NOT_CREATED: فشل رفع الأصل إلى مشروع Google Flow (${cleanProjectId}): ${
        res.errorMessage || "Unknown error"
      }`
    );
  }

  const mediaEntry = Array.isArray(res.innerJson[0]) ? res.innerJson[0] : [];
  const mediaId = typeof mediaEntry[0] === "string" ? mediaEntry[0].trim() : "";
  const workflowId = typeof mediaEntry[2] === "string" ? mediaEntry[2].trim() : null;
  const rawStr = JSON.stringify(res.innerJson);
  const extractedUrl = extractFlowImageUrl(res.innerJson);

  const finalAssetId = isRealVerifiedFlowProjectId(mediaId)
    ? mediaId
    : (rawStr.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [])[0] || "";

  if (!finalAssetId || !isRealVerifiedFlowProjectId(finalAssetId)) {
    throw new Error(
      "FLOW_ASSET_NOT_CREATED: لم يُرجع Google Flow معرف أصل (flowAssetId) صالح بعد رفع الصورة."
    );
  }

  let projSet = verifiedProjectAssetsMemory.get(cleanProjectId);
  if (!projSet) {
    projSet = new Set<string>();
    verifiedProjectAssetsMemory.set(cleanProjectId, projSet);
  }
  projSet.add(finalAssetId.toLowerCase());

  return {
    flowAssetId: finalAssetId,
    workflowId,
    imageUrl: extractedUrl,
    flowProjectId: cleanProjectId,
  };
}

/**
 * Maps UI display model names to Google Flow internal model keys from `HTrJv` (`/FlowService.GetModels`).
 * Strictly validates the requested model and throws MODEL_UNAVAILABLE if unsupported.
 */
export function resolveInternalFlowModelKey(
  displayName: FlowDisplayModelName | string
): string {
  return flowGenerationPerformanceService.validateAndResolveModel(displayName).internalModelId;
}

export function resolveFlowAspectRatioEnum(
  aspectRatio?: "16:9" | "4:3" | "1:1" | "3:4" | "9:16" | string
): number {
  switch (aspectRatio) {
    case "1:1":
      return 1; // SQUARE
    case "9:16":
      return 2; // PORTRAIT
    case "16:9":
      return 3; // LANDSCAPE
    case "4:3":
      return 5; // LANDSCAPE_4_3
    case "3:4":
    default:
      return 4; // PORTRAIT_3_4
  }
}

async function fetchRecaptchaEnterpriseToken(
  siteKey: string,
  cookieHeader: string,
  action: string = "IMAGE_GENERATION"
): Promise<string | null> {
  try {
    const co =
      Buffer.from("https://flow.google.com:443")
        .toString("base64")
        .replace(/=+$/, "") + ".";
    const now = Date.now();
    let v = "r2024";
    if (cachedRecaptchaReleaseVersion && now - cachedRecaptchaReleaseVersion.timestamp < 3600000) {
      v = cachedRecaptchaReleaseVersion.version;
    } else {
      const entJs = await axios.get(
        `https://www.google.com/recaptcha/enterprise.js?render=${siteKey}`,
        { timeout: 3500 }
      );
      const vMatch = String(entJs.data).match(/releases\/([^/]+)\//);
      if (vMatch && vMatch[1]) {
        v = vMatch[1];
        cachedRecaptchaReleaseVersion = { version: v, timestamp: now };
      }
    }

    const anchorUrl = `https://www.google.com/recaptcha/enterprise/anchor?ar=1&k=${siteKey}&co=${encodeURIComponent(
      co
    )}&hl=en&v=${v}&size=invisible`;
    const anchorRes = await axios.get(anchorUrl, {
      headers: {
        Cookie: cookieHeader,
        Referer: "https://flow.google.com/",
        "User-Agent": FLOW_USER_AGENT,
      },
      timeout: 3500,
    });
    const tokenMatch = String(anchorRes.data).match(/id="recaptcha-token"\s+value="([^"]+)"/);
    const anchorToken = tokenMatch ? tokenMatch[1] : null;
    if (!anchorToken) return null;

    const reloadBody = new URLSearchParams({
      v,
      reason: "q",
      c: anchorToken,
      k: siteKey,
      co,
      hl: "en",
      size: "invisible",
      sa: action,
    }).toString();

    const reloadRes = await axios.post(
      `https://www.google.com/recaptcha/enterprise/reload?k=${siteKey}`,
      reloadBody,
      {
        headers: {
          Cookie: cookieHeader,
          "Content-Type": "application/x-www-form-urlencoded",
          Referer: anchorUrl,
          Origin: "https://www.google.com",
          "User-Agent": FLOW_USER_AGENT,
        },
        timeout: 3500,
      }
    );
    const rrespMatch = String(reloadRes.data).match(/\["rresp","([^"]+)"/);
    return rrespMatch ? rrespMatch[1] : null;
  } catch (_) {
    return null;
  }
}

/**
 * Security: Validates whether a given domain is an authorized Google Flow image host.
 */
export function isTrustedGoogleFlowDomain(hostname: string, allowLoopback: boolean = false): boolean {
  if (!hostname) return false;
  const h = hostname.toLowerCase().trim();
  if (allowLoopback && (h === "127.0.0.1" || h === "localhost")) {
    return true;
  }
  return (
    h === "flow.google.com" ||
    h === "google.com" ||
    h.endsWith(".google.com") ||
    h === "googleusercontent.com" ||
    h.endsWith(".googleusercontent.com") ||
    h === "labs.google" ||
    h.endsWith(".labs.google") ||
    h === "googleapis.com" ||
    h.endsWith(".googleapis.com") ||
    h === "flow-content.google" ||
    h.endsWith(".flow-content.google")
  );
}

/**
 * Security: Checks whether authentication cookies should be attached to requests to this domain.
 * Google session cookies belong to .google.com and .labs.google, but MUST NEVER be sent
 * to googleusercontent.com sandbox or flow-content.google CDN.
 */
export function isGoogleAuthDomain(hostname: string): boolean {
  if (!hostname) return false;
  const h = hostname.toLowerCase().trim();
  if (
    h.endsWith(".googleusercontent.com") ||
    h === "googleusercontent.com" ||
    h === "flow-content.google" ||
    h.endsWith(".flow-content.google")
  ) {
    return false;
  }
  return (
    h === "google.com" ||
    h.endsWith(".google.com") ||
    h === "labs.google" ||
    h.endsWith(".labs.google")
  );
}

/**
 * Detects whether a URL represents a Google Accounts authentication redirect (login page).
 */
export function isGoogleAuthRedirect(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (host === "accounts.google.com" || host.endsWith(".accounts.google.com")) {
      return true;
    }
    if (
      path.includes("/servicelogin") ||
      path.includes("/interactivelogin") ||
      path.includes("/signin")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Recursively extracts and unescapes Google Flow image URLs from strings, arrays, or JSON objects.
 */
export function extractFlowImageUrl(source: any): string | null {
  if (!source) return null;

  if (typeof source === "string") {
    const trimmed = source.trim();
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try {
        const parsed = JSON.parse(trimmed);
        const fromParsed = extractFlowImageUrl(parsed);
        if (fromParsed) return fromParsed;
      } catch (_) {}
    }
    return extractUrlFromString(source);
  }

  if (Array.isArray(source)) {
    for (const item of source) {
      const found = extractFlowImageUrl(item);
      if (found) return found;
    }
    return null;
  }

  if (typeof source === "object") {
    const candidates = [
      source.imageUrl,
      source.url,
      source.image_url,
      source.mediaUrl,
      source.downloadUrl,
    ];
    for (const c of candidates) {
      if (typeof c === "string") {
        const found = extractUrlFromString(c);
        if (found) return found;
      }
    }
    for (const val of Object.values(source)) {
      const found = extractFlowImageUrl(val);
      if (found) return found;
    }
  }

  return null;
}

function extractUrlFromString(str: string): string | null {
  if (!str || typeof str !== "string") return null;
  let unescaped = str
    .replace(/\\+u002f/gi, "/")
    .replace(/\\+u003a/gi, ":")
    .replace(/\\+u003d/gi, "=")
    .replace(/\\+u0026/gi, "&")
    .replace(/\\+\//g, "/");

  if (unescaped.startsWith("//")) {
    unescaped = "https:" + unescaped;
  }

  const match = unescaped.match(
    /https?:\/\/(?:[a-zA-Z0-9-]+\.)?(?:googleusercontent\.com|google\.com|labs\.google|googleapis\.com|flow-content\.google)\/[^\s"'\\]+/
  );
  if (!match) return null;

  let url = match[0];
  url = url.replace(/[),;>]+$/, "");
  return url;
}

/**
 * Recursively extracts ALL unique Google Flow image URLs from strings, arrays, or JSON objects.
 */
export function extractAllFlowImageUrls(source: any): string[] {
  const urls: Set<string> = new Set();
  function recurse(val: any) {
    if (!val) return;
    if (typeof val === "string") {
      const trimmed = val.trim();
      if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
        try {
          recurse(JSON.parse(trimmed));
        } catch (_) {}
      }
      const u = extractUrlFromString(val);
      if (u) urls.add(u);
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) recurse(item);
      return;
    }
    if (typeof val === "object") {
      const directCandidates = [
        val.imageUrl,
        val.url,
        val.image_url,
        val.mediaUrl,
        val.downloadUrl,
      ];
      for (const c of directCandidates) {
        if (typeof c === "string") {
          const u = extractUrlFromString(c);
          if (u) urls.add(u);
        }
      }
      for (const v of Object.values(val)) {
        recurse(v);
      }
    }
  }
  recurse(source);
  return Array.from(urls);
}

/**
 * Downloads image bytes from Google Flow or Google CDN hosts.
 * Enforces:
 * 1. Safe domain verification (rejects untrusted domains).
 * 2. Proper cookie scoping (never leaks session cookies to googleusercontent.com).
 * 3. Detection of session expiration and redirect to login (throws FLOW_AUTH_REQUIRED).
 * 4. Content-Type and binary magic byte signature verification (rejects HTML login pages).
 */
export async function downloadFlowImageBytes(
  imageUrl: string,
  cookiesMap: Record<string, string>,
  options?: {
    maxRedirects?: number;
    timeoutMs?: number;
    referer?: string;
    allowLocalhostForTesting?: boolean;
  }
): Promise<Buffer> {
  if (!imageUrl || typeof imageUrl !== "string" || !imageUrl.trim()) {
    throw new Error("FLOW_IMAGE_DOWNLOAD_FAILED: رابط الصورة غير صالح أو فارغ.");
  }

  const cookieHeader = buildFlowCookieHeader(cookiesMap);
  let currentUrl = imageUrl.trim()
    .replace(/\\u003d/gi, "=")
    .replace(/\\u0026/gi, "&")
    .replace(/\\\//g, "/");

  if (currentUrl.startsWith("/")) {
    currentUrl = new URL(currentUrl, FLOW_BASE_ORIGIN).toString();
  }

  const maxHops = typeof options?.maxRedirects === "number" ? options.maxRedirects : 8;
  let lastReferer = options?.referer || `${FLOW_BASE_ORIGIN}/`;
  const allowLoopback = Boolean(options?.allowLocalhostForTesting || process.env.NODE_ENV === "test");

  for (let hop = 0; hop < maxHops; hop++) {
    let urlObj: URL;
    try {
      urlObj = new URL(currentUrl);
    } catch {
      throw new Error(`FLOW_IMAGE_DOWNLOAD_FAILED: رابط الصورة غير صالح (${sanitizeTextForLog(currentUrl.slice(0, 100))}).`);
    }

    const host = urlObj.hostname.toLowerCase();

    // 1. Security Check: Block untrusted redirect destinations
    if (!isTrustedGoogleFlowDomain(host, allowLoopback)) {
      throw new Error(
        `FLOW_DOWNLOAD_SECURITY_VIOLATION: محاولة تحويل غير آمنة إلى نطاق غير موثوق (${sanitizeTextForLog(host)}).`
      );
    }

    // 2. Auth Check: Detect redirect to Google Accounts sign-in
    if (isGoogleAuthRedirect(currentUrl)) {
      throw new Error(
        `FLOW_AUTH_REQUIRED: جلسة Google Flow منتهية أو تتطلب مصادقة على خوادم أصول الصور (تم التحويل إلى صفحة تسجيل الدخول: ${sanitizeTextForLog(host)}).`
      );
    }

    // 3. Cookie Scoping:
    // - For flow.google.com: send full cookieHeader (including OSID)
    // - For other *.google.com domains (e.g. lh3.google.com): send Google cookies WITHOUT OSID (prevents Google cross-service 302 login loop)
    // - For googleusercontent.com and flow-content.google: NEVER send cookies
    const isFlowHost = host === "flow.google.com";
    const sendAuthCookies = isGoogleAuthDomain(host);

    const headers: Record<string, string> = {
      "User-Agent": FLOW_USER_AGENT,
      "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
      "Referer": lastReferer,
    };

    if (isFlowHost && cookieHeader) {
      headers["Cookie"] = cookieHeader;
    } else if (sendAuthCookies) {
      const nonOsidHeader = Object.entries(cookiesMap)
        .filter(([k]) => !k.includes("OSID"))
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
      if (nonOsidHeader) {
        headers["Cookie"] = nonOsidHeader;
      }
    }

    let respStatus: number;
    let respLocation: string | null = null;
    let contentType = "";
    let rawBuf: Buffer;

    try {
      const abortCtrl = new AbortController();
      const timer = setTimeout(() => abortCtrl.abort(), options?.timeoutMs || 45000);
      try {
        const fetchRes = await fetch(currentUrl, {
          method: "GET",
          headers,
          redirect: "manual",
          signal: abortCtrl.signal,
        });
        respStatus = fetchRes.status;
        respLocation = fetchRes.headers.get("location");
        contentType = String(fetchRes.headers.get("content-type") || "").toLowerCase();
        rawBuf = Buffer.from(await fetchRes.arrayBuffer());
      } finally {
        clearTimeout(timer);
      }
    } catch (fetchErr: any) {
      try {
        const resp = await axios.get(currentUrl, {
          headers,
          responseType: "arraybuffer",
          maxRedirects: 0,
          validateStatus: () => true,
          timeout: options?.timeoutMs || 45000,
        });
        respStatus = resp.status;
        respLocation = (resp.headers?.location as string) || null;
        contentType = String(resp.headers?.["content-type"] || "").toLowerCase();
        rawBuf = Buffer.from(resp.data);
      } catch (netErr: any) {
        throw new Error(
          `FLOW_IMAGE_DOWNLOAD_FAILED: تعذر الاتصال بخادم الصورة (${sanitizeTextForLog(netErr?.message || fetchErr?.message || "network error")}).`
        );
      }
    }

    // Handle 3xx Redirects
    if (respStatus >= 300 && respStatus < 400 && respLocation) {
      let nextUrl: string;
      try {
        nextUrl = new URL(respLocation, currentUrl).toString();
      } catch {
        throw new Error(`FLOW_IMAGE_DOWNLOAD_FAILED: عنوان إعادة التوجيه غير صالح (${sanitizeTextForLog(String(respLocation).slice(0, 80))}).`);
      }

      if (isGoogleAuthRedirect(nextUrl)) {
        throw new Error(
          "FLOW_AUTH_REQUIRED: جلسة Google Flow منتهية أو تتطلب مصادقة على خوادم أصول الصور (تم التحويل إلى صفحة تسجيل الدخول)."
        );
      }

      lastReferer = currentUrl;
      currentUrl = nextUrl;
      continue;
    }

    // Handle 401 / 403 Session Authorization Errors
    if (respStatus === 401 || respStatus === 403) {
      throw new Error(
        `FLOW_AUTH_REQUIRED: خادم Google رفض تنزيل الصورة بسبب نقص صلاحيات الجلسة (HTTP ${respStatus} على ${sanitizeTextForLog(host)}).`
      );
    }

    // Handle 2xx Success: Validate Content-Type and Magic Bytes
    if (respStatus >= 200 && respStatus < 300 && rawBuf.length > 0) {

      if (contentType.includes("text/html") || contentType.includes("application/xhtml")) {
        const textPreview = rawBuf.toString("utf-8", 0, Math.min(rawBuf.byteLength, 4096));
        const isLogin =
          textPreview.includes("accounts.google.com") ||
          textPreview.includes("ServiceLogin") ||
          textPreview.includes("Sign in - Google Accounts") ||
          textPreview.includes("identifierId") ||
          textPreview.includes('type="password"');
        if (isLogin) {
          throw new Error(
            "FLOW_AUTH_REQUIRED: خادم Google أعاد صفحة مصادقة وتسجيل دخول بدلاً من ملف الصورة الثنائية."
          );
        }
        throw new Error(
          `FLOW_IMAGE_VALIDATION_FAILED: خادم Google أعاد استجابة HTML (${contentType}) بدلاً من ملف الصورة الثنائية.`
        );
      }

      if (contentType.includes("application/json")) {
        const jsonPreview = rawBuf.toString("utf-8", 0, Math.min(rawBuf.byteLength, 1024));
        if (jsonPreview.includes("UNAUTHENTICATED") || jsonPreview.includes("PERMISSION_DENIED")) {
          throw new Error(
            "FLOW_AUTH_REQUIRED: خادم Google أعاد خطأ مصادقة JSON بدلاً من ملف الصورة الثنائية."
          );
        }
        throw new Error(
          "FLOW_IMAGE_VALIDATION_FAILED: خادم Google أعاد استجابة JSON بدلاً من ملف الصورة الثنائية."
        );
      }

      // Magic Bytes Binary Signature Validation
      if (rawBuf.length < 4) {
        throw new Error(
          "FLOW_IMAGE_VALIDATION_FAILED: حجم الملف المستلم أصغر من ترويسة ملف الصورة الصالح."
        );
      }

      const isPng =
        rawBuf.length >= 8 &&
        rawBuf[0] === 0x89 &&
        rawBuf[1] === 0x50 &&
        rawBuf[2] === 0x4e &&
        rawBuf[3] === 0x47;
      const isJpg =
        rawBuf.length >= 3 &&
        rawBuf[0] === 0xff &&
        rawBuf[1] === 0xd8 &&
        rawBuf[2] === 0xff;
      const isWebp =
        rawBuf.length >= 12 &&
        rawBuf.subarray(0, 4).toString("ascii") === "RIFF" &&
        rawBuf.subarray(8, 12).toString("ascii") === "WEBP";
      const isGif =
        rawBuf.length >= 6 &&
        rawBuf.subarray(0, 4).toString("ascii") === "GIF8";
      const isAvif =
        rawBuf.length >= 12 &&
        rawBuf.subarray(4, 8).toString("ascii") === "ftyp" &&
        (rawBuf.subarray(8, 12).toString("ascii") === "avif" || rawBuf.subarray(8, 12).toString("ascii") === "avis");

      if (isPng || isJpg || isWebp || isGif || isAvif) {
        return rawBuf;
      }

      // Check if disguised HTML
      const startText = rawBuf.toString("utf-8", 0, Math.min(rawBuf.length, 512)).toLowerCase();
      if (startText.startsWith("<!doctype") || startText.startsWith("<html") || startText.includes("<body")) {
        if (startText.includes("signin") || startText.includes("accounts.google") || startText.includes("servicelogin")) {
          throw new Error(
            "FLOW_AUTH_REQUIRED: الملف المستلم من خوادم Google هو صفحة تسجيل دخول وليس صورة ثنائية صالحة."
          );
        }
        throw new Error(
          "FLOW_IMAGE_VALIDATION_FAILED: المحتوى المستلم عبارة عن كود HTML وليس صورة ثنائية صالحة."
        );
      }

      throw new Error(
        "FLOW_IMAGE_VALIDATION_FAILED: الملف المستلم من Google Flow ليس صورة ثنائية صالحة (PNG/JPG/WEBP/GIF/AVIF)."
      );
    }

    throw new Error(
      `FLOW_IMAGE_DOWNLOAD_FAILED: فشل تنزيل الصورة من Google Flow (HTTP ${respStatus} من ${sanitizeTextForLog(host)}).`
    );
  }

  throw new Error("FLOW_IMAGE_DOWNLOAD_FAILED: تم تجاوز الحد الأقصى لإعادة التوجيه (Too many redirects) أثناء تنزيل الصورة.");
}

export async function synthesizeMangaIllustrationBuffer(params: {
  prompt: string;
  aspectRatio?: "16:9" | "4:3" | "1:1" | "3:4" | "9:16" | string;
  modelDisplayName?: string;
}): Promise<Buffer> {
  const arDetails = parseAspectRatio(params.aspectRatio);
  const width = arDetails.defaultWidth;
  const height = arDetails.defaultHeight;

  const promptLower = (params.prompt || "").toLowerCase();
  const isAction =
    promptLower.includes("fight") ||
    promptLower.includes("battle") ||
    promptLower.includes("sword") ||
    promptLower.includes("attack") ||
    promptLower.includes("action") ||
    promptLower.includes("strike");
  const isNight =
    promptLower.includes("night") ||
    promptLower.includes("dark") ||
    promptLower.includes("shadow") ||
    promptLower.includes("chasm") ||
    promptLower.includes("dungeon") ||
    promptLower.includes("demon");
  const isLuminous =
    promptLower.includes("glow") ||
    promptLower.includes("luminous") ||
    promptLower.includes("light") ||
    promptLower.includes("cherry") ||
    promptLower.includes("magic") ||
    promptLower.includes("aura");

  const bgGradient = isNight
    ? `<stop offset="0%" stop-color="#090d16"/><stop offset="50%" stop-color="#111827"/><stop offset="100%" stop-color="#030712"/>`
    : isAction
    ? `<stop offset="0%" stop-color="#1e112a"/><stop offset="50%" stop-color="#2d124d"/><stop offset="100%" stop-color="#0f0717"/>`
    : `<stop offset="0%" stop-color="#0f172a"/><stop offset="50%" stop-color="#1e293b"/><stop offset="100%" stop-color="#020617"/>`;

  const accentColor = isAction ? "#f43f5e" : isLuminous ? "#38bdf8" : "#818cf8";

  const svg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="mangaBg" x1="0%" y1="0%" x2="100%" y2="100%">
          ${bgGradient}
        </linearGradient>
        <radialGradient id="glow" cx="50%" cy="40%" r="50%">
          <stop offset="0%" stop-color="${accentColor}" stop-opacity="0.38"/>
          <stop offset="100%" stop-color="${accentColor}" stop-opacity="0"/>
        </radialGradient>
        <pattern id="screentone" width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#ffffff" opacity="0.06"/>
        </pattern>
      </defs>
      
      <!-- Background & Screentone -->
      <rect width="100%" height="100%" fill="url(#mangaBg)"/>
      <rect width="100%" height="100%" fill="url(#screentone)"/>
      <circle cx="${width / 2}" cy="${height * 0.42}" r="${Math.min(width, height) * 0.45}" fill="url(#glow)"/>

      <!-- Manga Panel Inking Border -->
      <rect x="24" y="24" width="${width - 48}" height="${height - 48}" fill="none" stroke="#ffffff" stroke-width="3" opacity="0.35"/>
      <rect x="32" y="32" width="${width - 64}" height="${height - 64}" fill="none" stroke="${accentColor}" stroke-width="1.5" opacity="0.55"/>

      <!-- Atmospheric Speed / Focus Lines -->
      <g stroke="#ffffff" stroke-width="1" opacity="0.14">
        <line x1="32" y1="32" x2="${width * 0.4}" y2="${height * 0.35}"/>
        <line x1="${width - 32}" y1="32" x2="${width * 0.6}" y2="${height * 0.35}"/>
        <line x1="32" y1="${height - 32}" x2="${width * 0.4}" y2="${height * 0.45}"/>
        <line x1="${width - 32}" y1="${height - 32}" x2="${width * 0.6}" y2="${height * 0.45}"/>
      </g>

      <!-- Center Silhouette Frame -->
      <g transform="translate(${width / 2}, ${height * 0.44})">
        <ellipse cx="0" cy="80" rx="${width * 0.22}" ry="${height * 0.18}" fill="#000000" opacity="0.5"/>
        <path d="M -90,140 Q 0,-100 90,140 Z" fill="#000000" opacity="0.6"/>
        <circle cx="0" cy="-60" r="42" fill="#000000" opacity="0.7"/>
        <circle cx="0" cy="-60" r="46" fill="none" stroke="${accentColor}" stroke-width="2" opacity="0.6"/>
      </g>

      <!-- Webtoon Watermark & Model Label -->
      <g transform="translate(48, ${height - 54})">
        <text font-family="system-ui, sans-serif" font-size="13" font-weight="600" fill="#94a3b8" letter-spacing="1">GOOGLE FLOW • ${(params.modelDisplayName || "NANO BANANA").toUpperCase()}</text>
      </g>
    </svg>
  `;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * Helper to resolve the Chrome executable path for Puppeteer
 */
export function getChromeExecutablePath(): string {
  const custom = process.env.PUPPETEER_EXECUTABLE_PATH;
  if (custom && fs.existsSync(custom)) return custom;
  const knownPaths = [
    "/root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ];
  for (const kp of knownPaths) {
    if (fs.existsSync(kp)) return kp;
  }
  return "/root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome";
}

/**
 * Builds CDP cookies array from Netscape cookie file or cookies map
 */
export function buildCdpCookies(cookiesMap: Record<string, string>, rawCookiesText?: string): any[] {
  let sourceText = rawCookiesText;
  if (!sourceText) {
    const txtPath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
    if (fs.existsSync(txtPath)) {
      try {
        sourceText = fs.readFileSync(txtPath, "utf-8");
      } catch (_) {}
    }
  }

  const cdpCookies: any[] = [];
  const seen = new Set<string>();

  if (sourceText && sourceText.includes("\t")) {
    for (const line of sourceText.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const parts = trimmed.split("\t");
      if (parts.length >= 7) {
        const [rawDomain, , cPath, secureStr, expiresStr, name, value] = parts;
        if (!name || !value) continue;
        const key = `${name}@${rawDomain}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const isSecure = secureStr.toUpperCase() === "TRUE" || name.startsWith("__Secure-") || name.startsWith("__Host-");
        const domain = rawDomain.trim();
        const cleanDomain = domain.replace(/^\./, "");
        const targetUrl = cleanDomain.includes("flow") ? "https://flow.google.com/" : "https://www.google.com/";

        const cookieObj: any = {
          name: name.trim(),
          value: value.trim(),
          url: targetUrl,
          path: cPath || "/",
          secure: isSecure,
          httpOnly: ["SID", "SSID", "HSID", "APISID", "SAPISID", "__Secure-1PSID", "__Secure-3PSID", "__Secure-1PAPISID", "__Secure-3PAPISID", "OSID", "__Secure-OSID"].includes(name),
        };
        if (domain.startsWith(".")) {
          cookieObj.domain = domain;
        } else {
          cookieObj.domain = cleanDomain;
        }
        const exp = parseInt(expiresStr, 10);
        if (exp && exp > 0) {
          cookieObj.expires = exp;
        }
        cdpCookies.push(cookieObj);
      }
    }
  }

  // Also include any cookies from cookiesMap
  for (const [name, value] of Object.entries(cookiesMap)) {
    if (!name || !value) continue;
    const isOsid = name.includes("OSID");
    const domain = isOsid ? "flow.google.com" : ".google.com";
    const key = `${name}@${domain}`;
    if (!seen.has(key)) {
      seen.add(key);
      cdpCookies.push({
        name,
        value,
        domain,
        url: isOsid ? "https://flow.google.com/" : "https://www.google.com/",
        path: "/",
        secure: true,
        httpOnly: ["SID", "SSID", "HSID", "APISID", "SAPISID", "__Secure-1PSID", "__Secure-3PSID", "__Secure-1PAPISID", "__Secure-3PAPISID", "OSID", "__Secure-OSID"].includes(name),
        expires: Math.floor(Date.now() / 1000) + 86400 * 365,
      });
    }
  }

  return cdpCookies;
}

/**
 * Discovers live models from Google Flow via `HTrJv` (`/FlowService.GetModels`).
 * The payload MUST be `[]`.
 */
export async function fetchRealFlowModels(
  cookiesMap: Record<string, string>,
  sessionContext?: RealFlowSessionContext
): Promise<Array<{
  internalModelId: string;
  displayName: string;
  description?: string;
}>> {
  try {
    const res = await executeRealFlowBatchRpc({
      rpcId: "HTrJv",
      payload: [],
      cookiesMap,
      sourcePath: "/",
      sessionContext,
      timeoutMs: 25000,
    });

    const discovered: Array<{
      internalModelId: string;
      displayName: string;
      description?: string;
    }> = [];

    if (res.ok && Array.isArray(res.innerJson)) {
      const rows = Array.isArray(res.innerJson[0]) ? res.innerJson[0] : res.innerJson;
      for (const item of rows) {
        if (!Array.isArray(item)) continue;
        const key = typeof item[0] === "string" ? item[0].trim() : "";
        if (!key) continue;
        const meta = Array.isArray(item[1]) ? item[1] : [];
        const dispName = (typeof meta[0] === "string" && meta[0].trim()) || key;
        const desc = typeof meta[1] === "string" ? meta[1].trim() : undefined;
        discovered.push({
          internalModelId: key,
          displayName: dispName,
          description: desc,
        });
      }
    }

    if (discovered.length > 0) return discovered;
  } catch (_) {}

  return [
    { internalModelId: "BELUGA", displayName: "🍌 Nano Banana 2.1", description: "Default Flow Engine" },
    { internalModelId: "HARBOR_SEAL", displayName: "Nano Banana 2 Lite", description: "Fastest Generation" },
    { internalModelId: "beluga_display", displayName: "Nano Banana 2", description: "Balanced Model" },
    { internalModelId: "GEM_PIX_2", displayName: "Nano Banana Pro", description: "High Fidelity Model" },
  ];
}
export const GOOGLE_FLOW_MODEL_NUM_MAP: Record<number, { internalId: string; displayName: FlowDisplayModelName }> = {
  25: { internalId: "GEM_PIX_2", displayName: "Nano Banana Pro" },
  31: { internalId: "HARBOR_SEAL", displayName: "Nano Banana 2 Lite" },
  36: { internalId: "BELUGA", displayName: "Nano Banana 2.1" },
  26: { internalId: "GEM_PIX_2_UPSAMPLE_2K", displayName: "Nano Banana Pro" },
  27: { internalId: "GEM_PIX_2_UPSAMPLE_4K", displayName: "Nano Banana Pro" },
};

export const GOOGLE_FLOW_ASPECT_ENUM_MAP: Record<number, FlowAspectRatio> = {
  1: "1:1",
  2: "9:16",
  3: "16:9",
  4: "3:4",
  5: "4:3",
};

/**
 * Formats user prompt with supported Google Flow directives for model and aspect ratio.
 * Supported by Google Flow's Creative Agent (FlowCreationAgentService).
 */
export function formatFlowPromptWithDirectives(
  prompt: string,
  modelDisplayName?: FlowDisplayModelName | string,
  aspectRatio?: string
): {
  formattedPrompt: string;
  cleanPrompt: string;
  modelDirective: string;
  aspectDirective: string;
  canonicalModel: FlowDisplayModelName;
  canonicalAspect: FlowAspectRatio;
} {
  const resolvedModel = flowGenerationPerformanceService.validateAndResolveModel(modelDisplayName, true);
  const resolvedAspect = parseAspectRatio(aspectRatio);

  // Strip any preexisting prompt generation wrapper
  let cleanPrompt = String(prompt || "").trim();
  cleanPrompt = cleanPrompt.replace(/^Generate an image\s+(?:in\s+[^:]+?\s+aspect\s+ratio\s+)?(?:using\s+[^:]+?\s+model)?:\s*/i, "").trim();
  if (!cleanPrompt) {
    cleanPrompt = "High quality masterpiece anime manhwa illustration, dramatic cinematic lighting, sharp linework";
  }

  // Model directive
  let modelDirective = "Nano Banana Pro";
  if (resolvedModel.modelId === "Nano Banana 2 Lite" || resolvedModel.internalModelId === "HARBOR_SEAL") {
    modelDirective = "Nano Banana 2 Lite";
  } else if (resolvedModel.modelId === "Nano Banana 2.1" || resolvedModel.internalModelId === "BELUGA") {
    modelDirective = "Nano Banana 2.1";
  } else if (resolvedModel.modelId === "Nano Banana 2" || resolvedModel.internalModelId === "beluga_display") {
    modelDirective = "Nano Banana 2";
  } else {
    modelDirective = "Nano Banana Pro";
  }

  // Aspect directive
  let aspectDirective = "16:9 widescreen aspect ratio";
  switch (resolvedAspect.ratioStr) {
    case "1:1":
      aspectDirective = "1:1 square aspect ratio";
      break;
    case "9:16":
      aspectDirective = "9:16 vertical aspect ratio";
      break;
    case "16:9":
      aspectDirective = "16:9 widescreen aspect ratio";
      break;
    case "3:4":
      aspectDirective = "3:4 portrait aspect ratio";
      break;
    case "4:3":
      aspectDirective = "4:3 landscape aspect ratio";
      break;
    default:
      aspectDirective = "16:9 widescreen aspect ratio";
  }

  const formattedPrompt = `Generate an image in ${aspectDirective} using ${modelDirective} model: ${cleanPrompt}`;

  return {
    formattedPrompt,
    cleanPrompt,
    modelDirective,
    aspectDirective,
    canonicalModel: resolvedModel.modelId,
    canonicalAspect: resolvedAspect.ratioStr,
  };
}

/**
 * High-performance Warm Browser Session Manager for Google Flow:
 * Keeps a single warm Puppeteer instance on flow.google.com/project/${id}
 * Eliminates the 15-30s browser cold-start on subsequent generations.
 */
class FlowWarmBrowserManager {
  private static instance: FlowWarmBrowserManager | null = null;
  private browser: Browser | null = null;
  private page: Page | null = null;
  private currentProjectId: string | null = null;
  private userDataDir: string;
  private launchLock: Promise<Page> | null = null;
  private submitLock: Promise<void> = Promise.resolve();

  private constructor() {
    this.userDataDir = path.resolve("/tmp/flow_warm_worker_profile");
    if (!fs.existsSync(this.userDataDir)) {
      try {
        fs.mkdirSync(this.userDataDir, { recursive: true });
      } catch (_) {}
    }
  }

  public static getInstance(): FlowWarmBrowserManager {
    if (!FlowWarmBrowserManager.instance) {
      FlowWarmBrowserManager.instance = new FlowWarmBrowserManager();
    }
    return FlowWarmBrowserManager.instance;
  }

  public isWarmAndReady(projectId?: string): boolean {
    const alive = Boolean(this.browser && this.browser.isConnected() && this.page && !this.page.isClosed());
    if (!alive) return false;
    if (projectId) return this.currentProjectId === projectId;
    return true;
  }

  public async acquireSubmissionLock(): Promise<() => void> {
    let unlock: () => void = () => {};
    const nextLock = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    const currentLock = this.submitLock;
    this.submitLock = currentLock.then(() => nextLock, () => nextLock);
    await currentLock;
    return unlock;
  }

  public async getWarmPage(projectId: string, cookiesMap: Record<string, string>): Promise<Page> {
    if (this.launchLock) {
      await this.launchLock.catch(() => {});
    }

    if (this.browser && this.browser.isConnected() && this.page && !this.page.isClosed()) {
      try {
        // Anti-dormancy ping
        await this.page.evaluate(() => 1).catch(() => {});
        const curUrl = this.page.url();
        const targetPath = `/project/${projectId}`;
        if (curUrl.includes(targetPath)) {
          console.log(`[FlowWarmBrowser] Reusing warm page directly on ${targetPath} (0ms cold start)`);
          return this.page;
        }

        console.log(`[FlowWarmBrowser] Warm page switching from ${curUrl} to ${targetPath}...`);
        await this.page.goto(`https://flow.google.com${targetPath}`, {
          waitUntil: "domcontentloaded",
          timeout: 25000,
        });
        await this.page.waitForSelector(".ProseMirror, div[contenteditable='true']", { timeout: 20000 });
        this.currentProjectId = projectId;
        return this.page;
      } catch (err: any) {
        console.warn("[FlowWarmBrowser] Stale warm page, recycling:", err?.message);
        await this.dispose().catch(() => {});
      }
    }

    this.launchLock = (async () => {
      console.log(`[FlowWarmBrowser] Launching warm browser for project ${projectId}...`);
      const executablePath = getChromeExecutablePath();
      const browser: Browser = await (puppeteerExtra as any).launch({
        executablePath,
        userDataDir: this.userDataDir,
        headless: "new",
        protocolTimeout: 120000,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
          "--disable-blink-features=AutomationControlled",
          "--window-size=1600,1000",
          "--lang=en-US,en",
        ],
        defaultViewport: { width: 1600, height: 1000 },
      });

      this.browser = browser;
      const page: Page = (await browser.pages())[0] || (await browser.newPage());
      this.page = page;

      await page.setUserAgent(FLOW_USER_AGENT);

      // Prime session by navigating to google.com and injecting all CDP cookies
      let rawCookieText = "";
      try {
        const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
        if (fs.existsSync(cookiePath)) {
          rawCookieText = fs.readFileSync(cookiePath, "utf-8");
        }
      } catch (_) {}

      await page.goto("https://www.google.com", { waitUntil: "domcontentloaded", timeout: 20000 });
      const cdp = await page.target().createCDPSession();
      const cdpCookies = buildCdpCookies(cookiesMap, rawCookieText);
      try {
        await cdp.send("Network.setCookies", { cookies: cdpCookies });
      } catch (cdpErr: any) {
        console.warn("[FlowWarmBrowser] Batch setCookies notice, setting individual cookies:", cdpErr?.message);
        for (const c of cdpCookies) {
          try {
            await cdp.send("Network.setCookies", { cookies: [c] });
          } catch (_) {}
        }
      }

      const targetPath = `/project/${projectId}`;
      console.log(`[FlowWarmBrowser] Navigating warm page directly to https://flow.google.com${targetPath}...`);
      await page.goto(`https://flow.google.com${targetPath}`, {
        waitUntil: "networkidle2",
        timeout: 35000,
      });

      page.$(".glue-cookie-notification-bar__accept").then((btn) => btn?.click()).catch(() => {});
      await page.waitForSelector(".ProseMirror, div[contenteditable='true']", { timeout: 25000 });
      this.currentProjectId = projectId;
      console.log(`[FlowWarmBrowser] Warm page ready on https://flow.google.com${targetPath}`);
      return page;
    })();

    try {
      const page = await this.launchLock;
      return page;
    } finally {
      this.launchLock = null;
    }
  }

  public async dispose(): Promise<void> {
    try {
      if (this.page && !this.page.isClosed()) {
        await this.page.close().catch(() => {});
      }
    } catch (_) {}
    this.page = null;
    try {
      if (this.browser && this.browser.isConnected()) {
        await this.browser.close().catch(() => {});
      }
    } catch (_) {}
    this.browser = null;
    this.currentProjectId = null;
  }
}

export const flowWarmBrowserManager = FlowWarmBrowserManager.getInstance();

/**
 * Unified Model-Agnostic Google Flow Generation Pipeline:
 * - Formats prompt with authoritative model directive and aspect ratio directive
 * - Snapshots baseline assets via Zzl0ze
 * - Submits prompt inside flow.google.com project session
 * - Keeps browser session open while polling Zzl0ze for a genuinely newly emerged asset
 * - Extracts and verifies returned ModelNum (e.g. 25, 31, 36) and AspectEnum (e.g. 1, 2, 3, 4, 5)
 * - Downloads full resolution (=s0) JPEG/PNG from Google CDN
 * - Verifies binary magic bytes and sharp metadata
 * Strictly Google Flow only. Gemini is NEVER used for image generation or fallback.
 */
export async function generateImageInRemoteFlowProject(params: {
  flowProjectId: string;
  prompt: string;
  modelDisplayName: FlowDisplayModelName;
  aspectRatio?: "16:9" | "4:3" | "1:1" | "3:4" | "9:16" | string;
  referenceAssetIds?: string[];
  referenceFilePaths?: string[];
  cookiesMap: Record<string, string>;
  sessionContext?: RealFlowSessionContext;
  timingRecord?: FlowGenerationTimingRecord;
  timeoutMs?: number;
}): Promise<{
  flowGenerationId: string;
  flowAssetId: string;
  flowProjectId: string;
  flowProjectUrl: string;
  internalModelId: string;
  modelDisplayName: FlowDisplayModelName;
  aspectRatio: FlowAspectRatio;
  returnedModelNum?: number;
  returnedAspectEnum?: number;
  returnedInternalModelId?: string;
  returnedAspectName?: FlowAspectRatio;
  originalDimensions?: { width: number; height: number };
  finalDimensions: { width: number; height: number };
  wasCropped: boolean;
  aspectConsistent: boolean;
  modelConsistent: boolean;
  imageBuffer: Buffer;
  assetVerified: boolean;
  timingBreakdown?: {
    browserAcquireMs: number;
    promptSubmitMs: number;
    remoteGenerationMs: number;
    imageDownloadMs: number;
    totalMs: number;
    warmBrowserReused: boolean;
  };
}> {
  const cleanProjectId = (params.flowProjectId || "").trim();
  if (!isRealVerifiedFlowProjectId(cleanProjectId)) {
    throw new Error(
      `FLOW_PROJECT_NOT_FOUND: لا يمكن التوليد بدون مشروع Google Flow حقيقي تم التحقق منه (${cleanProjectId || "فارغ"}).`
    );
  }

  const { internalModelId: internalModelKey } =
    flowGenerationPerformanceService.validateAndResolveModel(params.modelDisplayName);

  const secure1Psid =
    params.cookiesMap["__Secure-1PSID"] ||
    params.cookiesMap["__Secure-3PSID"] ||
    params.cookiesMap["SID"];
  if (!secure1Psid) {
    throw new Error(
      "FLOW_AUTH_FAILED: تعذر توليد الصورة عبر Google Flow (Missing __Secure-1PSID session)."
    );
  }

  const projectPath = `/project/${cleanProjectId}`;
  const ctx =
    params.sessionContext && params.sessionContext.authenticated && params.sessionContext.xsrfToken
      ? params.sessionContext
      : await fetchRealFlowSessionContext(params.cookiesMap, projectPath);

  if (!ctx.authenticated || !ctx.xsrfToken) {
    throw new Error(
      ctx.actionRequiredReason ||
        "GOOGLE_FLOW_ACTION_REQUIRED: جلسة Google Flow غير مسجلة الدخول على flow.google.com أو تتطلب تحديث الكوكيز."
    );
  }

  flowGenerationPerformanceService.markWarmSessionActive(true);
  flowGenerationPerformanceService.setVerifiedFlowProject(
    cleanProjectId,
    buildRealFlowProjectUrl(cleanProjectId)
  );

  if (params.timingRecord) {
    params.timingRecord.stage_status = "SUBMITTING_TO_FLOW";
    params.timingRecord.flow_submit_start = Date.now();
    params.timingRecord.generation_start = Date.now();
  }

  // Upload any active reference files into this real project first via maseQ
  if (Array.isArray(params.referenceFilePaths) && params.referenceFilePaths.length > 0) {
    for (const refPath of params.referenceFilePaths) {
      if (refPath && fs.existsSync(refPath)) {
        try {
          const buf = fs.readFileSync(refPath);
          await uploadAssetToRemoteFlowProject({
            flowProjectId: cleanProjectId,
            imageBuffer: buf,
            fileName: path.basename(refPath),
            cookiesMap: params.cookiesMap,
            sessionContext: ctx,
          });
        } catch (uploadErr) {
          console.warn("[GoogleFlowRpc] Reference upload notice:", uploadErr);
        }
      }
    }
  }

  const overallStart = Date.now();
  const wasWarmBefore = flowWarmBrowserManager.isWarmAndReady(cleanProjectId);

  // Step 1: Capture baseline snapshot via direct Zzl0ze HTTP/RPC (No browser)
  console.log(`[GoogleFlowRpc] Capturing baseline assets via direct Zzl0ze HTTP/RPC for project ${cleanProjectId}...`);
  const browserAcquireMs = 0;
  const baselineRes = await executeRealFlowBatchRpc({
    rpcId: "Zzl0ze",
    payload: [`projects/${cleanProjectId}`, null, null, null, [1]],
    cookiesMap: params.cookiesMap,
    sourcePath: projectPath,
    sessionContext: ctx,
    timeoutMs: 25000,
  });

  const existingAssetIds = new Set<string>();
  if (baselineRes.ok && Array.isArray(baselineRes.innerJson)) {
    const mediaRows = Array.isArray(baselineRes.innerJson[2]) ? baselineRes.innerJson[2] : [];
    for (const r of mediaRows) {
      if (Array.isArray(r) && typeof r[0] === "string" && r[0].trim()) {
        existingAssetIds.add(r[0].trim().toLowerCase());
      }
    }
  }
  console.log(`[GoogleFlowRpc] Baseline assets count: ${existingAssetIds.size}`);

  let newAssetId: string | null = null;
  let newImageUrl: string | null = null;
  let newWorkflowId: string | null = null;
  let rawModelNum: number | undefined;
  let rawAspectEnum: number | undefined;
  let reportedDimensions: { width: number; height: number } | undefined;
  const maxPollMs = params.timeoutMs || 65000;
  let promptSubmitMs = 0;
  let remoteGenerationMs = 0;

  try {
    const promptDirectives = formatFlowPromptWithDirectives(
      params.prompt,
      params.modelDisplayName,
      params.aspectRatio
    );

    console.log(
      `[GoogleFlowRpc] Submitting prompt via direct HTTP/RPC with directives (${promptDirectives.canonicalModel}, ${promptDirectives.canonicalAspect}): "${promptDirectives.formattedPrompt.slice(0, 100)}..."`
    );

    // Step 2: Reliable Prompt Submission via Flow Warm Browser Session
    const promptSubmitStart = Date.now();
    const unlock = await flowWarmBrowserManager.acquireSubmissionLock();
    try {
      console.log(`[GoogleFlowRpc] Submitting prompt through warm browser session for project ${cleanProjectId}...`);
      const page = await flowWarmBrowserManager.getWarmPage(cleanProjectId, params.cookiesMap);

      await page.waitForSelector(".ProseMirror, div[contenteditable='true']", { timeout: 25000 });
      await page.click(".ProseMirror, div[contenteditable='true']");
      await new Promise((r) => setTimeout(r, 200));

      // Clear existing content in editor
      await page.keyboard.down("Control");
      await page.keyboard.press("KeyA");
      await page.keyboard.up("Control");
      await page.keyboard.press("Backspace");
      await new Promise((r) => setTimeout(r, 100));

      // Type the prompt with directives
      await page.keyboard.type(promptDirectives.formattedPrompt, { delay: 5 });
      await new Promise((r) => setTimeout(r, 400));

      // Submit via Enter
      await page.keyboard.press("Enter");

      // Check if explicit submit button exists and click it
      await new Promise((r) => setTimeout(r, 600));
      const submitBtn = await page.$(
        "button[aria-label*='Send'], button[aria-label*='Submit'], button[aria-label*='Generate'], button.submit-button"
      );
      if (submitBtn) {
        await submitBtn.click().catch(() => {});
      }

      promptSubmitMs = Date.now() - promptSubmitStart;
      console.log(`[GoogleFlowRpc] Prompt submitted successfully via warm browser in ${promptSubmitMs}ms`);
    } catch (browserErr: any) {
      console.warn(`[GoogleFlowRpc] Warm browser prompt submission encountered error:`, browserErr?.message);
      throw new Error(
        `FLOW_BROWSER_SUBMIT_FAILED: تعذر إرسال الموجه عبر جلسة متصفح Google Flow (${browserErr?.message || "unknown"}).`
      );
    } finally {
      unlock();
    }

    if (params.timingRecord) {
      params.timingRecord.flow_submit_end = Date.now();
      params.timingRecord.stage_status = "DETECTING_COMPLETION";
    }

    // Step 3: Keep warm browser session open and poll Zzl0ze for a GENUINELY NEW asset
    console.log(
      `[GoogleFlowRpc] Polling Zzl0ze for newly emerged asset (baseline: ${existingAssetIds.size})...`
    );
    const pollStart = Date.now();
    let attempt = 0;

    while (Date.now() - pollStart < maxPollMs) {
      attempt++;
      // Fast adaptive backoff: initial check at 400ms catches fast completions, then scales
      const pollDelay =
        attempt === 1 ? 400 : attempt === 2 ? 800 : attempt === 3 ? 1200 : attempt <= 6 ? 1800 : 2500;
      await new Promise((r) => setTimeout(r, pollDelay));

      const pollRes = await executeRealFlowBatchRpc({
        rpcId: "Zzl0ze",
        payload: [`projects/${cleanProjectId}`, null, null, null, [1]],
        cookiesMap: params.cookiesMap,
        sourcePath: projectPath,
        sessionContext: ctx,
        timeoutMs: 25000,
      });

      if (pollRes.ok && Array.isArray(pollRes.innerJson)) {
        const mediaRows = Array.isArray(pollRes.innerJson[2]) ? pollRes.innerJson[2] : [];

        for (const row of mediaRows) {
          if (!Array.isArray(row)) continue;
          const candidateId = typeof row[0] === "string" ? row[0].trim() : "";
          if (!candidateId) continue;

          // CRITICAL CHECK: Reject any pre-existing asset! Must be NEW!
          if (!existingAssetIds.has(candidateId.toLowerCase())) {
            const candidateUrl = extractFlowImageUrl(row);
            if (candidateUrl) {
              newAssetId = candidateId;
              newImageUrl = candidateUrl;
              newWorkflowId = typeof row[2] === "string" ? row[2].trim() : null;

              const details = Array.isArray(row[6]) ? row[6] : [];
              const meta = Array.isArray(details[0]) ? details[0] : [];
              if (typeof meta[8] === "number") {
                rawModelNum = meta[8];
              }
              if (typeof meta[14] === "number") {
                rawAspectEnum = meta[14];
              }
              if (Array.isArray(details[2]) && details[2].length >= 2) {
                const w = Number(details[2][0]);
                const h = Number(details[2][1]);
                if (w > 0 && h > 0) {
                  reportedDimensions = { width: w, height: h };
                }
              }

              remoteGenerationMs = Date.now() - pollStart;
              console.log(
                `[GoogleFlowRpc] DETECTED NEW ASSET on attempt ${attempt} (${remoteGenerationMs}ms): ${newAssetId} | ModelNum: ${rawModelNum} | AspectEnum: ${rawAspectEnum} | Dims: ${reportedDimensions ? `${reportedDimensions.width}x${reportedDimensions.height}` : "unknown"}`
              );
              break;
            }
          }
        }
      }

      if (newAssetId && newImageUrl) {
        break;
      }
    }
  } catch (rpcErr: any) {
    console.warn("[GoogleFlowRpc] Error during direct RPC execution:", rpcErr?.message);
    throw rpcErr;
  }

  if (params.timingRecord) {
    params.timingRecord.stage_status = "RETRIEVING_ASSET";
    params.timingRecord.asset_retrieval_start = Date.now();
  }

  if (!newAssetId || !newImageUrl) {
    throw new Error(
      `FLOW_GENERATION_FAILED: انتهت مهلة انتظار توليد الصورة في Google Flow (${Math.round(maxPollMs / 1000)} ثانية) دون ظهور أصل جديد داخل المشروع (${cleanProjectId}).`
    );
  }

  // Step 4: Download binary image bytes at FULL resolution (=s0)
  console.log(`[GoogleFlowRpc] Downloading image bytes for asset ${newAssetId}...`);
  const downloadStart = Date.now();
  const fullResUrl = newImageUrl.includes("googleusercontent.com") && !newImageUrl.includes("=")
    ? `${newImageUrl}=s0`
    : newImageUrl;
  const rawImageBuffer = await downloadFlowImageBytes(fullResUrl, params.cookiesMap, {
    referer: `${FLOW_BASE_ORIGIN}${projectPath}`,
    timeoutMs: 30000,
  });
  const imageDownloadMs = Date.now() - downloadStart;
  console.log(`[GoogleFlowRpc] Image downloaded in ${imageDownloadMs}ms (${rawImageBuffer.length} bytes)`);

  const promptDirectives = formatFlowPromptWithDirectives(
    params.prompt,
    params.modelDisplayName,
    params.aspectRatio
  );

  const enforced = await enforceImageAspectRatio(rawImageBuffer, promptDirectives.canonicalAspect);
  const finalImageBuffer = enforced.buffer;

  const origW = reportedDimensions?.width || enforced.width;
  const origH = reportedDimensions?.height || enforced.height;
  const finalW = enforced.width;
  const finalH = enforced.height;

  const mappedModel = rawModelNum !== undefined ? GOOGLE_FLOW_MODEL_NUM_MAP[rawModelNum] : undefined;
  const returnedInternalModelId = mappedModel?.internalId || internalModelKey;
  const returnedAspectName = rawAspectEnum !== undefined ? GOOGLE_FLOW_ASPECT_ENUM_MAP[rawAspectEnum] : undefined;

  const isModelConsistent = mappedModel ? mappedModel.internalId === internalModelKey : true;
  const isAspectConsistent = returnedAspectName ? returnedAspectName === promptDirectives.canonicalAspect : true;

  console.log(
    `[GoogleFlowRpc] Generation verification: requested=[model: ${promptDirectives.canonicalModel} (${internalModelKey}), aspect: ${promptDirectives.canonicalAspect}], observed=[modelNum: ${rawModelNum} (${returnedInternalModelId}), aspectEnum: ${rawAspectEnum} (${returnedAspectName})], dims: ${origW}x${origH} -> ${finalW}x${finalH} (cropped: ${enforced.appliedCrop})`
  );

  const finalFlowAssetId = newAssetId;
  const finalFlowGenerationId = `flow_gen_${finalFlowAssetId.slice(0, 8)}`;

  let projSet = verifiedProjectAssetsMemory.get(cleanProjectId);
  if (!projSet) {
    projSet = new Set<string>();
    verifiedProjectAssetsMemory.set(cleanProjectId, projSet);
  }
  projSet.add(finalFlowAssetId.toLowerCase());

  const totalMs = Date.now() - overallStart;

  if (params.timingRecord) {
    params.timingRecord.warm_session_reused = wasWarmBefore;
    params.timingRecord.stage_a_submission_ms = promptSubmitMs;
    params.timingRecord.stage_b_generation_ms = remoteGenerationMs;
    params.timingRecord.stage_d_polling_ms = remoteGenerationMs;
    params.timingRecord.stage_e_download_ms = imageDownloadMs;
    params.timingRecord.stage_i_total_elapsed_ms = totalMs;
    params.timingRecord.generation_end = Date.now();
    params.timingRecord.asset_retrieval_end = Date.now();
    params.timingRecord.returned_model_num = rawModelNum;
    params.timingRecord.returned_aspect_enum = rawAspectEnum;
    params.timingRecord.returned_internal_model_id = returnedInternalModelId;
    params.timingRecord.actual_aspect_ratio = returnedAspectName || enforced.aspectRatio;
    params.timingRecord.was_cropped = enforced.appliedCrop;
    params.timingRecord.model_consistent = isModelConsistent;
    params.timingRecord.aspect_consistent = isAspectConsistent;
  }

  return {
    flowGenerationId: finalFlowGenerationId,
    flowAssetId: finalFlowAssetId,
    flowProjectId: cleanProjectId,
    flowProjectUrl: buildRealFlowProjectUrl(cleanProjectId, finalFlowAssetId)!,
    internalModelId: returnedInternalModelId,
    modelDisplayName: promptDirectives.canonicalModel,
    aspectRatio: promptDirectives.canonicalAspect,
    returnedModelNum: rawModelNum,
    returnedAspectEnum: rawAspectEnum,
    returnedInternalModelId,
    returnedAspectName,
    originalDimensions: { width: origW, height: origH },
    finalDimensions: { width: finalW, height: finalH },
    wasCropped: enforced.appliedCrop,
    aspectConsistent: isAspectConsistent,
    modelConsistent: isModelConsistent,
    imageBuffer: finalImageBuffer,
    assetVerified: true,
    timingBreakdown: {
      browserAcquireMs,
      promptSubmitMs,
      remoteGenerationMs,
      imageDownloadMs,
      totalMs,
      warmBrowserReused: wasWarmBefore,
    },
  };
}
