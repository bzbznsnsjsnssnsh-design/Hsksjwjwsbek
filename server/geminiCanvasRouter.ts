import { Router } from "express";
import {
  DEFAULT_GEMINI_CANVAS_SHARE_URL,
  GEMINI_CANVAS_ASPECT_RATIOS,
  GEMINI_CANVAS_BATCH_COST_USD,
  GEMINI_CANVAS_BATCH_SIZE,
  GEMINI_CANVAS_RESOLUTIONS,
  GEMINI_CANVAS_TOOL_MODELS,
  GEMINI_CANVAS_PROACTIVENESS,
  GEMINI_CANVAS_MODEL,
  clearCanvasHistory,
  deleteCanvasHistoryItem,
  getCanvasConfig,
  getCanvasHistory,
  getCanvasJob,
  getCookiesSummary,
  listCanvasJobs,
  saveCanvasConfig,
  startCanvasGenerationJob,
  testCanvasLogin,
} from "./geminiCanvasService.ts";

export const geminiCanvasRouter = Router();

// GET /api/gemini-canvas/config
geminiCanvasRouter.get("/config", (_req, res) => {
  try {
    const config = getCanvasConfig();
    const cookies = getCookiesSummary();
    return res.json({
      success: true,
      config,
      defaultShareUrl: DEFAULT_GEMINI_CANVAS_SHARE_URL,
      model: GEMINI_CANVAS_MODEL,
      batchSize: GEMINI_CANVAS_BATCH_SIZE,
      batchCostUsd: GEMINI_CANVAS_BATCH_COST_USD,
      aspectRatios: GEMINI_CANVAS_ASPECT_RATIOS,
      resolutions: GEMINI_CANVAS_RESOLUTIONS,
      toolModels: GEMINI_CANVAS_TOOL_MODELS,
      proactivenessLevels: GEMINI_CANVAS_PROACTIVENESS,
      cookies,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "تعذر قراءة إعدادات أداة Gemini Canvas.",
    });
  }
});

// POST /api/gemini-canvas/config
geminiCanvasRouter.post("/config", (req, res) => {
  try {
    const { shareUrl, cookies } = req.body || {};
    const config = saveCanvasConfig({
      shareUrl: typeof shareUrl === "string" ? shareUrl : undefined,
      cookies: typeof cookies === "string" && cookies.trim() ? cookies : undefined,
    });
    const cookiesSummary = getCookiesSummary();
    return res.json({
      success: true,
      config,
      cookies: cookiesSummary,
      message: "تم حفظ إعدادات رابط أداة Gemini Canvas والكوكيز بنجاح.",
    });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: err?.message || "تعذر حفظ الإعدادات.",
    });
  }
});

// POST /api/gemini-canvas/test-login
geminiCanvasRouter.post("/test-login", async (req, res) => {
  try {
    const { cookies, shareUrl } = req.body || {};
    const result = await testCanvasLogin({
      cookies: typeof cookies === "string" ? cookies : undefined,
      shareUrl: typeof shareUrl === "string" && shareUrl.trim() ? shareUrl : undefined,
    });
    return res.status(200).json(result);
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      loggedIn: false,
      email: null,
      iframeFound: false,
      shareUrl: "",
      hasSignInButton: false,
      message: err?.message || "تعذر اختبار تسجيل الدخول عبر الكوكيز.",
      checkedAt: new Date().toISOString(),
    });
  }
});

// POST /api/gemini-canvas/generate
geminiCanvasRouter.post("/generate", (req, res) => {
  try {
    const { prompt, aspectRatio, resolution, toolModel, proactiveness, referenceImages, cookies, shareUrl } = req.body || {};
    const job = startCanvasGenerationJob({
      prompt: typeof prompt === "string" ? prompt : "",
      aspectRatio: typeof aspectRatio === "string" ? aspectRatio : "1:1",
      resolution: typeof resolution === "string" ? resolution : undefined,
      toolModel: typeof toolModel === "string" ? toolModel : undefined,
      proactiveness: typeof proactiveness === "string" ? proactiveness : undefined,
      referenceImages: Array.isArray(referenceImages) ? referenceImages : [],
      cookies: typeof cookies === "string" && cookies.trim() ? cookies : undefined,
      shareUrl: typeof shareUrl === "string" && shareUrl.trim() ? shareUrl : undefined,
    });
    return res.status(202).json({
      success: true,
      jobId: job.id,
      job,
    });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: err?.message || "تعذر بدء عملية توليد الصور.",
    });
  }
});

// GET /api/gemini-canvas/jobs
geminiCanvasRouter.get("/jobs", (_req, res) => {
  return res.json({
    success: true,
    jobs: listCanvasJobs(),
  });
});

// GET /api/gemini-canvas/jobs/:jobId
geminiCanvasRouter.get("/jobs/:jobId", (req, res) => {
  const job = getCanvasJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({
      success: false,
      error: "لم يتم العثور على المهمة المطلوبة.",
    });
  }
  return res.json({
    success: true,
    job,
  });
});

// GET /api/gemini-canvas/history
geminiCanvasRouter.get("/history", (_req, res) => {
  const items = getCanvasHistory();
  const totalCostUsd = items.reduce((sum, item) => sum + (Number(item.costUsd) || 0), 0);
  return res.json({
    success: true,
    items,
    totalCount: items.length,
    totalCostUsd: Number(totalCostUsd.toFixed(4)),
    batchCostUsd: GEMINI_CANVAS_BATCH_COST_USD,
  });
});

// DELETE /api/gemini-canvas/history/:id
geminiCanvasRouter.delete("/history/:id", (req, res) => {
  const deleted = deleteCanvasHistoryItem(req.params.id);
  if (!deleted) {
    return res.status(404).json({
      success: false,
      error: "لم يتم العثور على الصورة المطلوب حذفها.",
    });
  }
  return res.json({
    success: true,
    message: "تم حذف الصورة من السجل والقرص.",
  });
});

// DELETE /api/gemini-canvas/history
geminiCanvasRouter.delete("/history", (_req, res) => {
  const deletedFiles = clearCanvasHistory();
  return res.json({
    success: true,
    deletedFiles,
    message: "تم حذف سجل الصور بنجاح.",
  });
});
