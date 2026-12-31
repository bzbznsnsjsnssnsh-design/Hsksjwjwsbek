import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  GEMINI_CANVAS_ASPECT_RATIOS,
  GEMINI_CANVAS_BATCH_SIZE,
  getCanvasJob,
  getCookiesSummary,
  PUBLIC_TOOL_UNAVAILABLE_MESSAGE,
  startCanvasGenerationJob,
  type GeminiCanvasJob,
  type ReferenceImageInput,
} from "./geminiCanvasService.ts";

const DATA_DIR = process.env.APP_DATA_DIR
  ? path.resolve(process.env.APP_DATA_DIR)
  : path.resolve(process.cwd(), "data");
const SHARE_CONFIG_FILE = path.resolve(DATA_DIR, "public_share_config.json");
const SHARE_GALLERY_FILE = path.resolve(DATA_DIR, "public_share_gallery.json");
const SHARE_IMAGES_DIR = path.resolve(DATA_DIR, "public_share_images");

const MAX_PROMPT_LENGTH = 4000;
const MAX_REFERENCE_FILES = 10;
const MAX_REFERENCE_BYTES = 8 * 1024 * 1024;
// 0 = unlimited (default). Set env vars to a positive number to re-enable a limit.
const envLimit = (name: string) => Math.max(0, Math.floor(Number(process.env[name]) || 0));
const MAX_CONCURRENT_JOBS_PER_VISITOR = envLimit("PUBLIC_MAX_JOBS_PER_VISITOR");
const VISITOR_WINDOW_MS = 5 * 60 * 1000;
const MAX_GENERATIONS_PER_VISITOR_WINDOW = envLimit("PUBLIC_MAX_GENERATIONS_PER_VISITOR");
const IP_WINDOW_MS = 10 * 60 * 1000;
const MAX_GENERATIONS_PER_IP_WINDOW = envLimit("PUBLIC_MAX_GENERATIONS_PER_IP");

export interface PublicShareConfig {
  token: string | null;
  tokenHash: string | null;
  enabled: boolean;
  createdAt: string | null;
  updatedAt: string;
  revokedAt: string | null;
  totalGenerations: number;
  totalImages: number;
}

export interface PublicShareGalleryRecord {
  id: string;
  shareTokenHash: string;
  visitorId: string;
  jobId: string;
  slotIndex: number;
  prompt: string;
  aspectRatio: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  referenceCount: number;
  createdAt: string;
}

export interface SanitizedPublicJobSlot {
  slotIndex: number;
  status: "queued" | "generating" | "completed" | "failed";
  imageUrl?: string;
  historyItemId?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
}

export interface SanitizedPublicJob {
  id: string;
  status: "starting" | "generating" | "completed" | "partial" | "failed";
  statusMessage: string;
  unavailable?: boolean;
  prompt: string;
  aspectRatio: string;
  referenceCount: number;
  slots: SanitizedPublicJobSlot[];
  completedCount: number;
  failedCount: number;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface SanitizedPublicHistoryItem {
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

interface PublicJobOwnerLink {
  shareTokenHash: string;
  visitorId: string;
  token: string;
}

const publicJobLinks = new Map<string, PublicJobOwnerLink>();
const visitorRateBuckets = new Map<string, number[]>();
const ipRateBuckets = new Map<string, number[]>();

function ensureShareDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(SHARE_IMAGES_DIR)) {
    fs.mkdirSync(SHARE_IMAGES_DIR, { recursive: true });
  }
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function generateSecureToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

function readShareConfig(): PublicShareConfig {
  ensureShareDirs();
  try {
    if (fs.existsSync(SHARE_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SHARE_CONFIG_FILE, "utf-8"));
      return {
        token: typeof parsed.token === "string" ? parsed.token : null,
        tokenHash: typeof parsed.tokenHash === "string" ? parsed.tokenHash : null,
        enabled: Boolean(parsed.enabled),
        createdAt: typeof parsed.createdAt === "string" ? parsed.createdAt : null,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
        revokedAt: typeof parsed.revokedAt === "string" ? parsed.revokedAt : null,
        totalGenerations: Number.isFinite(Number(parsed.totalGenerations)) ? Number(parsed.totalGenerations) : 0,
        totalImages: Number.isFinite(Number(parsed.totalImages)) ? Number(parsed.totalImages) : 0,
      };
    }
  } catch {
    // Return empty default config on corrupt JSON
  }
  return {
    token: null,
    tokenHash: null,
    enabled: false,
    createdAt: null,
    updatedAt: new Date().toISOString(),
    revokedAt: null,
    totalGenerations: 0,
    totalImages: 0,
  };
}

function writeShareConfig(cfg: PublicShareConfig): void {
  ensureShareDirs();
  fs.writeFileSync(SHARE_CONFIG_FILE, JSON.stringify(cfg, null, 2), "utf-8");
}

function readShareGallery(): PublicShareGalleryRecord[] {
  ensureShareDirs();
  try {
    if (fs.existsSync(SHARE_GALLERY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SHARE_GALLERY_FILE, "utf-8"));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Return empty gallery on corrupt JSON
  }
  return [];
}

function writeShareGallery(items: PublicShareGalleryRecord[]): void {
  ensureShareDirs();
  fs.writeFileSync(SHARE_GALLERY_FILE, JSON.stringify(items, null, 2), "utf-8");
}

function safeCompareHash(providedToken: string, storedHash: string): boolean {
  const providedBuf = Buffer.from(hashToken(providedToken), "hex");
  const storedBuf = Buffer.from(storedHash, "hex");
  if (providedBuf.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, storedBuf);
}

export function getOwnerShareLinkInfo(): {
  hasLink: boolean;
  token: string | null;
  enabled: boolean;
  createdAt: string | null;
  updatedAt: string;
  revokedAt: string | null;
  totalGenerations: number;
  totalImages: number;
  activeVisitorJobs: number;
  cookiesReady: boolean;
} {
  const cfg = readShareConfig();
  let activeVisitorJobs = 0;
  for (const [jobId, link] of publicJobLinks.entries()) {
    if (cfg.tokenHash && link.shareTokenHash === cfg.tokenHash) {
      const job = getCanvasJob(jobId);
      if (job && !job.finishedAt) {
        activeVisitorJobs += 1;
      }
    }
  }
  return {
    hasLink: Boolean(cfg.token && cfg.tokenHash),
    token: cfg.token,
    enabled: cfg.enabled,
    createdAt: cfg.createdAt,
    updatedAt: cfg.updatedAt,
    revokedAt: cfg.revokedAt,
    totalGenerations: cfg.totalGenerations,
    totalImages: cfg.totalImages,
    activeVisitorJobs,
    cookiesReady: getCookiesSummary().configured,
  };
}

export function createOrEnsureShareLink(): ReturnType<typeof getOwnerShareLinkInfo> {
  const cfg = readShareConfig();
  if (cfg.token && cfg.tokenHash) {
    cfg.enabled = true;
    cfg.revokedAt = null;
    cfg.updatedAt = new Date().toISOString();
    writeShareConfig(cfg);
    return getOwnerShareLinkInfo();
  }
  return regenerateShareLink();
}

function purgeTokenResources(tokenHash: string): void {
  for (const [jobId, link] of publicJobLinks.entries()) {
    if (link.shareTokenHash === tokenHash) {
      publicJobLinks.delete(jobId);
    }
  }
  const all = readShareGallery();
  const remaining: PublicShareGalleryRecord[] = [];
  for (const item of all) {
    if (item.shareTokenHash === tokenHash) {
      const safeName = path.basename(item.fileName);
      const diskPath = path.resolve(SHARE_IMAGES_DIR, safeName);
      if (diskPath.startsWith(SHARE_IMAGES_DIR + path.sep) && fs.existsSync(diskPath)) {
        try {
          fs.unlinkSync(diskPath);
        } catch {
          // Ignore individual cleanup failures
        }
      }
    } else {
      remaining.push(item);
    }
  }
  writeShareGallery(remaining);
}

export function regenerateShareLink(): ReturnType<typeof getOwnerShareLinkInfo> {
  const oldCfg = readShareConfig();
  if (oldCfg.tokenHash) {
    purgeTokenResources(oldCfg.tokenHash);
  }
  const now = new Date().toISOString();
  const token = generateSecureToken();
  const next: PublicShareConfig = {
    token,
    tokenHash: hashToken(token),
    enabled: true,
    createdAt: now,
    updatedAt: now,
    revokedAt: null,
    totalGenerations: 0,
    totalImages: 0,
  };
  writeShareConfig(next);
  return getOwnerShareLinkInfo();
}

export function setShareLinkEnabled(enabled: boolean): ReturnType<typeof getOwnerShareLinkInfo> {
  const cfg = readShareConfig();
  if (!cfg.token || !cfg.tokenHash) {
    throw new Error("لا يوجد رابط عام منشأ حالياً. أنشئ رابطاً أولاً.");
  }
  cfg.enabled = Boolean(enabled);
  cfg.updatedAt = new Date().toISOString();
  cfg.revokedAt = enabled ? null : cfg.updatedAt;
  writeShareConfig(cfg);
  return getOwnerShareLinkInfo();
}

export function deleteShareLink(): ReturnType<typeof getOwnerShareLinkInfo> {
  const cfg = readShareConfig();
  if (cfg.tokenHash) {
    purgeTokenResources(cfg.tokenHash);
  }
  const now = new Date().toISOString();
  writeShareConfig({
    token: null,
    tokenHash: null,
    enabled: false,
    createdAt: null,
    updatedAt: now,
    revokedAt: now,
    totalGenerations: 0,
    totalImages: 0,
  });
  return getOwnerShareLinkInfo();
}

export function verifyActivePublicToken(token: string): { valid: boolean; tokenHash?: string } {
  const clean = (token || "").trim();
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(clean)) {
    return { valid: false };
  }
  const cfg = readShareConfig();
  if (!cfg.enabled || !cfg.tokenHash) {
    return { valid: false };
  }
  if (!safeCompareHash(clean, cfg.tokenHash)) {
    return { valid: false };
  }
  return { valid: true, tokenHash: cfg.tokenHash };
}

export function normalizeOrCreateVisitorId(raw?: string): string {
  if (typeof raw === "string" && /^[a-f0-9]{32}$/i.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  return crypto.randomBytes(16).toString("hex");
}

function pruneTimestamps(map: Map<string, number[]>, key: string, windowMs: number): number[] {
  const now = Date.now();
  const kept = (map.get(key) || []).filter((ts) => now - ts < windowMs);
  map.set(key, kept);
  return kept;
}

export function checkPublicRateLimit(visitorId: string, ip: string): { ok: boolean; error?: string } {
  const vList = pruneTimestamps(visitorRateBuckets, visitorId, VISITOR_WINDOW_MS);
  if (MAX_GENERATIONS_PER_VISITOR_WINDOW > 0 && vList.length >= MAX_GENERATIONS_PER_VISITOR_WINDOW) {
    return {
      ok: false,
      error: "لقد تجاوزت الحد المسموح به مؤقتاً. يرجى الانتظار دقائق قليلة ثم المحاولة مجدداً.",
    };
  }
  const safeIp = (ip || "unknown").slice(0, 64);
  const ipList = pruneTimestamps(ipRateBuckets, safeIp, IP_WINDOW_MS);
  if (MAX_GENERATIONS_PER_IP_WINDOW > 0 && ipList.length >= MAX_GENERATIONS_PER_IP_WINDOW) {
    return {
      ok: false,
      error: "تم الوصول إلى الحد الأقصى للطلبات من هذا الاتصال مؤقتاً. يرجى المحاولة لاحقاً.",
    };
  }
  vList.push(Date.now());
  ipList.push(Date.now());
  visitorRateBuckets.set(visitorId, vList);
  ipRateBuckets.set(safeIp, ipList);
  return { ok: true };
}

function buildPublicImageUrl(token: string, fileName: string, visitorId: string): string {
  return `/api/public-share/${encodeURIComponent(token)}/images/${encodeURIComponent(fileName)}?vs=${encodeURIComponent(visitorId)}`;
}

function sanitizeJobForPublic(job: GeminiCanvasJob): SanitizedPublicJob {
  let publicStatus: SanitizedPublicJob["status"] = "generating";
  let statusMessage = "جاري الحصول على الصور...";

  if (job.status === "starting" && job.queuePosition && job.queuePosition > 0) {
    publicStatus = "starting";
    statusMessage = `طلبك في قائمة الانتظار — رقمك ${job.queuePosition}. ستبدأ الصور تلقائياً عند دورك، لا تغلق الصفحة.`;
  } else if (job.status === "starting" || job.status === "loading_tool") {
    publicStatus = "starting";
    statusMessage = "جاري التحضير...";
  } else if (job.status === "uploading_refs") {
    publicStatus = "starting";
    statusMessage = "جاري التحضير وتجهيز المرفقات...";
  } else if (job.status === "generating") {
    publicStatus = "generating";
    statusMessage =
      job.completedCount > 0
        ? `جاري تحميل الصور... (${job.completedCount}/${GEMINI_CANVAS_BATCH_SIZE})`
        : "جاري الحصول على الصور...";
  } else if (job.status === "completed") {
    publicStatus = "completed";
    statusMessage = "اكتمل توليد الصور.";
  } else if (job.status === "partial") {
    publicStatus = "partial";
    statusMessage = `اكتمل توليد ${job.completedCount} من ${GEMINI_CANVAS_BATCH_SIZE} صور.`;
  } else if (job.unavailable) {
    publicStatus = "failed";
    statusMessage = PUBLIC_TOOL_UNAVAILABLE_MESSAGE;
  } else {
    publicStatus = "failed";
    statusMessage = "تعذر إكمال توليد الصور حالياً. يرجى المحاولة مرة أخرى.";
  }

  return {
    id: job.id,
    status: publicStatus,
    statusMessage,
    ...(job.unavailable ? { unavailable: true } : {}),
    prompt: job.prompt,
    aspectRatio: job.aspectRatio,
    referenceCount: job.referenceCount,
    slots: job.slots.map((s) => ({
      slotIndex: s.slotIndex,
      status: s.status,
      ...(s.status === "completed" && s.imageUrl
        ? {
            imageUrl: s.imageUrl,
            historyItemId: s.historyItemId,
            width: s.width,
            height: s.height,
            sizeBytes: s.sizeBytes,
          }
        : {}),
    })),
    completedCount: job.completedCount,
    failedCount: job.failedCount,
    startedAt: job.startedAt,
    updatedAt: job.updatedAt,
    finishedAt: job.finishedAt,
  };
}

export function startPublicGeneration(input: {
  token: string;
  tokenHash: string;
  visitorId: string;
  ip: string;
  prompt: string;
  aspectRatio?: string;
  resolution?: string;
  toolModel?: string;
  proactiveness?: string;
  referenceImages?: ReferenceImageInput[];
}): SanitizedPublicJob {
  const prompt = (input.prompt || "").trim();
  if (!prompt) {
    throw new Error("يرجى كتابة وصف الصورة أولاً.");
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    throw new Error(`النص طويل جداً. الحد الأقصى هو ${MAX_PROMPT_LENGTH} حرفاً.`);
  }

  let activeCount = 0;
  for (const [jId, link] of publicJobLinks.entries()) {
    if (link.shareTokenHash === input.tokenHash && link.visitorId === input.visitorId) {
      const existing = getCanvasJob(jId);
      if (existing && !existing.finishedAt) {
        activeCount += 1;
      }
    }
  }
  if (MAX_CONCURRENT_JOBS_PER_VISITOR > 0 && activeCount >= MAX_CONCURRENT_JOBS_PER_VISITOR) {
    throw new Error("لديك عمليات توليد قيد التنفيذ بالفعل. يرجى انتظار اكتمالها أولاً.");
  }

  const rate = checkPublicRateLimit(input.visitorId, input.ip);
  if (!rate.ok) {
    throw new Error(rate.error || "تم تجاوز الحد المسموح مؤقتاً.");
  }

  const rawRefs = Array.isArray(input.referenceImages) ? input.referenceImages : [];
  if (rawRefs.length > MAX_REFERENCE_FILES) {
    throw new Error(`الحد الأقصى للملفات المرفقة في الطلب الواحد هو ${MAX_REFERENCE_FILES} ملفات.`);
  }

  for (const ref of rawRefs) {
    if (ref?.dataUrl && typeof ref.dataUrl === "string") {
      const approxBytes = Math.ceil((ref.dataUrl.length * 3) / 4);
      if (approxBytes > MAX_REFERENCE_BYTES * 1.1) {
        throw new Error("أحد الملفات المرفقة يتجاوز الحجم المسموح (8 ميجابايت).");
      }
    }
  }

  const safeRatio =
    GEMINI_CANVAS_ASPECT_RATIOS.find((r) => r.id === input.aspectRatio)?.id || "1:1";

  const job = startCanvasGenerationJob({
    prompt,
    aspectRatio: safeRatio,
    resolution: input.resolution,
    toolModel: input.toolModel,
    proactiveness: input.proactiveness,
    referenceImages: rawRefs,
    publicScope: {
      shareTokenHash: input.tokenHash,
      visitorId: input.visitorId,
      onResolveLocalRef: (imageUrl: string) => {
        try {
          const parsedUrl = new URL(imageUrl, "http://localhost");
          const match = parsedUrl.pathname.match(/\/images\/([^/]+)$/);
          if (!match) return null;
          const fileName = decodeURIComponent(match[1]);
          return resolvePublicImagePath(input.tokenHash, input.visitorId, fileName);
        } catch {
          return null;
        }
      },
      onImageSaved: (payload) => {
        ensureShareDirs();
        const fileName = `pub_${Date.now()}_${crypto.randomBytes(6).toString("hex")}_s${payload.slotIndex}.${payload.ext}`;
        const fullPath = path.resolve(SHARE_IMAGES_DIR, fileName);
        fs.writeFileSync(fullPath, payload.buffer);

        const recordId = crypto.randomBytes(8).toString("hex");
        const gallery = readShareGallery();
        gallery.unshift({
          id: recordId,
          shareTokenHash: input.tokenHash,
          visitorId: input.visitorId,
          jobId: payload.jobId,
          slotIndex: payload.slotIndex,
          prompt: payload.prompt,
          aspectRatio: payload.aspectRatio,
          fileName,
          mimeType: payload.mimeType,
          sizeBytes: payload.sizeBytes,
          width: payload.width,
          height: payload.height,
          referenceCount: payload.referenceCount,
          createdAt: new Date().toISOString(),
        });
        writeShareGallery(gallery);

        const latestCfg = readShareConfig();
        if (latestCfg.tokenHash === input.tokenHash) {
          latestCfg.totalImages += 1;
          latestCfg.updatedAt = new Date().toISOString();
          writeShareConfig(latestCfg);
        }

        return {
          imageUrl: buildPublicImageUrl(input.token, fileName, input.visitorId),
          historyItemId: recordId,
        };
      },
    },
  });

  const cfg = readShareConfig();
  if (cfg.tokenHash === input.tokenHash) {
    cfg.totalGenerations += 1;
    cfg.updatedAt = new Date().toISOString();
    writeShareConfig(cfg);
  }

  publicJobLinks.set(job.id, {
    shareTokenHash: input.tokenHash,
    visitorId: input.visitorId,
    token: input.token,
  });

  return sanitizeJobForPublic(job);
}

export function getPublicJob(
  _token: string,
  tokenHash: string,
  visitorId: string,
  jobId: string
): SanitizedPublicJob | null {
  const link = publicJobLinks.get(jobId);
  if (!link || link.shareTokenHash !== tokenHash || link.visitorId !== visitorId) {
    return null;
  }
  const job = getCanvasJob(jobId);
  if (!job) return null;
  return sanitizeJobForPublic(job);
}

export function getPublicVisitorHistory(
  token: string,
  tokenHash: string,
  visitorId: string
): SanitizedPublicHistoryItem[] {
  const all = readShareGallery();
  return all
    .filter((item) => item.shareTokenHash === tokenHash && item.visitorId === visitorId)
    .map((item) => ({
      id: item.id,
      jobId: item.jobId,
      slotIndex: item.slotIndex,
      prompt: item.prompt,
      aspectRatio: item.aspectRatio,
      imageUrl: buildPublicImageUrl(token, item.fileName, visitorId),
      width: item.width,
      height: item.height,
      sizeBytes: item.sizeBytes,
      referenceCount: item.referenceCount,
      createdAt: item.createdAt,
    }));
}

export function deletePublicVisitorImage(
  tokenHash: string,
  visitorId: string,
  id: string
): boolean {
  const all = readShareGallery();
  const idx = all.findIndex(
    (item) =>
      item.id === id &&
      item.shareTokenHash === tokenHash &&
      item.visitorId === visitorId
  );
  if (idx === -1) return false;
  const [removed] = all.splice(idx, 1);
  writeShareGallery(all);

  const safeName = path.basename(removed.fileName);
  const fullPath = path.resolve(SHARE_IMAGES_DIR, safeName);
  if (fullPath.startsWith(SHARE_IMAGES_DIR + path.sep) && fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // Ignore delete failure
    }
  }
  return true;
}

export function clearPublicVisitorHistory(tokenHash: string, visitorId: string): number {
  const all = readShareGallery();
  const keep: PublicShareGalleryRecord[] = [];
  let deleted = 0;
  for (const item of all) {
    if (item.shareTokenHash === tokenHash && item.visitorId === visitorId) {
      const safeName = path.basename(item.fileName);
      const fullPath = path.resolve(SHARE_IMAGES_DIR, safeName);
      if (fullPath.startsWith(SHARE_IMAGES_DIR + path.sep) && fs.existsSync(fullPath)) {
        try {
          fs.unlinkSync(fullPath);
        } catch {
          // Ignore individual file error
        }
      }
      deleted += 1;
    } else {
      keep.push(item);
    }
  }
  writeShareGallery(keep);
  return deleted;
}

export function resolvePublicImagePath(
  tokenHash: string,
  visitorId: string,
  fileName: string
): string | null {
  const safeName = path.basename(fileName || "");
  if (!safeName || safeName !== fileName) return null;
  const all = readShareGallery();
  const record = all.find(
    (item) =>
      item.fileName === safeName &&
      item.shareTokenHash === tokenHash &&
      item.visitorId === visitorId
  );
  if (!record) return null;
  const fullPath = path.resolve(SHARE_IMAGES_DIR, safeName);
  if (!fullPath.startsWith(SHARE_IMAGES_DIR + path.sep)) return null;
  if (!fs.existsSync(fullPath)) return null;
  return fullPath;
}
