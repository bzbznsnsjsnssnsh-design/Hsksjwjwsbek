/**
 * Gemini Request Lifecycle & Reliability Tracker
 * Provides end-to-end observability with unique requestId across UI, Server, Lock Queue, and Gemini Cookies.
 */

export type GeminiTrackingStage =
  | "UI_TRIGGERED"
  | "HTTP_REQUEST_SENT"
  | "SERVER_REQUEST_RECEIVED"
  | "COOKIE_SESSION_CHECKED"
  | "QUEUE_ENTERED"
  | "GEMINI_REQUEST_STARTED"
  | "GEMINI_RESPONSE_RECEIVED"
  | "RESULT_RETURNED_TO_UI"
  | "COMPLETED"
  | "FAILED"
  | "TIMEOUT"
  | "AUTH_REQUIRED";

export type GeminiTrackingStatus =
  | "QUEUED"
  | "PREPARING"
  | "SENDING"
  | "WAITING_RESPONSE"
  | "COMPLETED"
  | "FAILED"
  | "TIMEOUT"
  | "AUTH_REQUIRED";

export interface GeminiTrackingEvent {
  stage: GeminiTrackingStage;
  timestamp: number;
  message: string;
  detail?: string;
  elapsedMs: number;
}

export interface GeminiRequestTrace {
  requestId: string;
  targetId: string;
  targetType: string;
  provider: "gemini_cookies" | "gemini_api";
  modelUsed?: string;
  status: GeminiTrackingStatus;
  humanStatus: string;
  createdAt: number;
  updatedAt: number;
  totalDurationMs?: number;
  events: GeminiTrackingEvent[];
  error?: string;
  candidateCount?: number;
  bestCandidateIndex?: number | null;
  bestCandidateId?: string | null;
}

const HUMAN_STATUS_MAP: Record<GeminiTrackingStatus, string> = {
  QUEUED: "في انتظار التنفيذ (طابور العمليات)",
  PREPARING: "جارٍ تجهيز الصور وإعداد البصمات الإلكترونية",
  SENDING: "جارٍ إرسال الطلب إلى Gemini Cookies",
  WAITING_RESPONSE: "وصل الطلب إلى Gemini Cookies، وفي انتظار النتيجة",
  COMPLETED: "اكتملت المراجعة واعتماد التقييم",
  FAILED: "فشل الإرسال أو معالجة الاستجابة",
  TIMEOUT: "انتهت مهلة الانتظار",
  AUTH_REQUIRED: "جلسة Gemini Cookies تحتاج إلى معالجة أو تحديث",
};

class GeminiRequestTrackerService {
  private traces = new Map<string, GeminiRequestTrace>();
  private readonly MAX_TRACES = 200;

  public createTrace(params: {
    requestId?: string;
    targetId: string;
    targetType: string;
    provider?: "gemini_cookies" | "gemini_api";
    candidateCount?: number;
  }): GeminiRequestTrace {
    const requestId =
      params.requestId && params.requestId.trim()
        ? params.requestId.trim()
        : `req_gem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const now = Date.now();
    const trace: GeminiRequestTrace = {
      requestId,
      targetId: params.targetId,
      targetType: params.targetType,
      provider: params.provider || "gemini_cookies",
      status: "PREPARING",
      humanStatus: HUMAN_STATUS_MAP.PREPARING,
      createdAt: now,
      updatedAt: now,
      candidateCount: params.candidateCount || 4,
      events: [
        {
          stage: "SERVER_REQUEST_RECEIVED",
          timestamp: now,
          message: "استقبل الخادم طلب المراجعة وبدأ في التحقق من المدخلات",
          elapsedMs: 0,
        },
      ],
    };

    if (this.traces.size >= this.MAX_TRACES) {
      const oldestKey = this.traces.keys().next().value;
      if (oldestKey) this.traces.delete(oldestKey);
    }

    this.traces.set(requestId, trace);
    return trace;
  }

  public createRequest(
    targetTypeOrId: string,
    metadata?: { targetId?: string; targetType?: string; candidateCount?: number; attempt?: number }
  ): string {
    const trace = this.createTrace({
      targetId: metadata?.targetId || targetTypeOrId,
      targetType: metadata?.targetType || targetTypeOrId,
      candidateCount: metadata?.candidateCount || 4,
    });
    return trace.requestId;
  }

  public setSuccess(
    requestId: string,
    result?: { modelUsed?: string; bestCandidateIndex?: number | null; bestCandidateId?: string | null; verified?: boolean }
  ): GeminiRequestTrace | null {
    return this.setCompleted(requestId, {
      modelUsed: result?.modelUsed || "Gemini Vision",
      bestCandidateIndex: result?.bestCandidateIndex,
      bestCandidateId: result?.bestCandidateId,
    });
  }

  public recordEvent(
    requestId: string,
    stage: GeminiTrackingStage,
    message: string,
    detail?: string
  ): GeminiRequestTrace | null {
    const trace = this.traces.get(requestId);
    if (!trace) return null;

    const now = Date.now();
    const elapsedMs = now - trace.createdAt;

    trace.events.push({
      stage,
      timestamp: now,
      message,
      detail,
      elapsedMs,
    });
    trace.updatedAt = now;

    // Map stage to high-level status
    switch (stage) {
      case "QUEUE_ENTERED":
        trace.status = "QUEUED";
        break;
      case "COOKIE_SESSION_CHECKED":
      case "SERVER_REQUEST_RECEIVED":
        trace.status = "PREPARING";
        break;
      case "GEMINI_REQUEST_STARTED":
        trace.status = "WAITING_RESPONSE";
        break;
      case "GEMINI_RESPONSE_RECEIVED":
      case "RESULT_RETURNED_TO_UI":
      case "COMPLETED":
        trace.status = "COMPLETED";
        trace.totalDurationMs = elapsedMs;
        break;
      case "FAILED":
        trace.status = "FAILED";
        trace.totalDurationMs = elapsedMs;
        if (detail) trace.error = detail;
        break;
      case "TIMEOUT":
        trace.status = "TIMEOUT";
        trace.totalDurationMs = elapsedMs;
        if (detail) trace.error = detail;
        break;
      case "AUTH_REQUIRED":
        trace.status = "AUTH_REQUIRED";
        trace.totalDurationMs = elapsedMs;
        if (detail) trace.error = detail;
        break;
    }

    trace.humanStatus = HUMAN_STATUS_MAP[trace.status] || trace.status;
    return trace;
  }

  public setCompleted(
    requestId: string,
    result: {
      modelUsed?: string;
      bestCandidateIndex?: number | null;
      bestCandidateId?: string | null;
    }
  ): GeminiRequestTrace | null {
    const trace = this.traces.get(requestId);
    if (!trace) return null;

    trace.modelUsed = result.modelUsed;
    trace.bestCandidateIndex = result.bestCandidateIndex;
    trace.bestCandidateId = result.bestCandidateId;
    return this.recordEvent(
      requestId,
      "COMPLETED",
      `اكتملت المراجعة بنجاح عبر ${result.modelUsed || "Gemini"}`,
      result.bestCandidateIndex ? `تم اختيار المرشح #${result.bestCandidateIndex}` : undefined
    );
  }

  public setError(
    requestId: string,
    stage: "FAILED" | "TIMEOUT" | "AUTH_REQUIRED",
    errorMsg: string
  ): GeminiRequestTrace | null {
    const trace = this.traces.get(requestId);
    if (!trace) return null;

    trace.error = errorMsg;
    return this.recordEvent(requestId, stage, errorMsg, errorMsg);
  }

  public getTrace(requestId: string): GeminiRequestTrace | null {
    return this.traces.get(requestId) || null;
  }

  public getRecentTraces(limit: number = 25): GeminiRequestTrace[] {
    const all = Array.from(this.traces.values());
    all.sort((a, b) => b.updatedAt - a.updatedAt);
    return all.slice(0, limit);
  }
}

export const geminiRequestTracker = new GeminiRequestTrackerService();
