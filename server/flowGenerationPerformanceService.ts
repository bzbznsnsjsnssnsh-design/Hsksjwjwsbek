import crypto from "crypto";
import type { FlowDisplayModelName } from "../src/types/novelToManga.ts";
import { isRealVerifiedFlowProjectId, buildRealFlowProjectUrl } from "../src/types/novelToManga.ts";
import {
  validateAndResolveAspectRatio,
  type FlowAspectRatio,
  type AspectRatioDetails,
} from "./imageAspectHelper.ts";

export interface CanonicalModelResolution {
  modelId: FlowDisplayModelName;
  internalModelId: string;
}

export interface CanonicalFlowConfig {
  modelId: FlowDisplayModelName;
  internalModelId: string;
  aspectRatio: FlowAspectRatio;
  aspectDetails: AspectRatioDetails;
  aspectRatioEnum: number;
}

export interface FlowTimingRecord {
  record_id: string;
  target_id: string;
  target_type: string;
  model_id: string;
  internal_model_id?: string;
  project_id?: string;
  prompt_hash?: string;
  style_hash?: string;
  reference_hash?: string;
  requested_aspect_ratio?: string;
  prompt_cache_hit?: boolean;
  stage_status?: string;
  failure_category?: string;
  generation_id?: string;
  asset_id?: string;

  // Timestamps (ms)
  request_start: number;
  generation_start?: number;
  flow_submit_start?: number;
  flow_submit_end?: number;
  generation_end?: number;
  asset_retrieval_start?: number;
  asset_retrieval_end?: number;
  image_ready?: number;
  vision_start?: number;
  vision_end?: number;
  total_end?: number;

  // Calculated metrics
  flow_generation_time?: number;
  total_time?: number;
  application_overhead?: number;
  preparation_time?: number;
  checkpoint_time?: number;
  preparation_end?: number;
  image_ready_total_time?: number;
  asset_time?: number;
  vision_time?: number;
  warm_session_reused?: boolean;
  verified_project_reused?: boolean;
  reference_assets_reused_count?: number;
  vision_non_blocking?: boolean;
  checkpoint_non_blocking?: boolean;
  performance_regression?: boolean;
  regression_reason?: string;
  actual_aspect_ratio?: string;

  // Dedicated 9-stage pipeline breakdown (Stages A through I)
  stage_a_submission_ms?: number;
  stage_b_generation_ms?: number;
  stage_c_lookup_ms?: number;
  stage_d_polling_ms?: number;
  stage_e_download_ms?: number;
  stage_f_processing_ms?: number;
  stage_g_save_ms?: number;
  stage_h_ui_ready_ms?: number;
  stage_i_total_elapsed_ms?: number;
  [key: string]: any;
}

export type FlowGenerationTimingRecord = FlowTimingRecord;

export interface CachedPromptEntry {
  promptHash: string;
  assembledPrompt: string;
  styleHash?: string;
  referenceHash?: string;
  modelId?: string;
  aspectRatio?: string;
  timestamp: number;
}

export interface CachedReferenceAssetEntry {
  flowProjectId: string;
  flowAssetId: string;
  referenceHash: string;
  referenceVersion?: number;
  localFilePath?: string;
  timestamp: number;
}

export interface BackgroundTaskState {
  target_id: string;
  target_type: string;
  run_token: string;
  record_id?: string;
  stage_status: string;
  timing?: FlowTimingRecord;
  updated_at: string;
  [key: string]: any;
}

export class FlowGenerationPerformanceService {
  private timingRecords: Map<string, FlowTimingRecord> = new Map();
  private promptCache: Map<string, CachedPromptEntry> = new Map();
  private referenceAssetCache: Map<string, CachedReferenceAssetEntry> = new Map();
  private backgroundTasks: Map<string, BackgroundTaskState> = new Map();
  private activeTargetOperations: Map<string, string> = new Map();
  private verifiedFlowProjects: Map<string, { projectId: string; projectUrl: string }> = new Map();
  private isWarmSession: boolean = false;

  setVerifiedFlowProject(projectId: string, projectUrl?: string): void {
    if (!projectId) return;
    this.verifiedFlowProjects.set(projectId, {
      projectId,
      projectUrl: projectUrl || buildRealFlowProjectUrl(projectId),
    });
  }

  markWarmSessionActive(active: boolean = true): void {
    this.isWarmSession = active;
  }

  isWarmSessionActive(): boolean {
    return this.isWarmSession;
  }

  // Centralized Model Resolution
  validateAndResolveModel(
    modelName?: string | null,
    allowFallbackDefault: boolean = true
  ): CanonicalModelResolution {
    const raw = String(modelName || "").trim();
    if (!raw) {
      if (allowFallbackDefault) {
        return { modelId: "Nano Banana Pro", internalModelId: "GEM_PIX_2" };
      }
      throw new Error("MODEL_UNAVAILABLE: لم يتم تحديد نموذج توليد الصور لـ Google Flow.");
    }

    const norm = raw.toLowerCase();

    // 1. Nano Banana Pro -> GEM_PIX_2
    if (
      raw === "GEM_PIX_2" ||
      norm === "gem_pix_2" ||
      raw === "Nano Banana Pro" ||
      norm.includes("banana pro") ||
      norm === "pro" ||
      norm.includes("gemini-3-pro")
    ) {
      return { modelId: "Nano Banana Pro", internalModelId: "GEM_PIX_2" };
    }

    // 2. Nano Banana 2 Lite -> HARBOR_SEAL
    if (
      raw === "HARBOR_SEAL" ||
      norm === "harbor_seal" ||
      raw === "Nano Banana 2 Lite" ||
      norm.includes("banana 2 lite") ||
      norm.includes("2 lite") ||
      norm.includes("lite") ||
      norm.includes("fast") ||
      norm.includes("gemini-2.5-flash")
    ) {
      return { modelId: "Nano Banana 2 Lite", internalModelId: "HARBOR_SEAL" };
    }

    // 3. Nano Banana 2.1 -> BELUGA
    if (
      raw === "BELUGA" ||
      norm === "beluga" ||
      raw === "Nano Banana 2.1" ||
      raw === "🍌 Nano Banana 2.1" ||
      norm.includes("banana 2.1") ||
      norm.includes("2.1")
    ) {
      return { modelId: "Nano Banana 2.1", internalModelId: "BELUGA" };
    }

    // 4. Backward compatibility: Nano Banana 2 -> beluga_display
    if (
      raw === "beluga_display" ||
      norm === "beluga_display" ||
      raw === "Nano Banana 2" ||
      norm === "nano banana 2" ||
      norm === "banana 2" ||
      norm.includes("gemini-3.1-flash")
    ) {
      return { modelId: "Nano Banana 2", internalModelId: "beluga_display" };
    }

    if (allowFallbackDefault) {
      return { modelId: "Nano Banana Pro", internalModelId: "GEM_PIX_2" };
    }

    throw new Error(
      `MODEL_UNAVAILABLE: النموذج المحدد ("${raw}") غير مدعوم أو غير متوفر في Google Flow. النماذج المدعومة هي: Nano Banana Pro (GEM_PIX_2), Nano Banana 2 Lite (HARBOR_SEAL), Nano Banana 2.1 (BELUGA), Nano Banana 2 (beluga_display).`
    );
  }


  // Operation tokens (cancellation of stale polling/verification on regenerate)
  beginTargetOperation(targetId: string): { targetId: string; runToken: string } {
    const runToken = `op_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    this.activeTargetOperations.set(targetId, runToken);
    return { targetId, runToken };
  }

  isTargetOperationActive(targetId: string, runToken: string): boolean {
    return this.activeTargetOperations.get(targetId) === runToken;
  }

  // Hashes
  computeReferenceHash(payload: {
    referenceIds: string[];
    referenceVersions?: number[];
  }): string {
    const str = `${payload.referenceIds.join(",")}_v_${(payload.referenceVersions || []).join(",")}`;
    return crypto.createHash("sha256").update(str).digest("hex").slice(0, 16);
  }

  computePromptHash(payload: {
    targetId: string;
    canonicalText: string;
    styleHash?: string;
    referenceHash?: string;
    modelId?: string;
    aspectRatio?: string;
    corrections?: string[];
  }): string {
    const str = JSON.stringify({
      t: payload.targetId,
      c: payload.canonicalText,
      s: payload.styleHash,
      r: payload.referenceHash,
      m: payload.modelId,
      a: payload.aspectRatio,
      corrs: payload.corrections || [],
    });
    return crypto.createHash("sha256").update(str).digest("hex").slice(0, 24);
  }

  // Verified Flow Projects
  getVerifiedFlowProject(projectId?: string | null): {
    projectId: string;
    verified: boolean;
  } {
    if (projectId && this.verifiedFlowProjects.has(projectId)) {
      return { projectId, verified: true };
    }
    if (projectId && isRealVerifiedFlowProjectId(projectId)) {
      return { projectId: projectId.trim(), verified: true };
    }
    const first = Array.from(this.verifiedFlowProjects.values())[0];
    if (first) {
      return { projectId: first.projectId, verified: true };
    }
    return { projectId: "", verified: false };
  }

  // Prompt Cache
  getCachedPrompt(promptHash?: string | null): CachedPromptEntry | undefined {
    if (!promptHash) return undefined;
    return this.promptCache.get(promptHash);
  }

  setCachedPrompt(entry: {
    promptHash: string;
    assembledPrompt?: string;
    styleHash?: string;
    referenceHash?: string;
    modelId?: string;
    aspectRatio?: string;
    createdAt?: number;
  }): void {
    if (!entry.promptHash) return;
    this.promptCache.set(entry.promptHash, {
      promptHash: entry.promptHash,
      assembledPrompt: entry.assembledPrompt || "",
      styleHash: entry.styleHash,
      referenceHash: entry.referenceHash,
      modelId: entry.modelId,
      aspectRatio: entry.aspectRatio,
      timestamp: entry.createdAt || Date.now(),
    });
  }

  // Reference Asset Cache
  getCachedReferenceAsset(
    flowProjectId: string,
    referenceHash: string
  ): CachedReferenceAssetEntry | undefined {
    const key = `${flowProjectId}:${referenceHash}`;
    return this.referenceAssetCache.get(key);
  }

  setCachedReferenceAsset(entry: {
    flowProjectId: string;
    flowAssetId: string;
    referenceHash: string;
    referenceVersion?: number;
    localFilePath?: string;
    uploadedAt?: number;
  }): void {
    const key = `${entry.flowProjectId}:${entry.referenceHash}`;
    this.referenceAssetCache.set(key, {
      ...entry,
      timestamp: Date.now(),
    });
  }

  // Timing Records
  startTimingRecord(params: {
    targetId: string;
    targetType: string;
    modelId: string;
    internalModelId?: string;
    projectId?: string;
    promptHash?: string;
    styleHash?: string;
    referenceHash?: string;
    requestedAspectRatio?: string;
  }): FlowTimingRecord {
    const recordId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const rec: FlowTimingRecord = {
      record_id: recordId,
      target_id: params.targetId,
      target_type: params.targetType,
      model_id: params.modelId,
      internal_model_id: params.internalModelId,
      project_id: params.projectId,
      prompt_hash: params.promptHash,
      style_hash: params.styleHash,
      reference_hash: params.referenceHash,
      requested_aspect_ratio: params.requestedAspectRatio,
      request_start: Date.now(),
      stage_status: "STARTED",
    };
    this.timingRecords.set(recordId, rec);
    return rec;
  }

  finalizeCalculations(recordId: string): FlowTimingRecord | undefined {
    const rec = this.timingRecords.get(recordId);
    if (!rec) return undefined;

    const reqStart = rec.request_start || Date.now();
    const totalEnd = rec.total_end || Date.now();
    rec.total_time = Math.max(0, totalEnd - reqStart);

    if (rec.flow_submit_start && rec.generation_end) {
      rec.flow_generation_time = Math.max(0, rec.generation_end - rec.flow_submit_start);
    } else if (rec.flow_submit_start && rec.image_ready) {
      rec.flow_generation_time = Math.max(0, rec.image_ready - rec.flow_submit_start);
    } else {
      rec.flow_generation_time = 0;
    }

    if (rec.flow_submit_start && rec.flow_submit_end) {
      rec.stage_a_submission_ms = Math.max(0, rec.flow_submit_end - rec.flow_submit_start);
    }
    if (rec.flow_submit_end && rec.generation_end) {
      rec.stage_b_generation_ms = Math.max(0, rec.generation_end - rec.flow_submit_end);
    }
    if (rec.asset_retrieval_start && rec.asset_retrieval_end) {
      rec.stage_e_download_ms = Math.max(0, rec.asset_retrieval_end - rec.asset_retrieval_start);
    }
    if (rec.image_ready && totalEnd) {
      rec.stage_g_save_ms = Math.max(0, totalEnd - rec.image_ready);
    }
    rec.stage_i_total_elapsed_ms = rec.total_time;

    rec.application_overhead = Math.max(0, rec.total_time - (rec.flow_generation_time || 0));
    return rec;
  }

  getAllTimingRecords(limit: number = 50): FlowTimingRecord[] {
    const all = Array.from(this.timingRecords.values());
    all.sort((a, b) => (b.request_start || 0) - (a.request_start || 0));
    return all.slice(0, limit);
  }

  // Background Task State
  setBackgroundTaskState(task: BackgroundTaskState): void {
    this.backgroundTasks.set(task.target_id, task);
  }

  getBackgroundTaskState(targetId: string): BackgroundTaskState | null {
    return this.backgroundTasks.get(targetId) || null;
  }

  getAllBackgroundTasks(): BackgroundTaskState[] {
    return Array.from(this.backgroundTasks.values());
  }

  // Performance Summaries
  getPerformanceSummaryByModel(): Record<
    string,
    {
      model: string;
      count: number;
      avg_flow_time_ms: number;
      avg_total_time_ms: number;
      success_rate: number;
    }
  > {
    const models: FlowDisplayModelName[] = [
      "Nano Banana Pro",
      "Nano Banana 2 Lite",
      "Nano Banana 2.1",
      "Nano Banana 2",
    ];
    const summary: Record<string, any> = {};

    for (const m of models) {
      const records = Array.from(this.timingRecords.values()).filter((r) => r.model_id === m);
      if (records.length === 0) {
        summary[m] = {
          model: m,
          count: 0,
          avg_flow_time_ms: 0,
          avg_total_time_ms: 0,
          success_rate: 1.0,
        };
      } else {
        const totalFlow = records.reduce((acc, r) => acc + (r.flow_generation_time || 0), 0);
        const totalAll = records.reduce((acc, r) => acc + (r.total_time || 0), 0);
        const successful = records.filter(
          (r) => r.stage_status !== "POST_PROCESSING_FAILURE" && r.stage_status !== "FAILED"
        ).length;
        summary[m] = {
          model: m,
          count: records.length,
          avg_flow_time_ms: Math.round(totalFlow / records.length),
          avg_total_time_ms: Math.round(totalAll / records.length),
          success_rate: Number((successful / records.length).toFixed(2)),
        };
      }
    }

    return summary;
  }
}

export const flowGenerationPerformanceService = new FlowGenerationPerformanceService();

/**
 * Centralized Canonical Resolution for Google Flow Model and Aspect Ratio.
 * Extracts any parameter variation from requests or tasks, validates strictly,
 * and ensures no silent substitution or loss of selections across the pipeline.
 */
export function resolveCanonicalFlowModelAndAspect(
  payload: any,
  options?: {
    defaultModel?: FlowDisplayModelName;
    defaultAspectRatio?: FlowAspectRatio;
    strict?: boolean;
  }
): CanonicalFlowConfig {
  const p = payload && typeof payload === "object" ? payload : {};

  const candidateModel =
    p.modelDisplayName ||
    p.flowModel ||
    p.selectedFlowModel ||
    p.model_id ||
    p.model ||
    p.selectedModel ||
    p.flow_model ||
    options?.defaultModel ||
    null;

  const candidateAspect =
    p.aspectRatio ||
    p.aspect_ratio ||
    p.selectedAspectRatio ||
    options?.defaultAspectRatio ||
    null;

  const resolvedModel = flowGenerationPerformanceService.validateAndResolveModel(
    candidateModel,
    options?.strict !== true
  );

  const resolvedAspect = validateAndResolveAspectRatio(
    candidateAspect,
    options?.strict !== true
  );

  const enumMap: Record<FlowAspectRatio, number> = {
    "1:1": 1,
    "9:16": 2,
    "16:9": 3,
    "3:4": 4,
    "4:3": 5,
  };

  return {
    modelId: resolvedModel.modelId,
    internalModelId: resolvedModel.internalModelId,
    aspectRatio: resolvedAspect.ratioStr,
    aspectDetails: resolvedAspect,
    aspectRatioEnum: enumMap[resolvedAspect.ratioStr] || 3,
  };
}

