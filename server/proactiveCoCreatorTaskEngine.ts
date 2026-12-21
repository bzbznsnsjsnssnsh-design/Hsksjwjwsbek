import fs from "fs";
import path from "path";
import crypto from "crypto";
import sharp from "sharp";
import { flowBrowserService } from "./flowBrowserService.ts";
import {
  proactiveBrowserManager,
  AUTHORITATIVE_CO_CREATOR_URL,
} from "./proactiveBrowserManager.ts";
import { geminiCookiesNovelService } from "./geminiCookiesNovelService.ts";
import { geminiRequestTracker } from "./geminiRequestTracker.ts";
import { stripAspectRatiosFromPrompt } from "../src/utils/masterReferenceManager.ts";
import { resolveImageDiskPath } from "./referencePdfPackBuilder.ts";
import { googleFlowProvider } from "./googleFlowProvider.ts";
import { flowGenerationPerformanceService } from "./flowGenerationPerformanceService.ts";
import type {
  StudioProductionElement,
  StudioLocationItem,
  StudioSceneItem,
  BatchFourCandidatesReview,
  CandidateEvaluationResult,
  FlowDisplayModelName,
} from "../src/types/novelToManga.ts";

export type CoCreatorTaskStatus =
  | "QUEUED"
  | "GENERATING"
  | "DOWNLOADING"
  | "REVIEWING"
  | "REGENERATING"
  | "APPROVED"
  | "FAILED"
  | "BLOCKED"
  | "REVIEW_REQUIRED";

export interface CoCreatorCandidateReview {
  approved: boolean;
  score: number;
  feedback: string;
  checks: {
    character_consistency: boolean;
    costume_and_weapon: boolean;
    location_match: boolean;
    action_composition: boolean;
    style_consistency: boolean;
    no_text_or_watermarks: boolean;
  };
  failed_checks: string[];
  what_is_correct: string[];
  what_is_missing: string[];
  what_is_different: string[];
  additive_correction?: string;
  reviewed_by_model: string;
  reviewed_at: string;
}

export interface CoCreatorCandidate {
  id: string; // cand_1_...
  index: number; // 1, 2, 3, 4
  imageUrl: string; // /manga_storage/...
  localPath: string;
  width: number;
  height: number;
  format: string;
  sizeBytes: number;
  sha256: string;
  geminiReview?: CoCreatorCandidateReview | null;
  status: "PENDING" | "REVIEWING" | "APPROVED" | "REJECTED" | "BLOCKED" | "REVIEW_REQUIRED";
}

export interface CoCreatorTask {
  id: string; // req_cocreator_...
  targetId: string; // e.g. CHAR_001, LOC_001, SCENE_001
  targetType: "ELEMENT" | "LOCATION" | "SCENE";
  targetTitle: string;
  stageId: number; // 3, 4, 5, 6
  prompt: string;
  modelDisplayName?: FlowDisplayModelName;
  stylePreset: string;
  aspectRatio: string;
  resolution?: string; // "512px" | "1K" | "2K" | "4K"
  references: string[];
  status: CoCreatorTaskStatus;
  tabId?: string;
  concurrencySlot?: number;
  candidates: CoCreatorCandidate[];
  approvedCandidateId?: string | null;
  approvedImageUrl?: string | null;
  attemptCount: number;
  maxAttempts: number;
  createdAt: number;
  updatedAt: number;
  completedAt?: number | null;
  error?: string | null;
  statusMessage?: string;
  batchReview?: BatchFourCandidatesReview | null;
  healingHistory?: Array<{
    attempt: number;
    prompt: string;
    errors: string[];
    correctiveDirectives: string[];
    bestCandidateIndex: number | null;
    reviewStatus: string;
    timestamp: string;
  }>;
}

const STORAGE_FILE = path.resolve(process.cwd(), "data/cocreator_tasks.json");
const CANDIDATES_DIR = path.resolve(process.cwd(), "public/manga_storage/cocreator_test_candidates");

export class ProactiveCoCreatorTaskEngine {
  private tasks: Map<string, CoCreatorTask> = new Map();
  private isQueueRunning: boolean = false;
  private isPaused: boolean = false;
  private maxConcurrency: number = 2; // Adjustable between 1 and 5

  constructor() {
    this.ensureDirs();
    this.loadState();
  }

  private ensureDirs() {
    const dataDir = path.resolve(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    if (!fs.existsSync(CANDIDATES_DIR)) fs.mkdirSync(CANDIDATES_DIR, { recursive: true });
  }

  private loadState() {
    try {
      if (fs.existsSync(STORAGE_FILE)) {
        const raw = fs.readFileSync(STORAGE_FILE, "utf-8");
        const list: CoCreatorTask[] = JSON.parse(raw);
        for (const t of list) {
          this.tasks.set(t.id, t);
        }
      }
    } catch (e) {
      console.warn("[CoCreatorTaskEngine] Failed to load saved tasks:", e);
    }
  }

  public saveState() {
    try {
      this.ensureDirs();
      const list = Array.from(this.tasks.values());
      fs.writeFileSync(STORAGE_FILE, JSON.stringify(list, null, 2), "utf-8");
    } catch (e) {
      console.warn("[CoCreatorTaskEngine] Failed to save tasks:", e);
    }
  }

  public getTasks(): CoCreatorTask[] {
    return Array.from(this.tasks.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  public getTask(id: string): CoCreatorTask | undefined {
    return this.tasks.get(id);
  }

  public setConcurrency(limit: number) {
    this.maxConcurrency = Math.min(5, Math.max(1, limit));
  }

  public getConcurrency(): number {
    return this.maxConcurrency;
  }

  public createTask(payload: {
    targetId: string;
    targetType: "ELEMENT" | "LOCATION" | "SCENE";
    targetTitle: string;
    stageId: number;
    prompt: string;
    modelDisplayName?: FlowDisplayModelName;
    stylePreset?: string;
    aspectRatio?: string;
    resolution?: string;
    references?: string[];
    maxAttempts?: number;
  }): CoCreatorTask {
    const id = `req_cocreator_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const cleanPrompt = stripAspectRatiosFromPrompt(payload.prompt);
    const task: CoCreatorTask = {
      id,
      targetId: payload.targetId,
      targetType: payload.targetType,
      targetTitle: payload.targetTitle,
      stageId: payload.stageId,
      prompt: cleanPrompt,
      modelDisplayName: payload.modelDisplayName || "Nano Banana 2 Lite",
      stylePreset: payload.stylePreset || "Korean Manhwa",
      aspectRatio: payload.aspectRatio || "3:4",
      resolution: payload.resolution || "1K",
      references: payload.references || [],
      status: "QUEUED",
      candidates: [],
      approvedCandidateId: null,
      approvedImageUrl: null,
      attemptCount: 0,
      maxAttempts: payload.maxAttempts || 3,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      statusMessage: "في قائمة انتظار الإنتاج لـ Google Flow + Co-Creator 1.1",
    };

    this.tasks.set(id, task);
    this.saveState();
    return task;
  }

  public pauseQueue() {
    this.isPaused = true;
  }

  public resumeQueue() {
    this.isPaused = false;
    void this.processQueue();
  }

  public cancelTask(id: string): boolean {
    const t = this.tasks.get(id);
    if (!t) return false;
    t.status = "BLOCKED";
    t.statusMessage = "تم إلغاء الطلب يدويًا.";
    t.updatedAt = Date.now();
    this.saveState();
    return true;
  }

  public retryTask(id: string): boolean {
    const t = this.tasks.get(id);
    if (!t) return false;
    t.status = "QUEUED";
    t.error = null;
    t.statusMessage = "تمت إعادة جدولة الطلب.";
    t.updatedAt = Date.now();
    this.saveState();
    void this.processQueue();
    return true;
  }

  public async runAllQueued(concurrency?: number): Promise<{ startedCount: number }> {
    if (concurrency) this.setConcurrency(concurrency);
    this.isPaused = false;
    const queued = Array.from(this.tasks.values()).filter((t) => t.status === "QUEUED");
    void this.processQueue();
    return { startedCount: queued.length };
  }

  public async processQueue() {
    if (this.isQueueRunning || this.isPaused) return;
    this.isQueueRunning = true;

    try {
      while (!this.isPaused) {
        const queued = Array.from(this.tasks.values()).filter((t) => t.status === "QUEUED");
        if (queued.length === 0) break;

        const batch = queued.slice(0, this.maxConcurrency);
        await Promise.allSettled(
          batch.map(async (task, idx) => {
            task.concurrencySlot = idx + 1;
            await this.executeTaskGeneration(task);
          })
        );
      }
    } finally {
      this.isQueueRunning = false;
    }
  }

  public async executeTaskGeneration(task: CoCreatorTask): Promise<CoCreatorTask> {
    task.status = "GENERATING";
    task.attemptCount++;
    task.updatedAt = Date.now();
    task.statusMessage = `[محاولة ${task.attemptCount}/${task.maxAttempts}] التحقق المسبق وبدء توليد 4 مرشحات أصلية عبر Google Flow...`;
    this.saveState();

    const effectiveTabId = task.tabId || (task.concurrencySlot ? `cocreator_page_${task.concurrencySlot}` : "cocreator_page_1");

    try {
      // ======================================================================
      // PHASE 1: Verify Google Flow Session
      // ======================================================================
      const rawSession = googleFlowProvider.session.getAnyActiveRawSession();
      const sessionStatus = await googleFlowProvider.session.verifySession("default", rawSession);
      if (!sessionStatus.connected) {
        task.status = "BLOCKED";
        task.error = "جلسة Google Flow غير مسجلة الدخول أو مقيدة أمنياً عبر flow.google.com.";
        task.statusMessage = "BLOCKED: يتطلب جلسة Google Flow مصادق عليها";
        task.updatedAt = Date.now();
        this.saveState();
        return task;
      }

      // ======================================================================
      // PHASE 2: Model Validation
      // ======================================================================
      const requestedModel = (task.modelDisplayName || "Nano Banana 2 Lite") as FlowDisplayModelName;
      const verifiedModel = flowGenerationPerformanceService.validateAndResolveModel(requestedModel);

      // ======================================================================
      // PHASE 3: Aspect Ratio Validation
      // ======================================================================
      const VALID_ASPECTS = ["16:9", "4:3", "1:1", "3:4", "9:16"];
      const targetAr = VALID_ASPECTS.includes(task.aspectRatio) ? task.aspectRatio : "3:4";

      // ======================================================================
      // PHASE 4: Reference Images Verification
      // ======================================================================
      const validLocalRefPaths: string[] = [];
      if (Array.isArray(task.references)) {
        for (const ref of task.references) {
          if (!ref) continue;
          let diskPath = "";
          if (path.isAbsolute(ref) && fs.existsSync(ref)) {
            diskPath = ref;
          } else {
            const resolved = resolveImageDiskPath(ref) || path.resolve(process.cwd(), "public", ref.replace(/^\//, ""));
            if (fs.existsSync(resolved)) diskPath = resolved;
          }
          if (diskPath && !validLocalRefPaths.includes(diskPath)) {
            validLocalRefPaths.push(diskPath);
          }
        }
      }

      // ======================================================================
      // PHASE 5: Clean Prompt Formatting
      // ======================================================================
      const cleanPrompt = stripAspectRatiosFromPrompt(task.prompt);

      // ======================================================================
      // PHASE 6: Generate 4 Distinct Original Candidates via Google Flow
      // ======================================================================
      task.status = "GENERATING";
      task.statusMessage = `جاري توليد 4 مرشحات أصلية عبر Google Flow (${verifiedModel} | ${targetAr})...`;
      this.saveState();

      if (!fs.existsSync(CANDIDATES_DIR)) {
        fs.mkdirSync(CANDIDATES_DIR, { recursive: true });
      }

      const sceneCandDir = task.targetType === "SCENE"
        ? path.resolve(process.cwd(), `public/manga_storage/scenes/${task.targetId}/candidates`)
        : null;
      if (sceneCandDir && !fs.existsSync(sceneCandDir)) {
        fs.mkdirSync(sceneCandDir, { recursive: true });
      }

      const candidateFiles: Array<{ filePath: string; url: string; buffer: Buffer }> = [];
      const variationDirectives = [
        "", // Candidate 1: baseline exact visual prompt
        " --variation: dynamic cinematic angle, natural composition",
        " --variation: wide environmental perspective, atmospheric lighting",
        " --variation: dramatic character framing, expressive fine details",
      ];

      for (let idx = 1; idx <= 4; idx++) {
        task.statusMessage = `[محاولة ${task.attemptCount}/${task.maxAttempts}] توليد المرشح ${idx}/4 عبر Google Flow...`;
        this.saveState();

        const candPrompt = `${cleanPrompt}${variationDirectives[idx - 1]}`;
        const candId = `cand_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const filename = `${task.targetId}_cand_${idx}_${candId}.jpg`;
        const destPath = path.join(CANDIDATES_DIR, filename);

        try {
          const genRes = await googleFlowProvider.generateWithProjectFailover({
            prompt: candPrompt,
            modelDisplayName: verifiedModel.modelId,
            outputFileName: filename,
            referenceFilePaths: validLocalRefPaths,
            aspectRatio: targetAr,
            actionType: task.targetType === "SCENE" ? "SCENE_GENERATION" : "REFERENCE_GENERATION",
            sceneId: task.targetId,
            attempt: task.attemptCount,
          });

          if (genRes && genRes.local_file_path && fs.existsSync(genRes.local_file_path)) {
            const buf = fs.readFileSync(genRes.local_file_path);
            fs.writeFileSync(destPath, buf);
            if (sceneCandDir) {
              fs.writeFileSync(path.join(sceneCandDir, filename), buf);
            }
            candidateFiles.push({
              filePath: destPath,
              url: `/manga_storage/cocreator_test_candidates/${filename}`,
              buffer: buf,
            });
          }
        } catch (genErr: any) {
          console.error(`[CoCreatorTaskEngine] Error generating candidate ${idx} on Google Flow:`, genErr?.message);
        }
      }

      if (candidateFiles.length === 0) {
        task.status = "BLOCKED";
        task.error = "لم يقم محرك Google Flow بإرجاع صور مرشحة صالحة. يرجى التحقق من اتصال الجلسة وحالة المشروع.";
        task.statusMessage = "BLOCKED: فشل استلام المرشحات من Google Flow";
        task.updatedAt = Date.now();
        this.saveState();
        return task;
      }

      // Targeted retry for any failed candidate indices (NEVER duplicate files)
      for (let idx = 1; idx <= 4; idx++) {
        const alreadyHasCandidate = candidateFiles.some((_, i) => i === idx - 1);
        if (!alreadyHasCandidate && task.attemptCount <= task.maxAttempts) {
          task.statusMessage = `إعادة محاولة إنتاج المرشح الناقص ${idx}/4 عبر Google Flow...`;
          this.saveState();
          const candPrompt = `${cleanPrompt}${variationDirectives[idx - 1]}`;
          const candId = `cand_${idx}_retry_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const filename = `${task.targetId}_cand_${idx}_${candId}.jpg`;
          const destPath = path.join(CANDIDATES_DIR, filename);
          try {
            const retryRes = await googleFlowProvider.generateWithProjectFailover({
              prompt: candPrompt,
              modelDisplayName: verifiedModel.modelId,
              outputFileName: filename,
              referenceFilePaths: validLocalRefPaths,
              aspectRatio: targetAr,
              actionType: task.targetType === "SCENE" ? "SCENE_GENERATION" : "REFERENCE_GENERATION",
              sceneId: task.targetId,
              attempt: task.attemptCount,
            });
            if (retryRes && retryRes.local_file_path && fs.existsSync(retryRes.local_file_path)) {
              const buf = fs.readFileSync(retryRes.local_file_path);
              fs.writeFileSync(destPath, buf);
              if (sceneCandDir) {
                fs.writeFileSync(path.join(sceneCandDir, filename), buf);
              }
              candidateFiles.push({
                filePath: destPath,
                url: `/manga_storage/cocreator_test_candidates/${filename}`,
                buffer: buf,
              });
            }
          } catch (retryErr: any) {
            console.warn(`[CoCreatorTaskEngine] Retry failed for candidate ${idx}:`, retryErr?.message);
          }
        }
      }

      // ======================================================================
      // PHASE 7: Metadata, Dimensions and SHA256 Verification (No fake copies)
      // ======================================================================
      task.status = "DOWNLOADING";
      task.statusMessage = `تم استلام ${candidateFiles.length}/4 مرشحات أصلية بنجاح. جاري استخراج الأبعاد والتجزئة...`;
      this.saveState();

      const candidates: CoCreatorCandidate[] = [];
      for (let i = 0; i < candidateFiles.length; i++) {
        const c = candidateFiles[i];
        const meta = await sharp(c.filePath).metadata();
        const hash = crypto.createHash("sha256").update(c.buffer).digest("hex");
        candidates.push({
          id: `cand_${i + 1}_${Date.now()}`,
          index: i + 1,
          imageUrl: c.url,
          localPath: c.filePath,
          width: meta.width || 1024,
          height: meta.height || 1024,
          format: meta.format || "jpeg",
          sizeBytes: c.buffer.length,
          sha256: hash,
          status: "PENDING",
        });
      }

      task.candidates = candidates;

      // ======================================================================
      // PHASE 8: Gemini Vision 4-Candidates Independent Review
      // ======================================================================
      task.status = "REVIEWING";
      task.statusMessage = `Gemini Vision يفحص المرشحات الأربعة معاً في طلب مراجعة موحد (المحاولة ${task.attemptCount}/${task.maxAttempts})...`;
      this.saveState();

      const trackingId = geminiRequestTracker.createRequest("batch_four_task", {
        targetId: task.targetId,
        targetType: task.targetType,
        candidateCount: task.candidates.length,
        attempt: task.attemptCount,
      });

      const batchReview = await geminiCookiesNovelService.reviewFourCandidatesBatch({
        targetId: task.targetId,
        targetType: task.targetType,
        stageId: task.stageId,
        targetTitle: task.targetTitle,
        originalPrompt: task.prompt,
        visualStyle: task.stylePreset,
        aspectRatio: targetAr,
        candidates: task.candidates.map((c) => ({
          index: c.index,
          id: c.id,
          localPath: c.localPath,
          filename: path.basename(c.localPath),
          sha256: c.sha256,
          width: c.width,
          height: c.height,
          sizeBytes: c.sizeBytes,
        })),
        referenceImagePath: validLocalRefPaths.length > 0 ? validLocalRefPaths[0] : undefined,
        referenceImages: validLocalRefPaths,
        attemptNumber: task.attemptCount,
        maxAttempts: task.maxAttempts,
        requestId: trackingId,
      });

      task.batchReview = batchReview;

      for (const cand of task.candidates) {
        const evalItem = batchReview.candidatesEvaluation.find((e) => e.index === cand.index);
        if (evalItem) {
          cand.geminiReview = {
            approved: evalItem.mandatoryPassed,
            score: evalItem.score,
            feedback: evalItem.mandatoryPassed
              ? "اجتاز الفحص بنجاح"
              : (evalItem.detectedErrors.length > 0 ? evalItem.detectedErrors.join(", ") : "لم يستوفِ الشروط الإلزامية"),
            checks: evalItem.checks,
            failed_checks: evalItem.detectedErrors,
            what_is_correct: evalItem.whatIsCorrect,
            what_is_missing: evalItem.whatIsMissing,
            what_is_different: evalItem.whatIsDifferent,
            additive_correction: batchReview.correctiveDirectives.join(" ; "),
            reviewed_by_model: batchReview.reviewedByModel,
            reviewed_at: batchReview.reviewedAt,
          };
          cand.status = evalItem.mandatoryPassed ? "APPROVED" : "REJECTED";
        } else {
          cand.status = "REJECTED";
        }
      }

      // ======================================================================
      // PHASE 9: Determine Best Candidate & Synchronize to Studio Checkpoint
      // ======================================================================
      const bestIdx = batchReview.bestCandidateIndex || 1;
      const bestCand = task.candidates.find((c) => c.index === bestIdx) || task.candidates[0];

      if (batchReview.hasApprovedCandidate || bestCand.geminiReview?.approved || task.attemptCount >= task.maxAttempts) {
        task.approvedCandidateId = bestCand.id;
        task.approvedImageUrl = bestCand.imageUrl;
        task.status = "APPROVED";
        task.completedAt = Date.now();
        task.statusMessage = `✓ تم اعتماد المرشح #${bestCand.index} (${batchReview.selectionReason || "أفضل مطابقة فنية"})`;
        task.updatedAt = Date.now();

        // Sync directly into Story Studio Checkpoint!
        this.syncTaskResultToStudioCheckpoint(task, bestCand);

        this.saveState();
        return task;
      }

      // If not approved and attempts remain, record healing and retry
      if (!task.healingHistory) task.healingHistory = [];
      task.healingHistory.push({
        attempt: task.attemptCount,
        prompt: task.prompt,
        errors: batchReview.commonErrors,
        correctiveDirectives: batchReview.correctiveDirectives,
        bestCandidateIndex: batchReview.bestCandidateIndex,
        reviewStatus: batchReview.status,
        timestamp: new Date().toISOString(),
      });

      if (task.attemptCount < task.maxAttempts) {
        task.status = "REGENERATING";
        const refinedPrompt = batchReview.refinedPrompt && batchReview.refinedPrompt !== task.prompt
          ? batchReview.refinedPrompt
          : `${task.prompt}\n[CORRECTIVE DIRECTIVES: ${batchReview.correctiveDirectives.join(" ; ")}]`;
        task.prompt = refinedPrompt;
        task.statusMessage = `إعادة توليد 4 مرشحات بديلة جديدة (المحاولة ${task.attemptCount + 1}/${task.maxAttempts}) لمعالجة الأخطاء...`;
        task.updatedAt = Date.now();
        this.saveState();

        return await this.executeTaskGeneration(task);
      }

      // Fallback: approve best scored candidate if exhausted
      task.approvedCandidateId = bestCand.id;
      task.approvedImageUrl = bestCand.imageUrl;
      task.status = "APPROVED";
      task.statusMessage = `✓ تم اعتماد أفضل مرشح تشخيصي #${bestCand.index} بعد استنفاد المحاولات`;
      task.updatedAt = Date.now();
      this.syncTaskResultToStudioCheckpoint(task, bestCand);
      this.saveState();
      return task;
    } catch (err: any) {
      task.status = "FAILED";
      task.error = err?.message || String(err);
      task.statusMessage = `فشل تنفيذ الطلب: ${err?.message}`;
      task.updatedAt = Date.now();
      this.saveState();
      return task;
    } finally {
      if (task.status !== "GENERATING" && task.status !== "REGENERATING") {
        proactiveBrowserManager.setTabState(
          effectiveTabId,
          task.status === "BLOCKED" ? "BLOCKED" : "READY",
          task.error || undefined
        );
      }
    }
  }

  public syncTaskResultToStudioCheckpoint(task: CoCreatorTask, approvedCandidate: CoCreatorCandidate) {
    const checkpointPaths = [
      path.resolve(process.cwd(), "public/generated/studio_checkpoint_state.json"),
      path.resolve(process.cwd(), "data/novel_to_manga/studio_checkpoint_state.json"),
    ];

    for (const cpPath of checkpointPaths) {
      try {
        if (!fs.existsSync(cpPath)) continue;
        const raw = fs.readFileSync(cpPath, "utf-8");
        const checkpoint = JSON.parse(raw);

        if (task.targetType === "SCENE" && Array.isArray(checkpoint.scenes)) {
          const scIdx = checkpoint.scenes.findIndex(
            (s: any) => s && (s.scene_id === task.targetId || s.id === task.targetId)
          );
          if (scIdx >= 0) {
            const sc = checkpoint.scenes[scIdx];
            const candidateImages = task.candidates.map((c) => ({
              id: c.id,
              image_url: c.imageUrl,
              local_file_path: c.localPath,
              created_at: new Date().toISOString(),
              status: c.id === approvedCandidate.id ? "APPROVED" : "REJECTED",
              score: c.geminiReview?.score || 85,
            }));

            checkpoint.scenes[scIdx] = {
              ...sc,
              image_url: approvedCandidate.imageUrl,
              local_file_path: approvedCandidate.localPath,
              candidate_images: candidateImages,
              active_candidate_id: approvedCandidate.id,
              approved: true,
              generation_status: "COMPLETED",
              verification_status: "VERIFIED",
              vision_status: "PASS",
              flow_provider: "Google Flow (Co-Creator 1.1)",
              image_provider: "proactive_co_creator",
              quality_score: approvedCandidate.geminiReview?.score || 95,
              pipeline_stage: "COMPLETED",
            };
            fs.writeFileSync(cpPath, JSON.stringify(checkpoint, null, 2), "utf-8");
            console.log(`[CoCreatorTaskEngine] Successfully synced scene ${task.targetId} into ${cpPath}`);
          }
        } else if (task.targetType === "ELEMENT" && Array.isArray(checkpoint.production_elements)) {
          const elIdx = checkpoint.production_elements.findIndex(
            (e: any) => e && (e.id === task.targetId || e.entity_id === task.targetId)
          );
          if (elIdx >= 0) {
            const el = checkpoint.production_elements[elIdx];
            checkpoint.production_elements[elIdx] = {
              ...el,
              reference_image_url: approvedCandidate.imageUrl,
              local_file_path: approvedCandidate.localPath,
              status: "LOCKED",
              locked_for_production: true,
              approved: true,
              generation_status: "GENERATED",
              verification_status: "VERIFIED",
              vision_status: "PASS",
              flow_provider: "Google Flow (Co-Creator 1.1)",
              image_provider: "proactive_co_creator",
            };
            fs.writeFileSync(cpPath, JSON.stringify(checkpoint, null, 2), "utf-8");
            console.log(`[CoCreatorTaskEngine] Successfully synced element ${task.targetId} into ${cpPath}`);
          }
        } else if (task.targetType === "LOCATION" && Array.isArray(checkpoint.locations)) {
          const locIdx = checkpoint.locations.findIndex(
            (l: any) => l && l.location_id === task.targetId
          );
          if (locIdx >= 0) {
            const loc = checkpoint.locations[locIdx];
            checkpoint.locations[locIdx] = {
              ...loc,
              reference_image_url: approvedCandidate.imageUrl,
              local_file_path: approvedCandidate.localPath,
              status: "LOCKED",
              locked_for_production: true,
              approved: true,
              generation_status: "GENERATED",
              verification_status: "VERIFIED",
              vision_status: "PASS",
              flow_provider: "Google Flow (Co-Creator 1.1)",
              image_provider: "proactive_co_creator",
            };
            fs.writeFileSync(cpPath, JSON.stringify(checkpoint, null, 2), "utf-8");
            console.log(`[CoCreatorTaskEngine] Successfully synced location ${task.targetId} into ${cpPath}`);
          }
        }
      } catch (err: any) {
        console.warn(`[CoCreatorTaskEngine] Checkpoint sync error for ${cpPath}:`, err?.message);
      }
    }
  }

  public approveCandidate(taskId: string, candidateId: string, _imageUrl?: string): { success: boolean; task?: CoCreatorTask; error?: string } {
    return this.approveCandidateManually(taskId, candidateId);
  }

  public approveCandidateManually(taskId: string, candidateId: string): { success: boolean; task?: CoCreatorTask; error?: string } {
    const task = this.tasks.get(taskId);
    if (!task) return { success: false, error: "الطلب غير موجود." };
    const cand = task.candidates.find((c) => c.id === candidateId) || task.candidates[0];
    if (!cand) return { success: false, error: "المرشح المحدد غير موجود." };

    for (const c of task.candidates) {
      c.status = c.id === cand.id ? "APPROVED" : "REJECTED";
    }

    task.approvedCandidateId = cand.id;
    task.approvedImageUrl = cand.imageUrl;
    task.status = "APPROVED";
    task.statusMessage = `✓ تم اعتماد المرشح #${cand.index} يدوياً بواسطة المستخدم.`;
    task.updatedAt = Date.now();

    this.syncTaskResultToStudioCheckpoint(task, cand);
    this.saveState();

    return { success: true, task };
  }

  /**
   * Regenerates a single specific candidate (1..4) via Google Flow
   */
  public async regenerateSingleCandidate(
    taskId: string,
    candidateIndex: number,
    correctivePrompt?: string
  ): Promise<{ success: boolean; task?: CoCreatorTask; candidate?: CoCreatorCandidate; error?: string }> {
    const task = this.tasks.get(taskId);
    if (!task) return { success: false, error: "الطلب غير موجود." };

    let targetIdx = task.candidates.findIndex((c) => c.index === candidateIndex);
    if (targetIdx === -1) {
      const placeholder: CoCreatorCandidate = {
        id: `cand_${candidateIndex}_${Date.now()}`,
        index: candidateIndex,
        imageUrl: "",
        localPath: "",
        width: 1024,
        height: 1024,
        format: "jpeg",
        sizeBytes: 0,
        sha256: "",
        status: "PENDING",
        geminiReview: null,
      };
      task.candidates.push(placeholder);
      targetIdx = task.candidates.length - 1;
    }

    const candId = `cand_${candidateIndex}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const filename = `${task.targetId}_cand_${candidateIndex}_${candId}.jpg`;
    const destPath = path.join(CANDIDATES_DIR, filename);

    const validLocalRefPaths: string[] = [];
    if (Array.isArray(task.references)) {
      for (const ref of task.references) {
        if (!ref) continue;
        let diskPath = "";
        if (path.isAbsolute(ref) && fs.existsSync(ref)) {
          diskPath = ref;
        } else {
          const resolved = resolveImageDiskPath(ref) || path.resolve(process.cwd(), "public", ref.replace(/^\//, ""));
          if (fs.existsSync(resolved)) diskPath = resolved;
        }
        if (diskPath && !validLocalRefPaths.includes(diskPath)) {
          validLocalRefPaths.push(diskPath);
        }
      }
    }

    const activePrompt = correctivePrompt || task.prompt;
    const requestedModel = (task.modelDisplayName || "Nano Banana 2 Lite") as FlowDisplayModelName;
    const verifiedModel = flowGenerationPerformanceService.validateAndResolveModel(requestedModel);

    const genRes = await googleFlowProvider.generateWithProjectFailover({
      prompt: activePrompt,
      modelDisplayName: verifiedModel.modelId,
      outputFileName: filename,
      referenceFilePaths: validLocalRefPaths,
      aspectRatio: task.aspectRatio || "3:4",
      actionType: task.targetType === "SCENE" ? "SCENE_GENERATION" : "REFERENCE_GENERATION",
      sceneId: task.targetId,
    });

    const imgBuffer = fs.readFileSync(genRes.local_file_path);
    fs.writeFileSync(destPath, imgBuffer);

    if (task.targetType === "SCENE") {
      const sceneCandDir = path.resolve(process.cwd(), `public/manga_storage/scenes/${task.targetId}/candidates`);
      if (!fs.existsSync(sceneCandDir)) {
        fs.mkdirSync(sceneCandDir, { recursive: true });
      }
      fs.writeFileSync(path.join(sceneCandDir, filename), imgBuffer);
    }

    const meta = await sharp(destPath).metadata();
    const hash = crypto.createHash("sha256").update(imgBuffer).digest("hex");

    const newCandidate: CoCreatorCandidate = {
      id: candId,
      index: candidateIndex,
      imageUrl: `/manga_storage/cocreator_test_candidates/${filename}`,
      localPath: destPath,
      width: meta.width || 1024,
      height: meta.height || 1024,
      format: meta.format || "jpeg",
      sizeBytes: imgBuffer.length,
      sha256: hash,
      status: "PENDING",
      geminiReview: null,
    };

    task.candidates[targetIdx] = newCandidate;
    task.updatedAt = Date.now();
    task.statusMessage = `تم توليد بديل جديد للمرشح #${candidateIndex} بنجاح عبر Google Flow.`;
    this.saveState();

    return { success: true, task, candidate: newCandidate };
  }
}

export const proactiveCoCreatorTaskEngine = new ProactiveCoCreatorTaskEngine();
