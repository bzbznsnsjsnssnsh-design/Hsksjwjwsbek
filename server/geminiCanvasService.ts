import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFile, execFileSync, execSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import puppeteer, { type Browser, type Frame, type Page } from "puppeteer";

export const LEGACY_GEMINI_CANVAS_SHARE_URL =
  "https://gemini.google.com/share/792165fbdab09c3f5edf66ca51054918?skid=e4ae2800-f413-47b6-8378-8ef35013dc0b";
export const DEFAULT_GEMINI_CANVAS_SHARE_URL =
  "https://aistudio.google.com/apps/bundled/proactive_co_creator?original_referer=https:%2F%2Faistudio.google.com&showPreview=true&fullscreenApplet=true";

export function isAiStudioToolUrl(url: string): boolean {
  try {
    return new URL(url).hostname.toLowerCase() === "aistudio.google.com";
  } catch {
    return false;
  }
}

export const GEMINI_CANVAS_MODEL = "gemini-3.1-flash-image";
// Proactive Co-Creator (AI Studio) returns 4 images per Generate click.
export const GEMINI_CANVAS_BATCH_SIZE = 4;
export const GEMINI_CANVAS_BATCH_COST_USD = 0.268;
export const GEMINI_CANVAS_UNIT_COST_USD = GEMINI_CANVAS_BATCH_COST_USD / GEMINI_CANVAS_BATCH_SIZE;

export interface AspectRatioOption {
  id: string;
  label: string;
  cssRatio: string;
}

export const GEMINI_CANVAS_ASPECT_RATIOS: AspectRatioOption[] = [
  { id: "1:1", label: "مربع", cssRatio: "1 / 1" },
  { id: "16:9", label: "عريض", cssRatio: "16 / 9" },
  { id: "9:16", label: "ستوري", cssRatio: "9 / 16" },
  { id: "4:3", label: "أفقي", cssRatio: "4 / 3" },
  { id: "3:4", label: "عمودي", cssRatio: "3 / 4" },
];

export interface ToolOption {
  id: string;
  label: string;
}

// Settings exposed by the AI Studio tool itself (resolution select + "Model Settings" popover).
export const GEMINI_CANVAS_RESOLUTIONS: ToolOption[] = [
  { id: "512px", label: "512px (سريع)" },
  { id: "1K", label: "1K (قياسية)" },
  { id: "2K", label: "2K (عالية)" },
  { id: "4K", label: "4K (أعلى جودة)" },
];
export const GEMINI_CANVAS_TOOL_MODELS: ToolOption[] = [
  { id: "Nano Banana", label: "Nano Banana" },
  { id: "Nano Banana 2", label: "Nano Banana 2" },
  { id: "Nano Banana Pro", label: "Nano Banana Pro" },
  { id: "Imagen 4", label: "Imagen 4" },
];
export const GEMINI_CANVAS_PROACTIVENESS: ToolOption[] = [
  { id: "Low", label: "منخفضة (التزام صارم بالوصف)" },
  { id: "Medium", label: "متوسطة (متوازنة)" },
  { id: "High", label: "عالية (حرية إبداعية)" },
];
export const GEMINI_CANVAS_DEFAULT_RESOLUTION = "1K";
export const GEMINI_CANVAS_DEFAULT_TOOL_MODEL = "Nano Banana";
export const GEMINI_CANVAS_DEFAULT_PROACTIVENESS = "Low";

function pickOption(list: ToolOption[], value: unknown, fallback: string): string {
  return list.find((o) => o.id === value)?.id || fallback;
}

export function normalizeToolOptions(input: { resolution?: unknown; toolModel?: unknown; proactiveness?: unknown }): {
  resolution: string;
  toolModel: string;
  proactiveness: string;
} {
  return {
    resolution: pickOption(GEMINI_CANVAS_RESOLUTIONS, input.resolution, GEMINI_CANVAS_DEFAULT_RESOLUTION),
    toolModel: pickOption(GEMINI_CANVAS_TOOL_MODELS, input.toolModel, GEMINI_CANVAS_DEFAULT_TOOL_MODEL),
    proactiveness: pickOption(GEMINI_CANVAS_PROACTIVENESS, input.proactiveness, GEMINI_CANVAS_DEFAULT_PROACTIVENESS),
  };
}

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

export interface GeminiCanvasJobSlot {
  slotIndex: number; // 1..6
  status: "queued" | "generating" | "completed" | "failed";
  imageUrl?: string;
  historyItemId?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  error?: string;
}

export const PUBLIC_TOOL_UNAVAILABLE_MESSAGE =
  "هذه الأداة غير متاحة حالياً. يُرجى التواصل مع صاحب الموقع ليقوم بتفعيل المتطلبات اللازمة لتشغيل الأداة حتى تتمكن من استخدامها.";

export interface GeminiCanvasJob {
  id: string;
  status: "starting" | "loading_tool" | "uploading_refs" | "generating" | "completed" | "partial" | "failed";
  statusMessage: string;
  prompt: string;
  aspectRatio: string;
  resolution?: string;
  toolModel?: string;
  proactiveness?: string;
  model: string;
  referenceCount: number;
  shareUrl: string;
  slots: GeminiCanvasJobSlot[];
  completedCount: number;
  failedCount: number;
  costUsd: number;
  error?: string;
  /** 1-based place in the public waiting line; undefined once the job is running. */
  queuePosition?: number;
  /** Set when the job failed because the owner's Gemini cookies are missing, expired or not working. */
  unavailable?: boolean;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface ReferenceImageInput {
  name?: string;
  dataUrl?: string;
  imageUrl?: string;
}

export interface PublicScopeImagePayload {
  jobId: string;
  slotIndex: number;
  prompt: string;
  aspectRatio: string;
  buffer: Buffer;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  referenceCount: number;
}

export interface PublicScopeOptions {
  shareTokenHash: string;
  visitorId: string;
  onResolveLocalRef: (imageUrl: string) => string | null;
  onImageSaved: (payload: PublicScopeImagePayload) => { imageUrl: string; historyItemId: string };
}

const DATA_DIR = process.env.APP_DATA_DIR
  ? path.resolve(process.env.APP_DATA_DIR)
  : path.resolve(process.cwd(), "data");
const CONFIG_FILE = path.resolve(DATA_DIR, "gemini_canvas_config.json");
const HISTORY_FILE = path.resolve(DATA_DIR, "gemini_canvas_history.json");
const IMAGES_DIR = path.resolve(process.cwd(), "public", "manga_storage", "gemini_canvas_images");
// Where cookies are written. Never under public/: that folder is served over HTTP.
const COOKIE_PATHS = [
  path.resolve(DATA_DIR, "gemini_cookies.txt"),
  path.resolve(process.cwd(), "data", "gemini_cookies.txt"),
  path.resolve(process.cwd(), "gemini_cookies.txt"),
];

// Every place a cookie copy may exist (including older versions that wrote to public/).
const ALL_COOKIE_PATHS = Array.from(
  new Set([...COOKIE_PATHS, path.resolve(process.cwd(), "public", "gemini_cookies.txt")])
);

export function clearSavedGeminiCookies(): number {
  let removed = 0;
  for (const p of ALL_COOKIE_PATHS) {
    try {
      if (fs.existsSync(p)) {
        fs.rmSync(p, { force: true });
        removed += 1;
      }
    } catch {
      // ignore: a path we cannot remove is reported by the status check afterwards
    }
  }
  return removed;
}

const activeJobs = new Map<string, GeminiCanvasJob>();

function ensureDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(IMAGES_DIR)) {
    fs.mkdirSync(IMAGES_DIR, { recursive: true });
  }
}

export function validateShareUrl(rawUrl: string): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) {
    throw new Error("رابط أداة Gemini Canvas فارغ.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("صيغة رابط أداة Gemini Canvas غير صالحة.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("يجب أن يبدأ رابط أداة Gemini Canvas بـ https://");
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "gemini.google.com" && !host.endsWith(".google.com")) {
    throw new Error("يجب أن يكون الرابط تابعاً لنطاق Google / Gemini الرسمي.");
  }
  return parsed.toString();
}

export function getCanvasConfig(): GeminiCanvasConfig {
  ensureDirectories();
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
      return {
        shareUrl:
          !parsed.shareUrl || parsed.shareUrl === LEGACY_GEMINI_CANVAS_SHARE_URL
            ? DEFAULT_GEMINI_CANVAS_SHARE_URL
            : parsed.shareUrl,
        updatedAt: parsed.updatedAt || new Date().toISOString(),
        lastLoginCheck: parsed.lastLoginCheck || null,
      };
    }
  } catch {
    // Fall back to default
  }
  return {
    shareUrl: DEFAULT_GEMINI_CANVAS_SHARE_URL,
    updatedAt: new Date().toISOString(),
    lastLoginCheck: null,
  };
}

export function saveSyncedGeminiCookies(rawCookies: string): {
  savedPaths: string[];
  cookieCount: number;
} {
  ensureDirectories();
  const trimmed = (rawCookies || "").trim();
  if (!trimmed) {
    throw new Error("محتوى الكوكيز فارغ.");
  }
  const parsed = parseNetscapeCookies(trimmed);
  if (parsed.length === 0) {
    throw new Error("لم يتم العثور على كوكيز صالحة. يرجى استخدام صيغة Netscape أو Header.");
  }
  for (const targetPath of COOKIE_PATHS) {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(targetPath, trimmed, "utf-8");
  }
  return {
    savedPaths: COOKIE_PATHS,
    cookieCount: parsed.length,
  };
}

export function readStoredGeminiCookiesRaw(): string {
  for (const p of COOKIE_PATHS) {
    try {
      if (fs.existsSync(p)) {
        const content = fs.readFileSync(p, "utf-8").trim();
        if (content) return content;
      }
    } catch {
      // Ignore read errors and check next path
    }
  }
  return "";
}

export function getCookiesSummary(rawCookies?: string): {
  configured: boolean;
  cookieCount: number;
  hasPrimaryAuth: boolean;
  updatedAt: string | null;
} {
  const raw = rawCookies?.trim() || readStoredGeminiCookiesRaw();
  if (!raw) {
    return {
      configured: false,
      cookieCount: 0,
      hasPrimaryAuth: false,
      updatedAt: null,
    };
  }
  const parsed = parseNetscapeCookies(raw);
  const names = new Set(parsed.map((c) => c.name));
  const hasPrimaryAuth =
    names.has("__Secure-1PSID") || names.has("SID") || names.has("__Secure-3PSID");

  let updatedAt: string | null = null;
  try {
    if (fs.existsSync(COOKIE_PATHS[0])) {
      updatedAt = fs.statSync(COOKIE_PATHS[0]).mtime.toISOString();
    }
  } catch {
    updatedAt = null;
  }

  return {
    configured: parsed.length > 0,
    cookieCount: parsed.length,
    hasPrimaryAuth,
    updatedAt,
  };
}

export function saveCanvasConfig(input: {
  shareUrl?: string;
  cookies?: string;
  lastLoginCheck?: GeminiCanvasConfig["lastLoginCheck"];
}): GeminiCanvasConfig {
  ensureDirectories();
  const current = getCanvasConfig();
  const next: GeminiCanvasConfig = {
    shareUrl: input.shareUrl !== undefined ? validateShareUrl(input.shareUrl) : current.shareUrl,
    updatedAt: new Date().toISOString(),
    lastLoginCheck: input.lastLoginCheck !== undefined ? input.lastLoginCheck : current.lastLoginCheck,
  };
  if (input.cookies && input.cookies.trim()) {
    saveSyncedGeminiCookies(input.cookies);
  }
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), "utf-8");
  return next;
}

interface PuppeteerCookieInput {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "Strict" | "Lax" | "None";
}

function parseNetscapeCookies(raw: string): PuppeteerCookieInput[] {
  const trimmed = (raw || "").trim();
  if (!trimmed) return [];

  // Handle JSON array format if pasted directly
  if (trimmed.startsWith("[")) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) {
        return arr
          .filter((item) => item && item.name && item.value !== undefined)
          .map((item) => {
            const name = String(item.name);
            const value = String(item.value);
            const domain = String(item.domain || ".google.com");
            const expiresRaw = Number(item.expirationDate ?? item.expires);
            return {
              name,
              value,
              domain,
              path: String(item.path || "/"),
              secure: Boolean(item.secure || name.startsWith("__Secure-") || name.startsWith("__Host-")),
              httpOnly: Boolean(item.httpOnly),
              ...(Number.isFinite(expiresRaw) && expiresRaw > 0 ? { expires: Math.floor(expiresRaw) } : {}),
            };
          });
      }
    } catch {
      // Fall through to Netscape / Header parsing
    }
  }

  const cookies: PuppeteerCookieInput[] = [];
  const lines = trimmed.split(/\r?\n/);

  for (const line of lines) {
    const clean = line.trim();
    if (!clean) continue;
    if (clean.startsWith("#") && !clean.startsWith("#HttpOnly_")) continue;

    const httpOnly = clean.startsWith("#HttpOnly_");
    const effective = httpOnly ? clean.slice("#HttpOnly_".length) : clean;
    const parts = effective.split("\t");

    if (parts.length >= 7) {
      const domain = parts[0].trim();
      const cookiePath = parts[2].trim() || "/";
      const secureFlag = parts[3].trim().toUpperCase() === "TRUE";
      const expiryRaw = Number(parts[4].trim());
      const name = parts[5].trim();
      const value = parts.slice(6).join("\t").trim();
      if (!name || !value) continue;

      const cookie: PuppeteerCookieInput = {
        name,
        value,
        domain: domain || ".google.com",
        path: cookiePath,
        secure: secureFlag || name.startsWith("__Secure-") || name.startsWith("__Host-"),
        httpOnly,
      };
      if (Number.isFinite(expiryRaw) && expiryRaw > 0) {
        cookie.expires = Math.floor(expiryRaw);
      }
      if (name === "SEARCH_SAMESITE") {
        cookie.sameSite = "Lax";
      }
      cookies.push(cookie);
    }
  }

  // Fallback for raw "name=value; name2=value2" Cookie header string
  if (cookies.length === 0 && trimmed.includes("=")) {
    const pairs = trimmed.split(";");
    for (const pair of pairs) {
      const idx = pair.indexOf("=");
      if (idx <= 0) continue;
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      if (!name || !value) continue;
      cookies.push({
        name,
        value,
        domain: ".google.com",
        path: "/",
        secure: name.startsWith("__Secure-") || name.startsWith("__Host-") || name.includes("PSID"),
      });
    }
  }

  return cookies;
}

function findBinaryRecursive(dir: string, targets: string[], maxDepth = 4): string | null {
  if (maxDepth < 0 || !fs.existsSync(dir)) return null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && targets.includes(entry.name)) {
      return full;
    }
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findBinaryRecursive(path.join(dir, entry.name), targets, maxDepth - 1);
    if (found) return found;
  }
  return null;
}

const ON_DEMAND_CHROME_CACHE_DIR = path.join(os.tmpdir(), "puppeteer_cache");
const ON_DEMAND_PLAYWRIGHT_CACHE_DIR = path.join(os.tmpdir(), "ms-playwright");
const ON_DEMAND_SPARTICUZ_DIR = path.join(os.tmpdir(), "sparticuz_chromium");

type ChromiumLaunchConfig = {
  executablePath: string;
  headless: boolean | "shell";
  extraArgs?: string[];
  isSparticuz?: boolean;
};

let cachedChromiumConfig: ChromiumLaunchConfig | null = null;
let chromiumInstallPromise: Promise<ChromiumLaunchConfig> | null = null;

function isMissingSharedLibError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || "");
  return (
    msg.includes("error while loading shared libraries") ||
    msg.includes("cannot open shared object file") ||
    msg.includes("Code: 127") ||
    msg.includes("libglib-2.0.so") ||
    msg.includes("libnss3.so") ||
    msg.includes("libnspr4.so") ||
    msg.includes("libgbm.so")
  );
}

function hasMissingSharedLibs(binaryPath: string): boolean {
  try {
    const out = execFileSync("ldd", [binaryPath], {
      encoding: "utf8",
      timeout: 4000,
      env: process.env,
    });
    return out.includes("=> not found");
  } catch {
    return false;
  }
}

function buildConfigForBinary(binaryPath: string): ChromiumLaunchConfig {
  return {
    executablePath: binaryPath,
    headless: binaryPath.includes("headless-shell") ? "shell" : true,
  };
}

function findChromiumLaunchConfig(): ChromiumLaunchConfig | null {
  if (cachedChromiumConfig && fs.existsSync(cachedChromiumConfig.executablePath)) {
    return cachedChromiumConfig;
  }

  const envCandidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    process.env.CHROMIUM_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  ];
  for (const envPath of envCandidates) {
    if (envPath && fs.existsSync(envPath)) {
      cachedChromiumConfig = buildConfigForBinary(envPath);
      return cachedChromiumConfig;
    }
  }

  const knownPaths = [
    "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
  ];
  for (const kp of knownPaths) {
    if (fs.existsSync(kp)) {
      cachedChromiumConfig = buildConfigForBinary(kp);
      return cachedChromiumConfig;
    }
  }

  try {
    const defaultExec = puppeteer.executablePath();
    if (defaultExec && fs.existsSync(defaultExec)) {
      cachedChromiumConfig = buildConfigForBinary(defaultExec);
      return cachedChromiumConfig;
    }
  } catch {
    // Ignore default resolution error
  }

  try {
    const whichOut = execSync(
      "command -v chrome-headless-shell chromium chromium-browser google-chrome google-chrome-stable 2>/dev/null || true",
      { encoding: "utf8", timeout: 3000 }
    )
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && fs.existsSync(line));
    if (whichOut) {
      cachedChromiumConfig = buildConfigForBinary(whichOut);
      return cachedChromiumConfig;
    }
  } catch {
    // Ignore PATH lookup errors
  }

  const scanRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.env.PUPPETEER_CACHE_DIR,
    ON_DEMAND_CHROME_CACHE_DIR,
    ON_DEMAND_PLAYWRIGHT_CACHE_DIR,
    path.join(os.homedir(), ".cache", "puppeteer"),
    path.join(os.homedir(), ".cache", "ms-playwright"),
    "/ms-playwright",
    "/root/.cache/puppeteer",
    "/root/.cache/ms-playwright",
    "/home",
    "/usr/bin",
    "/usr/local/bin",
    "/opt",
  ].filter((p): p is string => Boolean(p && fs.existsSync(p)));

  const uniqueRoots = Array.from(new Set(scanRoots));
  for (const root of uniqueRoots) {
    const maxDepth = root === "/home" ? 4 : 4;
    const foundShell = findBinaryRecursive(root, ["chrome-headless-shell"], maxDepth);
    if (foundShell) {
      cachedChromiumConfig = { executablePath: foundShell, headless: "shell" };
      return cachedChromiumConfig;
    }
    const foundChrome = findBinaryRecursive(
      root,
      ["chrome", "chromium", "chromium-browser", "google-chrome", "google-chrome-stable"],
      maxDepth
    );
    if (foundChrome) {
      cachedChromiumConfig = { executablePath: foundChrome, headless: true };
      return cachedChromiumConfig;
    }
  }

  return null;
}

function runCommandAsync(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { env, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (stderr || stdout || err.message || "").toString().slice(-600);
          return reject(new Error(`${err.message}${detail ? `\n${detail}` : ""}`));
        }
        resolve({ stdout: String(stdout || ""), stderr: String(stderr || "") });
      }
    );
  });
}

function getTargetChromiumMajorVersion(): string | null {
  try {
    const revPath = path.resolve(
      process.cwd(),
      "node_modules",
      "puppeteer-core",
      "lib",
      "esm",
      "puppeteer",
      "revisions.js"
    );
    if (!fs.existsSync(revPath)) return null;
    const content = fs.readFileSync(revPath, "utf8");
    const match =
      content.match(/'chrome-headless-shell'\s*:\s*'(\d+)\./) ||
      content.match(/chrome\s*:\s*'(\d+)\./);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function getInstalledSparticuzMajorVersion(pkgDir: string): string | null {
  try {
    const pkgJsonPath = path.join(pkgDir, "package.json");
    if (!fs.existsSync(pkgJsonPath)) return null;
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
    const match = String(pkg?.version || "").match(/^(\d+)\./);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function resolvePackageEntryFile(pkgDir: string): string {
  const pkgJsonPath = path.join(pkgDir, "package.json");
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
      const exportDot = pkg?.exports?.["."];
      const candidates: Array<unknown> = [
        typeof exportDot === "string" ? exportDot : null,
        exportDot?.import,
        exportDot?.import?.default,
        exportDot?.default,
        exportDot?.default?.default,
        pkg?.module,
        pkg?.main,
      ];
      for (const candidate of candidates) {
        if (typeof candidate === "string") {
          const resolved = path.resolve(pkgDir, candidate);
          if (fs.existsSync(resolved)) return resolved;
        }
      }
    } catch {
      // Fall through to standard candidate paths
    }
  }

  for (const rel of [
    "build/esm/index.mjs",
    "build/index.js",
    "build/esm/index.js",
    "build/cjs/index.cjs",
    "index.js",
  ]) {
    const candidate = path.join(pkgDir, rel);
    if (fs.existsSync(candidate)) return candidate;
  }
  return pkgDir;
}

async function importSparticuzModule(pkgDir: string): Promise<any> {
  const entryFile = resolvePackageEntryFile(pkgDir);
  try {
    return await import(pathToFileURL(entryFile).href);
  } catch (esmErr: any) {
    try {
      const req = createRequire(import.meta.url);
      return req(entryFile);
    } catch (cjsErr: any) {
      throw new Error(
        `فشل استيراد @sparticuz/chromium (${entryFile}): ESM=${esmErr?.message || esmErr} | CJS=${cjsErr?.message || cjsErr}`
      );
    }
  }
}

async function loadInstalledSparticuz(expectedMajor?: string | null): Promise<{
  config: ChromiumLaunchConfig | null;
  error?: string;
}> {
  const pkgDir = path.join(ON_DEMAND_SPARTICUZ_DIR, "node_modules", "@sparticuz", "chromium");
  if (!fs.existsSync(pkgDir)) {
    return { config: null };
  }
  if (expectedMajor) {
    const installedMajor = getInstalledSparticuzMajorVersion(pkgDir);
    if (installedMajor && installedMajor !== expectedMajor) {
      console.warn(
        `[GeminiCanvas] Cached @sparticuz/chromium major (${installedMajor}) mismatches puppeteer-core target (${expectedMajor}). Reinstalling...`
      );
      return { config: null };
    }
  }
  try {
    const mod = await importSparticuzModule(pkgDir);
    const sparticuz = mod?.default || mod;
    if (typeof sparticuz?.executablePath !== "function") {
      const keys = mod && typeof mod === "object" ? Object.keys(mod).join(",") : typeof mod;
      return {
        config: null,
        error: `الوحدة @sparticuz/chromium لا تحتوي على دالة executablePath (keys: ${keys || "none"}).`,
      };
    }

    // Disable WebGL/SwiftShader to reduce memory usage and avoid renderer crashes on Cloud Run
    try {
      if ("setGraphicsMode" in sparticuz) {
        sparticuz.setGraphicsMode = false;
      }
    } catch {
      // Ignore if getter/setter differs across versions
    }

    const binDir = path.join(pkgDir, "bin");
    const execPath: string = fs.existsSync(binDir)
      ? await sparticuz.executablePath(binDir)
      : await sparticuz.executablePath();

    if (!execPath || !fs.existsSync(execPath)) {
      return {
        config: null,
        error: `لم يُعثر على ملف Chromium بعد الاستخراج: ${execPath || "(فارغ)"}.`,
      };
    }

    try {
      fs.chmodSync(execPath, 0o755);
    } catch {
      // Ignore chmod errors if filesystem already grants execute permission
    }

    const fontsDir = path.join(os.tmpdir(), "fonts");
    if (fs.existsSync(fontsDir) && !process.env.FONTCONFIG_PATH) {
      process.env.FONTCONFIG_PATH = fontsDir;
    }

    // On slim Linux images (e.g. Cloud Run), @sparticuz/chromium skips al2023.tar.br because it
    // only auto-detects AWS Lambda/Vercel. Extract its bundled libs (libnss3/libnspr4/libexpat) if missing.
    if (hasMissingSharedLibs(execPath)) {
      const al2023Archive = path.join(binDir, "al2023.tar.br");
      if (typeof mod?.inflate === "function" && fs.existsSync(al2023Archive)) {
        await mod.inflate(al2023Archive);
        const libDir = path.join(os.tmpdir(), "al2023", "lib");
        if (typeof mod?.setupLambdaEnvironment === "function") {
          mod.setupLambdaEnvironment(libDir);
        } else if (fs.existsSync(libDir)) {
          process.env.LD_LIBRARY_PATH = process.env.LD_LIBRARY_PATH
            ? `${libDir}:${process.env.LD_LIBRARY_PATH}`
            : libDir;
        }
      }
    }

    const rawArgs = Array.isArray(sparticuz.args) ? sparticuz.args : [];
    const headless: boolean | "shell" =
      typeof sparticuz.headless === "boolean" || sparticuz.headless === "shell"
        ? sparticuz.headless
        : "shell";

    const cfg: ChromiumLaunchConfig = {
      executablePath: execPath,
      headless,
      extraArgs: rawArgs,
      isSparticuz: true,
    };
    cachedChromiumConfig = cfg;
    return { config: cfg };
  } catch (err: any) {
    const detail = String(err?.message || err);
    console.warn("[GeminiCanvas] Failed loading cached @sparticuz/chromium:", detail);
    return { config: null, error: detail };
  }
}

async function installSparticuzChromium(): Promise<ChromiumLaunchConfig> {
  const targetMajor = getTargetChromiumMajorVersion();
  const cached = await loadInstalledSparticuz(targetMajor);
  if (cached.config) return cached.config;

  // Clear stale mismatched version and extracted binary if present
  const existingPkgDir = path.join(ON_DEMAND_SPARTICUZ_DIR, "node_modules", "@sparticuz", "chromium");
  if (fs.existsSync(existingPkgDir)) {
    const installedMajor = getInstalledSparticuzMajorVersion(existingPkgDir);
    if (targetMajor && installedMajor && installedMajor !== targetMajor) {
      fs.rmSync(ON_DEMAND_SPARTICUZ_DIR, { recursive: true, force: true });
      const extractedBin = path.join(os.tmpdir(), "chromium");
      if (fs.existsSync(extractedBin)) {
        fs.rmSync(extractedBin, { force: true });
      }
    }
  }

  const npmCacheDir = path.join(os.tmpdir(), "npm_cache");
  fs.mkdirSync(ON_DEMAND_SPARTICUZ_DIR, { recursive: true });
  fs.mkdirSync(npmCacheDir, { recursive: true });

  const pkgSpec = targetMajor ? `@sparticuz/chromium@${targetMajor}` : "@sparticuz/chromium";
  const installEnv = {
    ...process.env,
    TMPDIR: os.tmpdir(),
    npm_config_cache: npmCacheDir,
    npm_config_update_notifier: "false",
  };
  const installArgsFor = (spec: string) => [
    "install",
    "--no-save",
    "--no-audit",
    "--no-fund",
    "--no-package-lock",
    "--prefer-offline",
    "--loglevel=error",
    "--prefix",
    ON_DEMAND_SPARTICUZ_DIR,
    spec,
  ];

  console.log(
    `[GeminiCanvas] Installing version-matched serverless ${pkgSpec} into ${ON_DEMAND_SPARTICUZ_DIR}...`
  );
  try {
    await runCommandAsync("npm", installArgsFor(pkgSpec), installEnv, 55_000);
  } catch (pinnedErr: any) {
    if (!targetMajor) throw pinnedErr;
    console.warn(
      `[GeminiCanvas] Pinned ${pkgSpec} install failed (${pinnedErr?.message || pinnedErr}). Falling back to latest @sparticuz/chromium...`
    );
    await runCommandAsync("npm", installArgsFor("@sparticuz/chromium"), installEnv, 55_000);
  }

  const loaded = await loadInstalledSparticuz();
  if (!loaded.config) {
    throw new Error(
      loaded.error || "تم تثبيت @sparticuz/chromium لكن تعذّر تحميل الملف التنفيذي."
    );
  }
  console.log(`[GeminiCanvas] @sparticuz/chromium ready at: ${loaded.config.executablePath}`);
  return loaded.config;
}

async function tryInstallSystemDeps(): Promise<boolean> {
  const isRoot = typeof process.getuid === "function" ? process.getuid() === 0 : false;
  if (!isRoot) {
    console.warn("[GeminiCanvas] Skipping system deps install (non-root container).");
    return false;
  }

  const playwrightCli = path.resolve(process.cwd(), "node_modules", "playwright", "cli.js");
  if (fs.existsSync(playwrightCli)) {
    try {
      console.log("[GeminiCanvas] Attempting OS dependency install via playwright install-deps chromium...");
      await runCommandAsync(
        process.execPath,
        [playwrightCli, "install-deps", "chromium"],
        { ...process.env, DEBIAN_FRONTEND: "noninteractive" },
        45_000
      );
      return true;
    } catch (err: any) {
      console.warn("[GeminiCanvas] playwright install-deps failed:", err?.message || err);
    }
  }

  return false;
}

async function installChromiumOnDemand(preferServerless: boolean = false): Promise<ChromiumLaunchConfig> {
  const errors: string[] = [];

  if (!preferServerless) {
    const existing = findChromiumLaunchConfig();
    if (existing && !hasMissingSharedLibs(existing.executablePath)) {
      return existing;
    }
  }

  // Strategy 1 (Fastest & works without root on Cloud Run): @sparticuz/chromium ships self-contained Linux libs
  try {
    return await installSparticuzChromium();
  } catch (err: any) {
    errors.push(`@sparticuz/chromium: ${err?.message || err}`);
    console.warn("[GeminiCanvas] @sparticuz/chromium install failed:", err?.message || err);
  }

  // Strategy 2: Only if running as root on Debian/Ubuntu AND a Chromium binary is already downloaded
  const existingBinary = findChromiumLaunchConfig();
  if (existingBinary) {
    const depsInstalled = await tryInstallSystemDeps();
    if (depsInstalled) {
      cachedChromiumConfig = null;
      const scanned = findChromiumLaunchConfig();
      if (scanned && !hasMissingSharedLibs(scanned.executablePath)) {
        return scanned;
      }
      errors.push("تم محاولة تثبيت مكتبات النظام لكن لا تزال بعض المكتبات مفقودة.");
    }
  }

  throw new Error(
    `تعذّر تجهيز متصفح Chromium في بيئة الخادم خلال المهلة المحددة. التفاصيل: ${errors.join(" | ") || "تحقق من توفر الإنترنت والذاكرة على Cloud Run"}`
  );
}

async function ensureChromiumLaunchConfig(forceServerless: boolean = false): Promise<ChromiumLaunchConfig> {
  if (!forceServerless) {
    const existing = findChromiumLaunchConfig();
    if (existing && !hasMissingSharedLibs(existing.executablePath)) {
      return existing;
    }
    const cachedSparticuz = await loadInstalledSparticuz(getTargetChromiumMajorVersion());
    if (cachedSparticuz.config) {
      return cachedSparticuz.config;
    }
    if (existing) {
      console.warn(
        `[GeminiCanvas] Existing Chromium (${existing.executablePath}) is missing Linux shared libraries. Switching to @sparticuz/chromium...`
      );
      cachedChromiumConfig = null;
    }
  }

  if (!chromiumInstallPromise) {
    chromiumInstallPromise = installChromiumOnDemand(forceServerless).finally(() => {
      chromiumInstallPromise = null;
    });
  }
  return chromiumInstallPromise;
}

function isFrameDetachedError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || "");
  return (
    msg.includes("Navigating frame was detached") ||
    msg.includes("Frame was detached") ||
    msg.includes("detached Frame") ||
    msg.includes("Execution context was destroyed") ||
    msg.includes("Target closed") ||
    msg.includes("Session closed") ||
    msg.includes("Protocol error")
  );
}

function buildLaunchArgs(config: ChromiumLaunchConfig): string[] {
  const commonArgs = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-crash-reporter",
    "--no-first-run",
    "--no-zygote",
    "--disable-blink-features=AutomationControlled",
    "--window-size=1280,900",
    "--lang=ar",
  ];
  if (config.isSparticuz && Array.isArray(config.extraArgs) && config.extraArgs.length > 0) {
    // Strip --headless (controlled by Puppeteer option) and --single-process (known major cause of
    // "Navigating frame was detached" and renderer crashes on SPAs/cross-origin iframes in Chromium 148).
    const filteredExtraArgs = config.extraArgs.filter(
      (arg) => !arg.startsWith("--headless") && arg !== "--single-process"
    );
    return Array.from(new Set([...filteredExtraArgs, ...commonArgs]));
  }
  return Array.from(
    new Set([...commonArgs, "--disable-gpu", "--disable-software-rasterizer"])
  );
}

const browserDiagnostics = new WeakMap<Browser, string[]>();

async function launchBrowserWithConfig(config: ChromiumLaunchConfig): Promise<Browser> {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "gcanvas-chrome-"));
  const stderrLines: string[] = [];
  const browser = await puppeteer.launch({
    executablePath: config.executablePath,
    headless: config.headless,
    userDataDir: profileDir,
    defaultViewport: { width: 1280, height: 900 },
    protocolTimeout: 60_000,
    acceptInsecureCerts: true,
    pipe: false,
    args: buildLaunchArgs(config),
  });
  browserDiagnostics.set(browser, stderrLines);
  const proc = browser.process();
  proc?.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8").trim();
    if (!text) return;
    for (const line of text.split("\n")) {
      if (line.trim()) {
        stderrLines.push(line.trim());
        if (stderrLines.length > 12) stderrLines.shift();
      }
    }
  });
  browser.once("disconnected", () => {
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });
  return browser;
}

async function launchBrowser(): Promise<Browser> {
  const config = await ensureChromiumLaunchConfig(false);
  console.log(
    `[GeminiCanvas] Launching Chromium (${config.isSparticuz ? "sparticuz" : config.headless}): ${config.executablePath}`
  );
  try {
    return await launchBrowserWithConfig(config);
  } catch (err: any) {
    if (!config.isSparticuz && isMissingSharedLibError(err)) {
      console.warn(
        "[GeminiCanvas] Chromium failed due to missing Linux shared libraries (Code 127). Auto-switching to @sparticuz/chromium..."
      );
      cachedChromiumConfig = null;
      const serverlessConfig = await ensureChromiumLaunchConfig(true);
      console.log(
        `[GeminiCanvas] Retrying launch with ${serverlessConfig.isSparticuz ? "sparticuz" : serverlessConfig.headless}: ${serverlessConfig.executablePath}`
      );
      return await launchBrowserWithConfig(serverlessConfig);
    }
    throw err;
  }
}

async function prepareAuthenticatedPage(
  browser: Browser,
  cookiesRaw: string,
  options?: { forceNewPage?: boolean; includeAcceptLanguageHeader?: boolean }
): Promise<Page> {
  const parsedCookies = parseNetscapeCookies(cookiesRaw);
  if (parsedCookies.length === 0) {
    throw new Error("كوكيز Gemini غير متوفرة أو غير صالحة. يرجى إضافتها من صفحة الإعدادات.");
  }

  let page: Page | undefined;
  if (!options?.forceNewPage) {
    try {
      const existingPages = await browser.pages();
      page = existingPages.find((p) => !p.isClosed());
    } catch {
      page = undefined;
    }
  }
  if (!page) {
    page = await browser.newPage();
  }

  const targetMajor = getTargetChromiumMajorVersion() || "148";
  await page.setUserAgent(
    `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${targetMajor}.0.0.0 Safari/537.36`
  );
  if (options?.includeAcceptLanguageHeader !== false) {
    await page.setExtraHTTPHeaders({
      "Accept-Language": "ar,en-US;q=0.9,en;q=0.8",
    });
  }

  // Ensure each cookie applies cleanly on Google domains
  for (const cookie of parsedCookies) {
    try {
      await page.setCookie(cookie);
    } catch {
      // Skip malformed individual cookie without aborting session
    }
  }

  return page;
}

async function openAndNavigateWithRetry(
  browserRef: { current: Browser | null },
  cookiesRaw: string,
  url: string,
  timeoutMs: number
): Promise<Page> {
  if (!browserRef.current) {
    browserRef.current = await launchBrowser();
  }
  // Brief stabilization pause helps chrome-headless-shell avoid early frame detach in Cloud Run
  await new Promise((r) => setTimeout(r, 350));

  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      if (attempt === 3 || !browserRef.current?.connected) {
        if (browserRef.current) {
          await browserRef.current.close().catch(() => {});
        }
        browserRef.current = await launchBrowser();
        await new Promise((r) => setTimeout(r, 500));
      }

      const page = await prepareAuthenticatedPage(browserRef.current, cookiesRaw, {
        forceNewPage: attempt === 2,
        includeAcceptLanguageHeader: attempt === 1,
      });

      await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
      return page;
    } catch (err: any) {
      lastErr = err;
      if (!isFrameDetachedError(err) || attempt === 3) {
        const stderrTail = browserRef.current
          ? (browserDiagnostics.get(browserRef.current) || []).slice(-4).join(" | ")
          : "";
        const connected = browserRef.current ? browserRef.current.connected : false;
        const baseMsg = err?.message || String(err);
        if (stderrTail || !connected) {
          throw new Error(
            `${baseMsg}${!connected ? " (توقف المتصفح بشكل مفاجئ)" : ""}${stderrTail ? ` — ${stderrTail.slice(0, 260)}` : ""}`
          );
        }
        throw err;
      }
      console.warn(
        `[GeminiCanvas] Navigation attempt ${attempt} hit detached frame (${err?.message || err}). Retrying...`
      );
      await new Promise((r) => setTimeout(r, 700));
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error("تعذر فتح رابط الأداة داخل المتصفح.");
}

async function findToolIframe(page: Page, timeoutMs = 35_000): Promise<Frame> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const frames = page.frames();
    for (const frame of frames) {
      if (frame === page.mainFrame()) continue;
      const url = frame.url() || "";
      try {
        const looksLikeTool = await frame.evaluate(() => {
          const hasTextarea = Boolean(document.querySelector("textarea"));
          const bodyText = (document.body?.innerText || "").slice(0, 4000);
          const hasGenBtn = Array.from(document.querySelectorAll("button")).some((btn) =>
            (btn.textContent || "").includes("إنشاء")
          );
          return hasTextarea && (hasGenBtn || bodyText.includes("استوديو") || bodyText.includes("الأبعاد"));
        });
        if (looksLikeTool) {
          return frame;
        }
        if (url.includes("scf.usercontent.goog")) {
          const hasTextarea = await frame.$("textarea");
          if (hasTextarea) {
            return frame;
          }
        }
      } catch {
        // Frame may still be navigating or detached
      }
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error("تعذر العثور على واجهة أداة Gemini Canvas داخل الصفحة. تأكد من صلاحية الرابط والكوكيز.");
}

async function extractAccountStatus(page: Page): Promise<{
  loggedIn: boolean;
  email: string | null;
  hasSignInButton: boolean;
}> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await page.evaluate(() => {
        const bodyHtml = document.documentElement?.innerHTML || "";
        const emailMatch = bodyHtml.match(/[a-zA-Z0-9._%+-]+@gmail\.com/);
        const email = emailMatch ? emailMatch[0] : null;

        const buttonsAndLinks = Array.from(document.querySelectorAll("a, button"));
        const hasSignInButton = buttonsAndLinks.some((el) => {
          const txt = (el.textContent || "").trim().toLowerCase();
          const href = (el.getAttribute("href") || "").toLowerCase();
          return (
            txt === "sign in" ||
            txt === "تسجيل الدخول" ||
            (href.includes("accounts.google.com/servicelogin") && (txt.includes("sign in") || txt.includes("تسجيل")))
          );
        });

        const hasAccountAvatar = Boolean(
          document.querySelector('a[aria-label*="@gmail.com"], a[aria-label*="Google Account"], img[alt*="Google Account"]')
        );

        const loggedIn = Boolean((email || hasAccountAvatar) && !hasSignInButton);
        return { loggedIn, email, hasSignInButton };
      });
    } catch (err) {
      if (attempt === 2 || !isFrameDetachedError(err)) throw err;
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  throw new Error("تعذر قراءة حالة الحساب بعد تحميل الصفحة.");
}

export async function testCanvasLogin(options?: {
  cookies?: string;
  shareUrl?: string;
}): Promise<{
  success: boolean;
  loggedIn: boolean;
  email: string | null;
  iframeFound: boolean;
  shareUrl: string;
  hasSignInButton: boolean;
  message: string;
  checkedAt: string;
}> {
  const cfg = getCanvasConfig();
  const shareUrl = options?.shareUrl ? validateShareUrl(options.shareUrl) : cfg.shareUrl;
  const cookiesRaw = options?.cookies?.trim() || readStoredGeminiCookiesRaw();
  const checkedAt = new Date().toISOString();

  if (!cookiesRaw) {
    return {
      success: false,
      loggedIn: false,
      email: null,
      iframeFound: false,
      shareUrl,
      hasSignInButton: true,
      message: "لا توجد كوكيز Gemini محفوظة بعد. يرجى إضافتها من الإعدادات أولاً.",
      checkedAt,
    };
  }

  const browserRef: { current: Browser | null } = { current: null };
  const runCheck = async () => {
    const page = await openAndNavigateWithRetry(browserRef, cookiesRaw, shareUrl, 30_000);
    await new Promise((r) => setTimeout(r, 1200));

    const aiStudio = isAiStudioToolUrl(shareUrl);
    const onLoginPage = page.url().includes("accounts.google.com");
    const account = aiStudio
      ? { loggedIn: !onLoginPage, email: null as string | null, hasSignInButton: onLoginPage }
      : await extractAccountStatus(page);
    let iframeFound = false;
    try {
      if (aiStudio) {
        await findAiStudioToolFrame(page, 70_000, shareUrl);
      } else {
        await findToolIframe(page, 12_000);
      }
      iframeFound = true;
    } catch {
      iframeFound = false;
    }

    const ok = account.loggedIn && iframeFound;
    const message = ok
      ? `تم الاتصال بنجاح بحساب ${account.email || "Google"} وتم تحميل أداة Gemini Canvas.`
      : !account.loggedIn
        ? "كوكيز Gemini منتهية أو لم يتم تسجيل الدخول. يرجى تحديث الكوكيز في الإعدادات."
        : "تم تسجيل الدخول لكن تعذر تحميل إطار الأداة داخل الرابط.";

    saveCanvasConfig({
      lastLoginCheck: {
        ok,
        email: account.email,
        iframeFound,
        checkedAt,
        message,
      },
    });

    return {
      success: ok,
      loggedIn: account.loggedIn,
      email: account.email,
      iframeFound,
      shareUrl,
      hasSignInButton: account.hasSignInButton,
      message,
      checkedAt,
    };
  };

  try {
    let timeoutHandle: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(
        () => reject(new Error("انتهت مهلة فحص الاتصال بالأداة (90 ثانية). يرجى إعادة المحاولة.")),
        90_000
      );
    });
    try {
      return await Promise.race([runCheck(), timeoutPromise]);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  } catch (err: any) {
    const message = err?.message || "حدث خطأ أثناء التحقق من جلسة Gemini Canvas.";
    saveCanvasConfig({
      lastLoginCheck: {
        ok: false,
        email: null,
        iframeFound: false,
        checkedAt,
        message,
      },
    });
    return {
      success: false,
      loggedIn: false,
      email: null,
      iframeFound: false,
      shareUrl,
      hasSignInButton: false,
      message,
      checkedAt,
    };
  } finally {
    if (browserRef.current) {
      await browserRef.current.close().catch(() => {});
    }
  }
}

export function getCanvasHistory(): GeminiCanvasHistoryItem[] {
  ensureDirectories();
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      const data = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf-8"));
      if (Array.isArray(data)) {
        return data;
      }
    }
  } catch {
    // Return empty array on corrupt JSON
  }
  return [];
}

function saveCanvasHistory(items: GeminiCanvasHistoryItem[]): void {
  ensureDirectories();
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(items, null, 2), "utf-8");
}

function appendCanvasHistory(item: GeminiCanvasHistoryItem): void {
  const existing = getCanvasHistory();
  existing.unshift(item);
  saveCanvasHistory(existing);
}

export function deleteCanvasHistoryItem(id: string): boolean {
  const items = getCanvasHistory();
  const idx = items.findIndex((item) => item.id === id);
  if (idx === -1) return false;
  const [removed] = items.splice(idx, 1);
  saveCanvasHistory(items);

  if (removed?.fileName) {
    const safeName = path.basename(removed.fileName);
    const fullPath = path.resolve(IMAGES_DIR, safeName);
    if (fullPath.startsWith(IMAGES_DIR + path.sep) && fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
      } catch {
        // Ignore file delete errors
      }
    }
  }
  return true;
}

export function clearCanvasHistory(): number {
  const items = getCanvasHistory();
  let deletedFiles = 0;
  for (const item of items) {
    if (!item.fileName) continue;
    const safeName = path.basename(item.fileName);
    const fullPath = path.resolve(IMAGES_DIR, safeName);
    if (fullPath.startsWith(IMAGES_DIR + path.sep) && fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
        deletedFiles += 1;
      } catch {
        // Ignore individual delete failures
      }
    }
  }
  saveCanvasHistory([]);
  return deletedFiles;
}

export function getCanvasJob(jobId: string): GeminiCanvasJob | null {
  return activeJobs.get(jobId) || null;
}

export function listCanvasJobs(): GeminiCanvasJob[] {
  return Array.from(activeJobs.values())
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    .slice(0, 20);
}

function detectImageExtension(buf: Buffer, fallbackMime?: string): { ext: string; mimeType: string } {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: "jpg", mimeType: "image/jpeg" };
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return { ext: "png", mimeType: "image/png" };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", mimeType: "image/webp" };
  }
  if (fallbackMime === "image/png") return { ext: "png", mimeType: "image/png" };
  if (fallbackMime === "image/webp") return { ext: "webp", mimeType: "image/webp" };
  return { ext: "jpg", mimeType: "image/jpeg" };
}

function saveDataUrlImageToDisk(
  dataUrl: string,
  jobId: string,
  slotIndex: number
): { fileName: string; imageUrl: string; mimeType: string; sizeBytes: number } {
  ensureDirectories();
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
  if (!match) {
    throw new Error("صيغة بيانات الصورة المستلمة غير صالحة.");
  }
  const declaredMime = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length < 2048) {
    throw new Error("حجم الصورة المستلمة صغير جداً وغير صالح.");
  }
  const detected = detectImageExtension(buffer, declaredMime);
  const fileName = `canvas_${Date.now()}_${jobId}_s${slotIndex}.${detected.ext}`;
  const fullPath = path.resolve(IMAGES_DIR, fileName);
  fs.writeFileSync(fullPath, buffer);
  return {
    fileName,
    imageUrl: `/manga_storage/gemini_canvas_images/${fileName}`,
    mimeType: detected.mimeType,
    sizeBytes: buffer.length,
  };
}

function inferExtensionFromNameOrMime(fileName: string | undefined, mimeType: string, buf: Buffer): string {
  if (mimeType.startsWith("image/")) {
    return detectImageExtension(buf, mimeType).ext;
  }
  const origExt = fileName ? path.extname(fileName).replace(/^\./, "").toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  if (origExt && origExt.length <= 10) {
    return origExt;
  }
  const mimeMap: Record<string, string> = {
    "application/pdf": "pdf",
    "text/plain": "txt",
    "text/csv": "csv",
    "text/html": "html",
    "text/markdown": "md",
    "application/json": "json",
    "application/xml": "xml",
    "text/xml": "xml",
    "application/zip": "zip",
    "application/msword": "doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/vnd.ms-excel": "xls",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/vnd.ms-powerpoint": "ppt",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "video/mp4": "mp4",
  };
  return mimeMap[mimeType.toLowerCase()] || "bin";
}

function materializeReferenceImages(
  refs: ReferenceImageInput[],
  jobId: string,
  publicScope?: PublicScopeOptions
): {
  tempDir: string | null;
  filePaths: string[];
} {
  if (!refs || refs.length === 0) {
    return { tempDir: null, filePaths: [] };
  }
  const tempDir = path.join(os.tmpdir(), `gemini-canvas-refs-${jobId}`);
  fs.mkdirSync(tempDir, { recursive: true });
  const filePaths: string[] = [];

  refs.forEach((ref, index) => {
    try {
      let buffer: Buffer | null = null;
      let ext = "bin";

      if (ref.dataUrl && ref.dataUrl.startsWith("data:")) {
        const match = ref.dataUrl.match(/^data:([^;,]*)(?:;[^,]*)?;base64,(.*)$/s);
        if (match) {
          const mimeType = (match[1] || "application/octet-stream").toLowerCase();
          buffer = Buffer.from(match[2], "base64");
          ext = inferExtensionFromNameOrMime(ref.name, mimeType, buffer);
        }
      } else if (ref.imageUrl) {
        if (publicScope) {
          const resolvedPath = publicScope.onResolveLocalRef(ref.imageUrl);
          if (resolvedPath && fs.existsSync(resolvedPath)) {
            buffer = fs.readFileSync(resolvedPath);
            ext = detectImageExtension(buffer).ext;
          }
        } else if (ref.imageUrl.startsWith("/manga_storage/gemini_canvas_images/")) {
          const safeName = path.basename(ref.imageUrl);
          const diskPath = path.resolve(IMAGES_DIR, safeName);
          if (diskPath.startsWith(IMAGES_DIR + path.sep) && fs.existsSync(diskPath)) {
            buffer = fs.readFileSync(diskPath);
            ext = detectImageExtension(buffer).ext;
          }
        }
      }

      if (buffer && buffer.length > 0) {
        const rawBase = ref.name ? path.basename(ref.name, path.extname(ref.name)) : `ref_${index + 1}`;
        const baseName = rawBase.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40);
        const outPath = path.join(tempDir, `${index + 1}_${baseName || "file"}.${ext}`);
        fs.writeFileSync(outPath, buffer);
        filePaths.push(outPath);
      }
    } catch {
      // Skip invalid individual reference item
    }
  });

  return { tempDir, filePaths };
}

function makeImgSignature(src: string): string {
  const hash = crypto.createHash("sha1").update(src.slice(0, 4096)).digest("hex").slice(0, 16);
  return `${src.length}:${hash}`;
}

export function startCanvasGenerationJob(input: {
  prompt: string;
  aspectRatio?: string;
  resolution?: string;
  toolModel?: string;
  proactiveness?: string;
  referenceImages?: ReferenceImageInput[];
  cookies?: string;
  shareUrl?: string;
  publicScope?: PublicScopeOptions;
}): GeminiCanvasJob {
  const prompt = (input.prompt || "").trim();
  if (!prompt) {
    throw new Error("يرجى كتابة وصف الصورة (Prompt) أولاً.");
  }

  const validRatio = GEMINI_CANVAS_ASPECT_RATIOS.find((r) => r.id === input.aspectRatio)?.id || "1:1";
  const cfg = getCanvasConfig();
  const shareUrl = input.shareUrl ? validateShareUrl(input.shareUrl) : cfg.shareUrl;
  const cookiesRaw = input.cookies?.trim() || readStoredGeminiCookiesRaw();

  // The owner's browser sends its cookies with each request. Keep a server-side copy
  // so public share visitors (who send none) can generate too, even after a redeploy.
  if (!input.publicScope && input.cookies?.trim() && input.cookies.trim() !== readStoredGeminiCookiesRaw()) {
    try {
      saveSyncedGeminiCookies(input.cookies);
    } catch {
      // invalid cookies are reported by the generation flow itself
    }
  }

  if (!cookiesRaw) {
    throw new Error(
      input.publicScope
        ? PUBLIC_TOOL_UNAVAILABLE_MESSAGE
        : "لا توجد كوكيز Gemini محفوظة. يرجى إضافتها من صفحة الإعدادات أولاً."
    );
  }

  if (input.publicScope) {
    assertPublicQueueHasRoom();
  }

  const refs = Array.isArray(input.referenceImages) ? input.referenceImages : [];
  const jobId = crypto.randomBytes(8).toString("hex");
  const now = new Date().toISOString();

  const job: GeminiCanvasJob = {
    id: jobId,
    status: "starting",
    statusMessage: input.publicScope
      ? "جاري التحضير..."
      : "جاري تشغيل المتصفح الآمن وحقن جلسة Gemini...",
    prompt,
    aspectRatio: validRatio,
    ...normalizeToolOptions(input),
    model: GEMINI_CANVAS_MODEL,
    referenceCount: refs.length,
    shareUrl,
    slots: Array.from({ length: GEMINI_CANVAS_BATCH_SIZE }, (_, idx) => ({
      slotIndex: idx + 1,
      status: "queued",
    })),
    completedCount: 0,
    failedCount: 0,
    costUsd: GEMINI_CANVAS_BATCH_COST_USD,
    startedAt: now,
    updatedAt: now,
  };

  activeJobs.set(jobId, job);

  // Prune very old finished jobs to keep memory bounded
  if (activeJobs.size > 60) {
    const oldest = Array.from(activeJobs.values())
      .filter((j) => j.finishedAt)
      .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());
    if (oldest.length > 0) {
      activeJobs.delete(oldest[0].id);
    }
  }

  // Run generation asynchronously
  if (input.publicScope) {
    enqueuePublicJob(job, () => runCanvasGenerationJob(job, refs, cookiesRaw, input.publicScope));
  } else {
    void runCanvasGenerationJob(job, refs, cookiesRaw, input.publicScope);
  }

  return job;
}

// Public visitors share one Gemini account and one machine: each generation opens a headless
// browser, so only a few run at once and the rest wait in line (with their position shown)
// instead of failing.
const PUBLIC_MAX_CONCURRENT_JOBS = Math.max(1, Number(process.env.PUBLIC_MAX_CONCURRENT_JOBS) || 1);
const PUBLIC_MAX_QUEUE = Math.max(1, Number(process.env.PUBLIC_MAX_QUEUE) || 300);
let publicRunningJobs = 0;
const publicWaitingJobs: Array<{ job: GeminiCanvasJob; start: () => Promise<void> }> = [];

export function getPublicQueueState(): { running: number; waiting: number; maxQueue: number } {
  return { running: publicRunningJobs, waiting: publicWaitingJobs.length, maxQueue: PUBLIC_MAX_QUEUE };
}

function assertPublicQueueHasRoom(): void {
  if (publicWaitingJobs.length >= PUBLIC_MAX_QUEUE) {
    throw new Error(
      "الضغط على الأداة مرتفع جداً الآن والحد الأقصى لقائمة الانتظار ممتلئ. يرجى المحاولة بعد دقائق قليلة."
    );
  }
}

function refreshPublicQueuePositions(): void {
  publicWaitingJobs.forEach((entry, index) => {
    entry.job.queuePosition = index + 1;
    entry.job.updatedAt = new Date().toISOString();
  });
}

function pumpPublicQueue(): void {
  while (publicRunningJobs < PUBLIC_MAX_CONCURRENT_JOBS && publicWaitingJobs.length > 0) {
    const entry = publicWaitingJobs.shift()!;
    entry.job.queuePosition = undefined;
    publicRunningJobs += 1;
    entry.start()
      .catch(() => {})
      .finally(() => {
        publicRunningJobs -= 1;
        // Broken/expired cookies affect everyone: fail the whole line at once instead of
        // making each waiting visitor wait for a turn that cannot succeed.
        if (entry.job.unavailable) {
          const now = new Date().toISOString();
          for (const waiting of publicWaitingJobs.splice(0)) {
            waiting.job.unavailable = true;
            waiting.job.queuePosition = undefined;
            for (const slot of waiting.job.slots) {
              slot.status = "failed";
              slot.error = entry.job.error;
            }
            Object.assign(waiting.job, {
              status: "failed",
              failedCount: GEMINI_CANVAS_BATCH_SIZE,
              error: entry.job.error,
              statusMessage: entry.job.error || "",
              finishedAt: now,
              updatedAt: now,
            });
          }
        }
        pumpPublicQueue();
      });
  }
  refreshPublicQueuePositions();
}

function enqueuePublicJob(job: GeminiCanvasJob, start: () => Promise<void>): void {
  publicWaitingJobs.push({ job, start });
  pumpPublicQueue();
}

function updateJob(job: GeminiCanvasJob, patch: Partial<GeminiCanvasJob>): void {
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
}



// Sets a <select> inside the tool by the visible text of one of its options.
async function setToolSelect(
  frame: Frame,
  optionTextMatcher: { exact?: string; startsWith?: string }
): Promise<boolean> {
  return frame.evaluate((m: { exact?: string; startsWith?: string }) => {
    // No named inner helpers here: tsx/esbuild injects __name(), which does not exist in the page.
    for (const sel of Array.from(document.querySelectorAll("select")) as HTMLSelectElement[]) {
      const opt = Array.from(sel.options).find((o) => {
        const txt = (o.textContent || "").trim();
        if (m.exact !== undefined) return txt === m.exact || o.value === m.exact;
        if (m.startsWith !== undefined) return txt.startsWith(m.startsWith) || o.value.startsWith(m.startsWith);
        return false;
      });
      if (!opt) continue;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
      if (setter) setter.call(sel, opt.value);
      else sel.value = opt.value;
      sel.dispatchEvent(new Event("input", { bubbles: true }));
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    return false;
  }, optionTextMatcher);
}

async function applyAiStudioToolSettings(
  frame: Frame,
  page: Page,
  opts: { resolution?: string; toolModel?: string; proactiveness?: string }
): Promise<void> {
  if (opts.resolution) {
    await setToolSelect(frame, { exact: opts.resolution });
    await new Promise((r) => setTimeout(r, 200));
  }
  if (opts.toolModel || opts.proactiveness) {
    const opened = await frame.evaluate(() => {
      const btn = document.querySelector('button[aria-label="Model Settings"]') as HTMLButtonElement | null;
      if (!btn) return false;
      btn.click();
      return true;
    });
    if (opened) {
      await new Promise((r) => setTimeout(r, 600));
      if (opts.toolModel) await setToolSelect(frame, { exact: opts.toolModel });
      if (opts.proactiveness) await setToolSelect(frame, { startsWith: opts.proactiveness });
      await new Promise((r) => setTimeout(r, 300));
      await frame.evaluate(() => {
        const btn = document.querySelector('button[aria-label="Model Settings"]') as HTMLButtonElement | null;
        btn?.click();
      });
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

async function findAiStudioToolFrame(
  page: Page,
  timeoutMs = 45_000,
  targetUrl?: string
): Promise<Frame> {
  const deadline = Date.now() + timeoutMs;
  let redirectFixes = 0;
  let offTargetSince = 0;
  while (Date.now() < deadline) {
    if (page.url().includes("accounts.google.com")) {
      throw new Error("انتهت صلاحية كوكيز Gemini أو تم تسجيل الخروج. يرجى تحديث الكوكيز من الإعدادات.");
    }
    // On some servers AI Studio sends the first visit to the Apps home (/apps?source=showcase)
    // instead of the tool. Open the tool URL again (after a warm-up visit on the 2nd try).
    if (targetUrl && page.url().includes("aistudio.google.com") && !page.url().includes("proactive_co_creator")) {
      if (!offTargetSince) offTargetSince = Date.now();
      if (Date.now() - offTargetSince > 5_000 && redirectFixes < 3) {
        redirectFixes++;
        offTargetSince = 0;
        console.warn(`[GeminiCanvas] AI Studio redirected to ${page.url().slice(0, 100)}; reopening tool (try ${redirectFixes})`);
        try {
          if (redirectFixes === 2) {
            await page.goto("https://aistudio.google.com/apps", { waitUntil: "domcontentloaded", timeout: 20_000 });
            await new Promise((r) => setTimeout(r, 1500));
          }
          await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25_000 });
        } catch {
          // keep polling
        }
      }
    } else {
      offTargetSince = 0;
    }
    const frame = page.frames().find((f) => f !== page.mainFrame() && f.url().includes(".run.app"));
    if (frame) {
      try {
        const ready = await frame.evaluate(() => Boolean(document.querySelector("textarea")) || /Start Creating/i.test(document.body?.innerText || ""));
        if (ready) return frame;
      } catch {
        // frame still loading
      }
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  // Collect what the page actually shows so a failure on the server can be diagnosed from logs.
  let diag = "";
  try {
    const frameUrls = page.frames().map((f) => (f.url() || "").slice(0, 90));
    const bodyText = await page
      .evaluate(() => (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 240))
      .catch(() => "");
    diag = ` [url=${page.url().slice(0, 120)}; frames=${frameUrls.join(" , ")}; body=${bodyText}]`;
    console.warn(`[GeminiCanvas] AI Studio tool frame not found${diag}`);
  } catch {
    // ignore diagnostics errors
  }
  throw new Error(
    `تعذر العثور على واجهة أداة Gemini Canvas داخل الصفحة. تأكد من صلاحية الرابط والكوكيز.${diag}`
  );
}

async function dismissAiStudioWelcome(frame: Frame): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const state = await frame
      .evaluate(() => {
        const start = Array.from(document.querySelectorAll("button")).find((b) =>
          /start creating/i.test(b.textContent || "")
        ) as HTMLButtonElement | undefined;
        if (start) {
          start.click();
          return "clicked";
        }
        return document.querySelector("textarea") ? "ready" : "wait";
      })
      .catch(() => "wait");
    if (state === "clicked") {
      await new Promise((r) => setTimeout(r, 800));
      return;
    }
    if (state === "ready") return;
    await new Promise((r) => setTimeout(r, 400));
  }
}

async function runCanvasGenerationJob(
  job: GeminiCanvasJob,
  refs: ReferenceImageInput[],
  cookiesRaw: string,
  publicScope?: PublicScopeOptions
): Promise<void> {
  const browserRef: { current: Browser | null } = { current: null };
  let tempDir: string | null = null;

  try {
    const materialized = materializeReferenceImages(refs, job.id, publicScope);
    tempDir = materialized.tempDir;

    updateJob(job, {
      status: "loading_tool",
      statusMessage: publicScope
        ? "جاري التحضير..."
        : "جاري فتح أداة استوديو الإبداع الذكي داخل Gemini...",
    });

    const page = await openAndNavigateWithRetry(browserRef, cookiesRaw, job.shareUrl, 45_000);
    await new Promise((r) => setTimeout(r, 1500));

    const aiStudio = isAiStudioToolUrl(job.shareUrl);
    const account = aiStudio
      ? { loggedIn: !page.url().includes("accounts.google.com"), hasSignInButton: page.url().includes("accounts.google.com") }
      : await extractAccountStatus(page);
    if (account.hasSignInButton && !account.loggedIn) {
      job.unavailable = true;
      throw new Error("انتهت صلاحية كوكيز Gemini أو تم تسجيل الخروج. يرجى تحديث الكوكيز من الإعدادات.");
    }

    let frame: Awaited<ReturnType<typeof findToolIframe>>;
    try {
      if (aiStudio) {
        frame = await findAiStudioToolFrame(page, 75_000, job.shareUrl);
        await dismissAiStudioWelcome(frame);
      } else {
        frame = await findToolIframe(page, 40_000);
      }
    } catch (iframeErr) {
      job.unavailable = true;
      throw iframeErr;
    }

    // 1. Upload reference images using the tool's exact two-step flow:
    //    Step A: Stage files into #fileInput -> populates state.pendingFiles
    //    Step B: Click #confirmUploadBtn ("رفع الملفات المحددة") -> FileReader loads into state.referenceImages & #refPreviewGrid
    if (refs.length > 0 && materialized.filePaths.length === 0) {
      throw new Error("تعذر قراءة أو تجهيز الصور المرجعية المرسلة. يرجى إعادة رفعها والمحاولة مجدداً.");
    }

    if (materialized.filePaths.length > 0) {
      const expectedRefCount = materialized.filePaths.length;
      updateJob(job, {
        status: "uploading_refs",
        statusMessage: `جاري رفع ${expectedRefCount} صور مرجعية إلى الأداة وتأكيد إرفاقها...`,
      });

      if (aiStudio) {
        const baselineRefImgs = await frame.evaluate(
          () => Array.from(document.querySelectorAll("img")).filter((i) => i.naturalWidth > 0).length
        );
        const aiInput = await frame.$('input[type="file"]');
        if (!aiInput) {
          throw new Error("تعذر العثور على حقل رفع الصور المرجعية داخل الأداة.");
        }
        await aiInput.uploadFile(...materialized.filePaths);
        await frame.evaluate(() => {
          const input = document.querySelector('input[type="file"]') as HTMLInputElement | null;
          if (input && input.files && input.files.length > 0) {
            input.dispatchEvent(new Event("change", { bubbles: true }));
          }
        });
        const refDeadline = Date.now() + 20_000;
        let shown = 0;
        while (Date.now() < refDeadline) {
          shown = await frame.evaluate(
            () => Array.from(document.querySelectorAll("img")).filter((i) => i.complete && i.naturalWidth > 0).length
          );
          if (shown - baselineRefImgs >= expectedRefCount) break;
          await new Promise((r) => setTimeout(r, 300));
        }
        if (shown - baselineRefImgs < expectedRefCount) {
          throw new Error(
            `لم تصل كل الصور المرجعية إلى الأداة (${Math.max(0, shown - baselineRefImgs)}/${expectedRefCount}). يرجى المحاولة مرة أخرى.`
          );
        }
        await new Promise((r) => setTimeout(r, 400));
        console.log(`[GeminiCanvas:${job.id}] Attached ${expectedRefCount} reference image(s) inside AI Studio tool.`);
      } else {
        const fileInput = (await frame.$("#fileInput")) || (await frame.$('input[type="file"]'));
        if (!fileInput) {
          throw new Error("تعذر العثور على حقل رفع الصور المرجعية داخل الأداة.");
        }

        // Stage files into #fileInput
        await fileInput.uploadFile(...materialized.filePaths);

        // Explicitly dispatch change event in case headless shell doesn't fire it reliably
        await frame.evaluate(() => {
          const input = (document.getElementById("fileInput") || document.querySelector('input[type="file"]')) as HTMLInputElement | null;
          if (input && input.files && input.files.length > 0) {
            input.dispatchEvent(new Event("change", { bubbles: true }));
          }
        });

        // Wait until the tool stages pending files and shows #confirmUploadBtn
        const pendingDeadline = Date.now() + 8000;
        let stagedReady = false;
        while (Date.now() < pendingDeadline) {
          const stateInfo = await frame.evaluate(() => {
            const btn = (document.getElementById("confirmUploadBtn") ||
              Array.from(document.querySelectorAll("button")).find((b) =>
                (b.textContent || "").includes("رفع الملفات المحددة")
              )) as HTMLButtonElement | null;
            const pendingText = (document.getElementById("pendingFilesCount")?.textContent || "").trim();
            const pendingItems = document.querySelectorAll("#pendingFilesList li").length;
            return {
              hasBtn: Boolean(btn),
              pendingText,
              pendingItems,
            };
          });
          if (stateInfo.hasBtn && (stateInfo.pendingItems > 0 || stateInfo.pendingText.length > 0)) {
            stagedReady = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }

        // Click #confirmUploadBtn ("رفع الملفات المحددة") to move staged files into state.referenceImages
        if (stagedReady) {
          await frame.evaluate(() => {
            const btn = (document.getElementById("confirmUploadBtn") ||
              Array.from(document.querySelectorAll("button")).find((b) =>
                (b.textContent || "").includes("رفع الملفات المحددة")
              )) as HTMLButtonElement | null;
            if (btn) {
              btn.click();
            }
          });
        }

        // Wait until FileReader finishes loading all reference images into #refPreviewGrid / #refCountBadge
        const confirmDeadline = Date.now() + 20_000;
        let uploadedRefCount = 0;
        let lastBadgeText = "";
        while (Date.now() < confirmDeadline) {
          const refState = await frame.evaluate(() => {
            const imgs = document.querySelectorAll("#refPreviewGrid img").length;
            const badgeText = (document.getElementById("refCountBadge")?.textContent || "").trim();
            const match = badgeText.match(/\d+/);
            const badgeNum = match ? Number(match[0]) : 0;
            return { imgs, badgeText, badgeNum };
          });
          uploadedRefCount = Math.max(refState.imgs, refState.badgeNum);
          lastBadgeText = refState.badgeText;
          if (refState.imgs >= expectedRefCount || refState.badgeNum >= expectedRefCount) {
            break;
          }
          await new Promise((r) => setTimeout(r, 300));
        }

        if (uploadedRefCount < expectedRefCount) {
          throw new Error(
            `لم تصل كل الصور المرجعية إلى أداة Gemini Canvas (${uploadedRefCount}/${expectedRefCount}${lastBadgeText ? ` - ${lastBadgeText}` : ""}). يرجى المحاولة مرة أخرى.`
          );
        }

        // Give FileReader/DOM a brief moment to settle
        await new Promise((r) => setTimeout(r, 400));
        console.log(`[GeminiCanvas:${job.id}] Confirmed ${uploadedRefCount}/${expectedRefCount} reference image(s) attached inside tool (${lastBadgeText}).`);
    
      }
    }

    // 2. Select requested aspect ratio button inside the iframe
    const ratioMeta = GEMINI_CANVAS_ASPECT_RATIOS.find((r) => r.id === job.aspectRatio);
    if (aiStudio) {
      await frame.evaluate((ratioId: string) => {
        const sel = Array.from(document.querySelectorAll("select")).find((el) =>
          Array.from((el as HTMLSelectElement).options).some((o) => o.value === ratioId || (o.textContent || "").trim() === ratioId)
        ) as HTMLSelectElement | undefined;
        if (!sel) return;
        const opt = Array.from(sel.options).find((o) => o.value === ratioId || (o.textContent || "").trim() === ratioId);
        if (!opt) return;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
        if (setter) setter.call(sel, opt.value);
        else sel.value = opt.value;
        sel.dispatchEvent(new Event("input", { bubbles: true }));
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      }, job.aspectRatio);
      if (job.resolution || job.toolModel || job.proactiveness) {
        await applyAiStudioToolSettings(frame, page, {
          resolution: job.resolution,
          toolModel: job.toolModel,
          proactiveness: job.proactiveness,
        });
      }
    } else await frame.evaluate(
      (ratioId: string, ratioLabel: string) => {
        const exactBtn = document.querySelector(`.ratio-btn[data-ratio="${ratioId}"]`) as HTMLButtonElement | null;
        if (exactBtn) {
          exactBtn.click();
          return;
        }
        const buttons = Array.from(document.querySelectorAll("button"));
        const target =
          buttons.find((btn) => {
            const txt = (btn.textContent || "").replace(/\s+/g, " ").trim();
            return txt.includes(ratioId) && (!ratioLabel || txt.includes(ratioLabel));
          }) ||
          buttons.find((btn) => {
            const txt = (btn.textContent || "").replace(/\s+/g, " ").trim();
            const re = new RegExp(`(^|\\s)${ratioId.replace(":", "\\:")}(\\s|$)`);
            return re.test(txt);
          });
        if (target) {
          target.click();
        }
      },
      job.aspectRatio,
      ratioMeta?.label || ""
    );
    await new Promise((r) => setTimeout(r, 350));

    // 3. Fill prompt textarea using React native setter so state updates cleanly
    const filledPrompt = await frame.evaluate((promptText: string) => {
      const textarea = (document.getElementById("promptInput") || document.querySelector("textarea")) as HTMLTextAreaElement | null;
      if (!textarea) return false;
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value"
      )?.set;
      if (nativeSetter) {
        nativeSetter.call(textarea, promptText);
      } else {
        textarea.value = promptText;
      }
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      textarea.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, job.prompt);

    if (!filledPrompt) {
      throw new Error("تعذر العثور على مربع الوصف (Prompt) داخل أداة Gemini Canvas.");
    }
    await new Promise((r) => setTimeout(r, 350));

    // 4. Snapshot all existing images (including reference previews) BEFORE clicking generate
    const baselineImgs = await frame.evaluate(() => {
      return Array.from(document.querySelectorAll("img"))
        .map((img) => img.getAttribute("src") || "")
        .filter((src) => src.startsWith("data:image/"));
    });
    const seenSignatures = new Set(baselineImgs.map((src) => makeImgSignature(src)));
    const seenKeys = new Set(baselineImgs.map((src) => `${src.length}:${src.slice(0, 200)}`));

    // 5. Click the Generate 6 images button
    updateJob(job, {
      status: "generating",
      statusMessage: `تم إرسال الطلب إلى Gemini — جاري توليد ${GEMINI_CANVAS_BATCH_SIZE} صور...`,
      slots: job.slots.map((s) => ({ ...s, status: "generating" })),
    });

    const clickedGenerate = await frame.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const btn =
        buttons.find((b) => (b.textContent || "").trim() === "Generate") ||
        buttons.find((b) => (b.textContent || "").includes("إنشاء 6 صور")) ||
        buttons.find((b) => (b.textContent || "").includes("إنشاء"));
      if (!btn) return { ok: false, disabled: false, text: "" };
      if ((btn as HTMLButtonElement).disabled) {
        return { ok: false, disabled: true, text: (btn.textContent || "").trim() };
      }
      btn.click();
      return { ok: true, disabled: false, text: (btn.textContent || "").trim() };
    });

    if (!clickedGenerate.ok) {
      throw new Error(
        clickedGenerate.disabled
          ? "زر التوليد داخل الأداة معطل حالياً. تأكد من إدخال الوصف بشكل صحيح."
          : "تعذر العثور على زر التوليد داخل الأداة."
      );
    }

    // 6. Poll iframe for newly generated real data:image/* buffers (up to 150 seconds)
    // Wait for all six images. The hard cap is generous because Gemini can take well over
    // 150s for a batch on a loaded server; we stop early if nothing new arrives for a while.
    const hardCapMs = 360_000;
    const firstImageDeadlineMs = 150_000;
    const idleAfterImageMs = 90_000;
    const pollStart = Date.now();
    let lastProgressAt = pollStart;
    let capturedCount = 0;
    // Only save an image once it is fully decoded and unchanged across two polls, so a
    // placeholder/partial render is never saved in place of the final image.
    const pendingStable = new Map<string, number>();

    while (capturedCount < GEMINI_CANVAS_BATCH_SIZE) {
      const now = Date.now();
      if (now - pollStart >= hardCapMs) break;
      if (capturedCount === 0 && now - pollStart >= firstImageDeadlineMs) break;
      if (capturedCount > 0 && now - lastProgressAt >= idleAfterImageMs) break;
      await new Promise((r) => setTimeout(r, 700));

      let currentImgs: Array<{ src: string; natW: number; natH: number; complete: boolean }> = [];
      try {
        currentImgs = await frame.evaluate((knownKeys: string[]) => {
          const known = new Set(knownKeys);
          const batchImgs = Array.from(document.querySelectorAll("#batchGrid img"));
          const candidates =
            batchImgs.length > 0
              ? batchImgs
              : Array.from(document.querySelectorAll("img")).filter(
                  (img) => !img.closest("#refPreviewGrid") && !img.closest("#lightboxModal")
                );
          return candidates
            .map((img) => ({
              src: img.getAttribute("src") || "",
              natW: img.naturalWidth || 0,
              natH: img.naturalHeight || 0,
              complete: (img as HTMLImageElement).complete,
            }))
            .filter((item) => item.src.startsWith("data:image/") && item.src.length > 10_000)
            // Skip images already captured so we don't ship megabytes of base64 on every poll
            .filter((item) => !known.has(`${item.src.length}:${item.src.slice(0, 200)}`));
        }, Array.from(seenKeys));
      } catch {
        continue;
      }

      const presentSigs = new Set(currentImgs.map((i) => makeImgSignature(i.src)));
      for (const k of Array.from(pendingStable.keys())) {
        if (!presentSigs.has(k)) pendingStable.delete(k);
      }
      for (const item of currentImgs) {
        if (capturedCount >= GEMINI_CANVAS_BATCH_SIZE) break;
        const sig = makeImgSignature(item.src);
        if (seenSignatures.has(sig)) continue;
        if (!item.complete || item.natW < 64 || item.natH < 64) continue;
        const stableCount = (pendingStable.get(sig) || 0) + 1;
        pendingStable.set(sig, stableCount);
        if (stableCount < 2) continue;
        seenSignatures.add(sig);
        pendingStable.delete(sig);
        lastProgressAt = Date.now();
        seenKeys.add(`${item.src.length}:${item.src.slice(0, 200)}`);

        const slotIndex = capturedCount + 1;
        try {
          let imageUrl = "";
          let historyItemId = "";
          let sizeBytes = 0;

          if (publicScope) {
            const match = item.src.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
            if (!match) {
              throw new Error("صيغة الصورة غير صالحة.");
            }
            const declaredMime = match[1].toLowerCase();
            const buffer = Buffer.from(match[2], "base64");
            if (buffer.length < 2048) {
              throw new Error("حجم الصورة غير صالح.");
            }
            const detected = detectImageExtension(buffer, declaredMime);
            sizeBytes = buffer.length;
            const savedPublic = publicScope.onImageSaved({
              jobId: job.id,
              slotIndex,
              prompt: job.prompt,
              aspectRatio: job.aspectRatio,
              buffer,
              ext: detected.ext,
              mimeType: detected.mimeType,
              sizeBytes,
              width: item.natW || undefined,
              height: item.natH || undefined,
              referenceCount: job.referenceCount,
            });
            imageUrl = savedPublic.imageUrl;
            historyItemId = savedPublic.historyItemId;
          } else {
            const saved = saveDataUrlImageToDisk(item.src, job.id, slotIndex);
            const historyItem: GeminiCanvasHistoryItem = {
              id: crypto.randomBytes(6).toString("hex"),
              jobId: job.id,
              slotIndex,
              prompt: job.prompt,
              aspectRatio: job.aspectRatio,
              model: job.model,
              imageUrl: saved.imageUrl,
              fileName: saved.fileName,
              mimeType: saved.mimeType,
              sizeBytes: saved.sizeBytes,
              width: item.natW || undefined,
              height: item.natH || undefined,
              referenceCount: job.referenceCount,
              costUsd: GEMINI_CANVAS_UNIT_COST_USD,
              createdAt: new Date().toISOString(),
            };
            appendCanvasHistory(historyItem);
            imageUrl = saved.imageUrl;
            historyItemId = historyItem.id;
            sizeBytes = saved.sizeBytes;
          }

          const slot = job.slots[slotIndex - 1];
          if (slot) {
            slot.status = "completed";
            slot.imageUrl = imageUrl;
            slot.historyItemId = historyItemId;
            slot.width = item.natW || undefined;
            slot.height = item.natH || undefined;
            slot.sizeBytes = sizeBytes;
          }
          capturedCount += 1;
          lastProgressAt = Date.now();
          updateJob(job, {
            completedCount: capturedCount,
            statusMessage: publicScope
              ? `جاري تحميل الصور... (${capturedCount}/${GEMINI_CANVAS_BATCH_SIZE})`
              : `تم استلام وحفظ ${capturedCount} من ${GEMINI_CANVAS_BATCH_SIZE} صور حقيقية...`,
          });
        } catch (saveErr: any) {
          const slot = job.slots[slotIndex - 1];
          if (slot) {
            slot.status = "failed";
            slot.error = saveErr?.message || "فشل حفظ الصورة.";
          }
        }
      }
    }

    // Finalize remaining uncompleted slots
    let failedCount = 0;
    for (const slot of job.slots) {
      if (slot.status !== "completed") {
        slot.status = "failed";
        if (!slot.error) {
          slot.error =
            capturedCount === 0
              ? "لم يتم استلام الصورة من Gemini خلال المهلة المحددة."
              : "انتهت المهلة قبل اكتمال هذه الصورة.";
        }
        failedCount += 1;
      }
    }

    const finalStatus: GeminiCanvasJob["status"] =
      capturedCount === GEMINI_CANVAS_BATCH_SIZE
        ? "completed"
        : capturedCount > 0
          ? "partial"
          : "failed";

    updateJob(job, {
      status: finalStatus,
      completedCount: capturedCount,
      failedCount,
      finishedAt: new Date().toISOString(),
      statusMessage:
        finalStatus === "completed"
          ? `اكتمل توليد ونشر جميع الصور (${GEMINI_CANVAS_BATCH_SIZE}/${GEMINI_CANVAS_BATCH_SIZE}) بنجاح.`
          : finalStatus === "partial"
            ? `اكتمل توليد ${capturedCount} من ${GEMINI_CANVAS_BATCH_SIZE} صور بنجاح.`
            : "لم يتمكن Gemini من توليد صور لهذا الطلب. تحقق من الكوكيز أو عدّل الوصف وحاول مجدداً.",
      error:
        finalStatus === "failed"
          ? "لم تصل أي صور حقيقية من أداة Gemini Canvas."
          : undefined,
    });
  } catch (err: any) {
    const errMsg = err?.message || "حدث خطأ أثناء تشغيل أداة Gemini Canvas.";
    for (const slot of job.slots) {
      if (slot.status !== "completed") {
        slot.status = "failed";
        slot.error = errMsg;
      }
    }
    updateJob(job, {
      status: "failed",
      failedCount: GEMINI_CANVAS_BATCH_SIZE - job.completedCount,
      statusMessage: errMsg,
      error: errMsg,
      finishedAt: new Date().toISOString(),
    });
  } finally {
    if (browserRef.current) {
      await browserRef.current.close().catch(() => {});
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
}
