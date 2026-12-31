import { Router, type Request, type Response, type NextFunction } from "express";
import path from "node:path";
import {
  GEMINI_CANVAS_ASPECT_RATIOS,
  GEMINI_CANVAS_PROACTIVENESS,
  GEMINI_CANVAS_RESOLUTIONS,
  GEMINI_CANVAS_TOOL_MODELS,
  saveSyncedGeminiCookies,
} from "./geminiCanvasService.ts";
import {
  clearPublicVisitorHistory,
  createOrEnsureShareLink,
  deletePublicVisitorImage,
  deleteShareLink,
  getOwnerShareLinkInfo,
  getPublicJob,
  getPublicVisitorHistory,
  normalizeOrCreateVisitorId,
  regenerateShareLink,
  resolvePublicImagePath,
  setShareLinkEnabled,
  startPublicGeneration,
  verifyActivePublicToken,
} from "./publicShareService.ts";

// Owner share-link management router: /api/gemini-canvas/share-link
export const publicShareOwnerRouter = Router();

publicShareOwnerRouter.get("/", (_req, res) => {
  try {
    return res.json({
      success: true,
      shareLink: getOwnerShareLinkInfo(),
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "تعذر قراءة بيانات الرابط العام.",
    });
  }
});

// The owner's browser keeps Gemini cookies in localStorage; the server needs its own copy
// so public visitors can generate images without ever seeing or sending cookies.
publicShareOwnerRouter.post("/sync-cookies", (req, res) => {
  try {
    const cookies = typeof req.body?.cookies === "string" ? req.body.cookies : "";
    saveSyncedGeminiCookies(cookies);
    return res.json({ success: true, shareLink: getOwnerShareLinkInfo() });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: err?.message || "تعذر حفظ الكوكيز على الخادم.",
    });
  }
});

publicShareOwnerRouter.post("/create", (_req, res) => {
  try {
    const shareLink = createOrEnsureShareLink();
    return res.json({
      success: true,
      shareLink,
      message: "تم إنشاء وتفعيل الرابط العام بنجاح.",
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "تعذر إنشاء الرابط العام.",
    });
  }
});

publicShareOwnerRouter.post("/regenerate", (_req, res) => {
  try {
    const shareLink = regenerateShareLink();
    return res.json({
      success: true,
      shareLink,
      message: "تم إنشاء رابط عام جديد وإلغاء الرابط السابق فوراً.",
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "تعذر إنشاء رابط جديد.",
    });
  }
});

publicShareOwnerRouter.post("/toggle", (req, res) => {
  try {
    const enabled = Boolean(req.body?.enabled);
    const shareLink = setShareLinkEnabled(enabled);
    return res.json({
      success: true,
      shareLink,
      message: enabled
        ? "تم إعادة تفعيل الرابط العام بنجاح."
        : "تم تعطيل الرابط العام وإيقاف وصول جميع الزوار فوراً.",
    });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: err?.message || "تعذر تحديث حالة الرابط العام.",
    });
  }
});

publicShareOwnerRouter.delete("/", (_req, res) => {
  try {
    const shareLink = deleteShareLink();
    return res.json({
      success: true,
      shareLink,
      message: "تم حذف الرابط العام نهائياً وإيقاف وصول جميع الزوار.",
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "تعذر حذف الرابط العام.",
    });
  }
});

// Public visitor router: /api/public-share
// Strictly isolated from owner configuration and internal details.
export const publicShareRouter = Router();

interface PublicRequest extends Request {
  shareToken?: string;
  shareTokenHash?: string;
  visitorId?: string;
}

function getClientIp(req: Request): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function requireActiveToken(req: PublicRequest, res: Response, next: NextFunction) {
  const token = String(req.params.token || "").trim();
  const check = verifyActivePublicToken(token);
  if (!check.valid || !check.tokenHash) {
    return res.status(403).json({
      success: false,
      error: "هذا الرابط غير متاح أو تم تعطيله من قِبل المالك.",
    });
  }
  req.shareToken = token;
  req.shareTokenHash = check.tokenHash;
  return next();
}

function readVisitorIdFromRequest(req: Request): string {
  const headerVal = req.headers["x-visitor-session"];
  if (typeof headerVal === "string" && headerVal.trim()) {
    return headerVal.trim();
  }
  if (typeof req.query.vs === "string" && req.query.vs.trim()) {
    return req.query.vs.trim();
  }
  return "";
}

function requireVisitorSession(req: PublicRequest, res: Response, next: NextFunction) {
  const raw = readVisitorIdFromRequest(req);
  if (!/^[a-f0-9]{32}$/i.test(raw)) {
    return res.status(401).json({
      success: false,
      error: "انتهت جلسة التصفح. يرجى تحديث الصفحة والمحاولة مجدداً.",
    });
  }
  req.visitorId = raw.toLowerCase();
  return next();
}

publicShareRouter.get("/:token/status", requireActiveToken, (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    success: true,
    active: true,
    aspectRatios: GEMINI_CANVAS_ASPECT_RATIOS,
    resolutions: GEMINI_CANVAS_RESOLUTIONS,
    toolModels: GEMINI_CANVAS_TOOL_MODELS,
    proactivenessLevels: GEMINI_CANVAS_PROACTIVENESS,
  });
});

publicShareRouter.post("/:token/session", requireActiveToken, (req: PublicRequest, res) => {
  res.setHeader("Cache-Control", "no-store");
  const visitorSession = normalizeOrCreateVisitorId(
    typeof req.body?.visitorSession === "string" ? req.body.visitorSession : undefined
  );
  return res.json({
    success: true,
    visitorSession,
    aspectRatios: GEMINI_CANVAS_ASPECT_RATIOS,
    resolutions: GEMINI_CANVAS_RESOLUTIONS,
    toolModels: GEMINI_CANVAS_TOOL_MODELS,
    proactivenessLevels: GEMINI_CANVAS_PROACTIVENESS,
  });
});

publicShareRouter.post(
  "/:token/generate",
  requireActiveToken,
  requireVisitorSession,
  (req: PublicRequest, res) => {
    try {
      const { prompt, aspectRatio, resolution, toolModel, proactiveness, referenceImages } = req.body || {};
      const job = startPublicGeneration({
        token: req.shareToken!,
        tokenHash: req.shareTokenHash!,
        visitorId: req.visitorId!,
        ip: getClientIp(req),
        prompt: typeof prompt === "string" ? prompt : "",
        aspectRatio: typeof aspectRatio === "string" ? aspectRatio : "1:1",
        resolution: typeof resolution === "string" ? resolution : undefined,
        toolModel: typeof toolModel === "string" ? toolModel : undefined,
        proactiveness: typeof proactiveness === "string" ? proactiveness : undefined,
        referenceImages: Array.isArray(referenceImages) ? referenceImages : [],
      });
      return res.status(202).json({
        success: true,
        jobId: job.id,
        job,
      });
    } catch (err: any) {
      const message =
        err?.message || "تعذر بدء توليد الصور حالياً. يرجى المحاولة مرة أخرى.";
      const isRateLimit = message.includes("الحد المسموح") || message.includes("الحد الأقصى");
      return res.status(isRateLimit ? 429 : 400).json({
        success: false,
        error: message,
      });
    }
  }
);

publicShareRouter.get(
  "/:token/jobs/:jobId",
  requireActiveToken,
  requireVisitorSession,
  (req: PublicRequest, res) => {
    res.setHeader("Cache-Control", "no-store");
    const job = getPublicJob(
      req.shareToken!,
      req.shareTokenHash!,
      req.visitorId!,
      req.params.jobId
    );
    if (!job) {
      return res.status(404).json({
        success: false,
        error: "لم يتم العثور على الطلب المطلوب.",
      });
    }
    return res.json({
      success: true,
      job,
    });
  }
);

publicShareRouter.get(
  "/:token/history",
  requireActiveToken,
  requireVisitorSession,
  (req: PublicRequest, res) => {
    res.setHeader("Cache-Control", "no-store");
    const items = getPublicVisitorHistory(
      req.shareToken!,
      req.shareTokenHash!,
      req.visitorId!
    );
    return res.json({
      success: true,
      items,
      totalCount: items.length,
    });
  }
);

publicShareRouter.delete(
  "/:token/history/:id",
  requireActiveToken,
  requireVisitorSession,
  (req: PublicRequest, res) => {
    const deleted = deletePublicVisitorImage(
      req.shareTokenHash!,
      req.visitorId!,
      req.params.id
    );
    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: "لم يتم العثور على الصورة المطلوبة.",
      });
    }
    return res.json({
      success: true,
      message: "تم حذف الصورة بنجاح.",
    });
  }
);

publicShareRouter.delete(
  "/:token/history",
  requireActiveToken,
  requireVisitorSession,
  (req: PublicRequest, res) => {
    const deletedCount = clearPublicVisitorHistory(
      req.shareTokenHash!,
      req.visitorId!
    );
    return res.json({
      success: true,
      deletedCount,
      message: "تم مسح سجل الصور بنجاح.",
    });
  }
);

publicShareRouter.get(
  "/:token/images/:fileName",
  requireActiveToken,
  requireVisitorSession,
  (req: PublicRequest, res) => {
    const filePath = resolvePublicImagePath(
      req.shareTokenHash!,
      req.visitorId!,
      req.params.fileName
    );
    if (!filePath) {
      return res.status(404).json({
        success: false,
        error: "الصورة غير متاحة.",
      });
    }
    // File names are unique and never rewritten, so the browser can cache them
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    const ext = path.extname(filePath).toLowerCase();
    if (ext === ".png") res.type("image/png");
    else if (ext === ".webp") res.type("image/webp");
    else res.type("image/jpeg");
    return res.sendFile(filePath);
  }
);
