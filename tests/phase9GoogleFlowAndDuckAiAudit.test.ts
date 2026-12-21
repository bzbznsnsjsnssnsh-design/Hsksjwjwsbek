/**
 * Comprehensive Verification & Master Audit:
 * 1. Google Flow Cookies Authentication & Live Asset Retrieval
 * 2. Nano Banana 4 Models Mapping & Prompt Directives
 * 3. Retrieval Performance Instrumentation & Timing Calculations
 * 4. Real Duck.ai 5-Page Stop/Resume & Watchdog Isolation
 */

import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  GoogleFlowSession,
  loadDefaultGoogleFlowCookies,
} from "../server/googleFlowProvider.ts";
import {
  fetchRealFlowSessionContext,
  discoverRemoteFlowProjects,
  verifyRemoteFlowProjectAndAssets,
  downloadFlowImageBytes,
  formatFlowPromptWithDirectives,
  GOOGLE_FLOW_MODEL_NUM_MAP,
  GOOGLE_FLOW_ASPECT_ENUM_MAP,
} from "../server/googleFlowRpcClient.ts";
import {
  flowGenerationPerformanceService,
  resolveCanonicalFlowModelAndAspect,
} from "../server/flowGenerationPerformanceService.ts";
import { duckAiProvider } from "../server/duckAiProvider.ts";

export async function runComprehensiveAudit() {
  console.log("=========================================================================");
  console.log("   COMPREHENSIVE AUDIT: GOOGLE FLOW AUTH, NANO BANANA & DUCK.AI STOP/RESUME");
  console.log("=========================================================================");

  // ========================================================================
  // SECTION 1: GOOGLE FLOW COOKIES AUTHENTICATION & ASSET RETRIEVAL
  // ========================================================================
  console.log("\n--- SECTION 1: GOOGLE FLOW COOKIES AUTHENTICATION VALIDATION ---");

  // 1.1 Invalid / empty cookies handling
  const emptySession = new GoogleFlowSession("test_empty");
  const emptyParsed = emptySession.parseCredentials("");
  assert.strictEqual(emptyParsed.hasGoogleSession, false, "Empty cookies must have hasGoogleSession=false");
  assert.strictEqual(emptyParsed.sessionMode, "missing", "Empty credentials must set sessionMode='missing'");

  const badCtx = await fetchRealFlowSessionContext({});
  assert.strictEqual(badCtx.authenticated, false, "Empty cookies must produce authenticated=false");
  assert.strictEqual(badCtx.actionRequired, true, "Empty cookies must require action");
  assert.ok(badCtx.actionRequiredReason?.includes("كوكيز Google Flow مفقودة"), "Must provide clear Arabic error");
  console.log("  PASS 1.1: Empty cookies handled gracefully with accurate error reporting");

  // 1.2 Configured cookies validation from data/google_flow_cookies.txt
  const rawCookies = loadDefaultGoogleFlowCookies();
  assert.ok(rawCookies && rawCookies.length > 50, "data/google_flow_cookies.txt must exist and have content");

  const liveSession = new GoogleFlowSession("account_1");
  const parsed = liveSession.parseCredentials(rawCookies);
  assert.strictEqual(parsed.hasGoogleSession, true, "Session must have Google session keys");
  assert.strictEqual(parsed.hasFlowOsid, true, "Session must have flow.google.com OSID");
  assert.ok(parsed.secure1Psid, "Must have __Secure-1PSID");
  assert.ok(parsed.sapisid, "Must have SAPISID");
  console.log("  PASS 1.2: Netscape cookies parsed correctly with all required security keys");

  // 1.3 Live Session Context Fetch (Safe - no secrets logged)
  const t0 = Date.now();
  const ctx = await fetchRealFlowSessionContext(parsed.cookiesMap, "/", true);
  const authLatencyMs = Date.now() - t0;
  assert.strictEqual(ctx.authenticated, true, "Configured Google Flow cookies must authenticate successfully");
  assert.ok(ctx.xsrfToken, "Google Flow session must have XSRF token");
  assert.ok(ctx.buildLabel, "Google Flow session must have build label");
  assert.strictEqual(ctx.actionRequired, false, "No action required for valid session");
  console.log(`  PASS 1.3: Google Flow session authenticated live (Latency: ${authLatencyMs}ms, hasXsrf: true)`);

  // 1.4 Real Project Discovery
  const t1 = Date.now();
  const projects = await discoverRemoteFlowProjects(parsed.cookiesMap, ctx);
  const projectsLatencyMs = Date.now() - t1;
  assert.ok(projects.length >= 1, "Must discover at least 1 Google Flow project");
  console.log(`  PASS 1.4: Discovered ${projects.length} Google Flow projects in ${projectsLatencyMs}ms`);

  // 1.5 Asset Metadata Retrieval & Verification
  const targetProject = projects[0];
  const t2 = Date.now();
  const verifiedProject = await verifyRemoteFlowProjectAndAssets({
    flowProjectId: targetProject.flowProjectId,
    cookiesMap: parsed.cookiesMap,
    sessionContext: ctx,
  });
  const assetsLatencyMs = Date.now() - t2;
  assert.strictEqual(verifiedProject.projectVerified, true, "Target project must be verified");
  assert.ok(verifiedProject.assets.length > 0, "Target project must contain verified assets");
  console.log(`  PASS 1.5: Retrieved ${verifiedProject.assets.length} assets for project ${targetProject.flowProjectId} in ${assetsLatencyMs}ms`);

  // 1.6 Real Image Download & Binary Integrity Validation
  const assetWithUrl = verifiedProject.assets.find((a) => Boolean(a.imageUrl));
  assert.ok(assetWithUrl && assetWithUrl.imageUrl, "Must have an asset with an image URL");

  const t3 = Date.now();
  const imgBuffer = await downloadFlowImageBytes(assetWithUrl.imageUrl, parsed.cookiesMap, { timeoutMs: 30000 });
  const downloadLatencyMs = Date.now() - t3;
  assert.ok(imgBuffer && imgBuffer.length > 1000, "Downloaded image buffer must be valid size");

  const meta = await sharp(imgBuffer).metadata();
  assert.ok(["jpeg", "png", "webp"].includes(meta.format || ""), "Image format must be valid");
  assert.ok(meta.width && meta.width > 100 && meta.height && meta.height > 100, "Image dimensions must be valid");
  console.log(`  PASS 1.6: Downloaded real image (${imgBuffer.length} bytes, format: ${meta.format}, ${meta.width}x${meta.height}) in ${downloadLatencyMs}ms`);

  // ========================================================================
  // SECTION 2: FOUR NANO BANANA MODEL MAPPINGS & DIRECTIVES
  // ========================================================================
  console.log("\n--- SECTION 2: FOUR NANO BANANA MODEL MAPPINGS ---");

  const MODEL_TEST_CASES = [
    { input: "Nano Banana Pro", expectedInternalId: "GEM_PIX_2", expectedDirective: "Nano Banana Pro" },
    { input: "Nano Banana 2 Lite", expectedInternalId: "HARBOR_SEAL", expectedDirective: "Nano Banana 2 Lite" },
    { input: "Nano Banana 2.1", expectedInternalId: "BELUGA", expectedDirective: "Nano Banana 2.1" },
    { input: "Nano Banana 2", expectedInternalId: "beluga_display", expectedDirective: "Nano Banana 2" },
  ];

  for (const tc of MODEL_TEST_CASES) {
    const resolved = flowGenerationPerformanceService.validateAndResolveModel(tc.input, false);
    assert.strictEqual(
      resolved.internalModelId,
      tc.expectedInternalId,
      `Model "${tc.input}" must map to internal ID "${tc.expectedInternalId}"`
    );

    const formatted = formatFlowPromptWithDirectives("Dark anime battle scene", tc.input as any, "16:9");
    assert.ok(
      formatted.formattedPrompt.includes(tc.expectedDirective),
      `Formatted prompt for "${tc.input}" must include directive "${tc.expectedDirective}"`
    );
    assert.strictEqual(formatted.canonicalModel, tc.input);
    assert.strictEqual(formatted.canonicalAspect, "16:9");
    console.log(`  PASS 2: Model "${tc.input}" -> ID: "${resolved.internalModelId}" | Directive: "${tc.expectedDirective}" verified`);
  }

  // ModelNum Enum verification
  assert.strictEqual(GOOGLE_FLOW_MODEL_NUM_MAP[25].internalId, "GEM_PIX_2");
  assert.strictEqual(GOOGLE_FLOW_MODEL_NUM_MAP[31].internalId, "HARBOR_SEAL");
  assert.strictEqual(GOOGLE_FLOW_MODEL_NUM_MAP[36].internalId, "BELUGA");
  console.log("  PASS 2.5: Authoritative Google Flow ModelNum reverse mappings verified (25->GEM_PIX_2, 31->HARBOR_SEAL, 36->BELUGA)");

  // ========================================================================
  // SECTION 3: TIMING INSTRUMENTATION & RETRIEVAL PERFORMANCE
  // ========================================================================
  console.log("\n--- SECTION 3: TIMING INSTRUMENTATION & CALCULATION INTEGRITY ---");

  const testRec = flowGenerationPerformanceService.startTimingRecord({
    targetId: "test_scene_perf_01",
    targetType: "SCENE",
    modelId: "Nano Banana Pro",
    internalModelId: "GEM_PIX_2",
    requestedAspectRatio: "16:9",
  });

  const now = Date.now();
  testRec.flow_submit_start = now;
  testRec.flow_submit_end = now + 45;
  testRec.generation_end = now + 3200;
  testRec.asset_retrieval_start = now + 3200;
  testRec.asset_retrieval_end = now + 3580;
  testRec.image_ready = now + 3600;
  testRec.total_end = now + 3650;

  const finalized = flowGenerationPerformanceService.finalizeCalculations(testRec.record_id);
  assert.ok(finalized, "Timing record must finalize cleanly");
  assert.strictEqual(finalized.stage_a_submission_ms, 45, "Submission time must be 45ms");
  assert.strictEqual(finalized.stage_b_generation_ms, 3155, "Generation time must be 3155ms");
  assert.strictEqual(finalized.stage_e_download_ms, 380, "Download time must be 380ms");
  assert.strictEqual(finalized.stage_g_save_ms, 50, "Save time must be 50ms");
  assert.strictEqual(finalized.total_time, 3650, "Total time must be 3650ms");
  assert.strictEqual(finalized.flow_generation_time, 3200, "Flow generation time must be 3200ms");
  assert.strictEqual(finalized.application_overhead, 450, "Application overhead must be 450ms (total - generation)");
  console.log("  PASS 3: Timing instrumentation and 9-stage latency breakdown calculated accurately without overlap");

  // ========================================================================
  // SECTION 4: REAL DUCK.AI 5-PAGE STOP / RESUME SUBSYSTEM
  // ========================================================================
  console.log("\n--- SECTION 4: DUCK.AI 5-PAGE STOP & RESUME SYSTEM ---");

  // 4.1 Initial State Inspection
  const initialSlots = duckAiProvider.getPagesStatus();
  assert.strictEqual(initialSlots.length, 5, "Duck.ai provider must manage exactly 5 page slots");
  console.log(`  PASS 4.1: Initial 5 slots present: ${initialSlots.map((s) => s.id).join(", ")}`);

  // 4.2 Enqueue simulated task to verify queue preservation
  duckAiProvider.pauseDispatcher(); // Pause so it stays in queue
  duckAiProvider.batchQueueSceneTasks([
    {
      sceneId: "scene_test_preserve_queue",
      prompt: "Test manhwa warrior prompt",
    },
  ]);
  const queueBeforeStop = duckAiProvider.getDashboardStatus().pendingQueue;
  assert.ok(queueBeforeStop.some((t) => t.sceneId === "scene_test_preserve_queue"), "Task must be in queue");

  // 4.3 Trigger stopAllDuckPages()
  console.log("  Executing stopAllDuckPages()...");
  const stopResult = await duckAiProvider.stopAllDuckPages();
  assert.strictEqual(stopResult.success, true, "stopAllDuckPages must return success");
  assert.strictEqual(stopResult.status, "STOPPED", "Subsystem status must be STOPPED");
  assert.strictEqual(stopResult.stoppedCount, 5, "Must report 5 pages stopped");

  const stoppedSlots = duckAiProvider.getPagesStatus();
  for (const s of stoppedSlots) {
    assert.strictEqual(s.canonicalStatus, "CLOSED", `Slot ${s.id} must have canonicalStatus=CLOSED when stopped`);
    assert.strictEqual(s.isBusy, false, `Slot ${s.id} must not be busy`);
  }
  assert.strictEqual(duckAiProvider.isSubsystemStoppedState(), true, "Subsystem stopped flag must be true");
  console.log("  PASS 4.3: stopAllDuckPages() closed all 5 page slots and transitioned subsystem to STOPPED");

  // 4.4 Verify queue preservation after stop
  const queueAfterStop = duckAiProvider.getDashboardStatus().pendingQueue;
  assert.ok(
    queueAfterStop.some((t) => t.sceneId === "scene_test_preserve_queue"),
    "Pending tasks must be preserved in queue after stop"
  );
  console.log("  PASS 4.4: Task queue preserved across stop operation");

  // 4.5 Verify Watchdog and Keep-Alive Suppression
  console.log("  Verifying watchdog and keep-alive suppression while stopped (1.5s check)...");
  await new Promise((r) => setTimeout(r, 1500));
  const slotsAfterWait = duckAiProvider.getPagesStatus();
  for (const s of slotsAfterWait) {
    assert.strictEqual(s.canonicalStatus, "CLOSED", `Slot ${s.id} must remain CLOSED during watchdog intervals`);
  }
  assert.strictEqual(duckAiProvider.getSubsystemStatus(), "STOPPED", "Subsystem must remain STOPPED");
  console.log("  PASS 4.5: Watchdog and keep-alive strictly suppressed; no pages revived while stopped");

  // 4.6 Verify Idempotence of repeated stop
  const secondStopResult = await duckAiProvider.stopAllDuckPages();
  assert.strictEqual(secondStopResult.success, true, "Repeated stop must be idempotent and succeed");
  assert.strictEqual(secondStopResult.status, "STOPPED", "Status must remain STOPPED");
  console.log("  PASS 4.6: Repeated stop call is safe and idempotent");

  // 4.7 Verify Google Flow Isolation (Google Flow must remain 100% operational while Duck.ai is stopped)
  const flowCtxDuringDuckStop = await fetchRealFlowSessionContext(parsed.cookiesMap, "/", false);
  assert.strictEqual(flowCtxDuringDuckStop.authenticated, true, "Google Flow session must NOT be interrupted by Duck.ai stop");
  assert.ok(flowCtxDuringDuckStop.xsrfToken, "Google Flow XSRF token must remain valid");
  console.log("  PASS 4.7: Google Flow operations and session 100% unaffected by Duck.ai stop state");

  // 4.8 Resume Duck.ai Pages
  console.log("  Executing resumeAllDuckPages()...");
  const resumeResult = await duckAiProvider.resumeAllDuckPages();
  assert.strictEqual(resumeResult.success, true, "resumeAllDuckPages must succeed");
  assert.strictEqual(resumeResult.status, "RUNNING", "Subsystem status must be RUNNING");
  assert.strictEqual(duckAiProvider.isSubsystemStoppedState(), false, "Subsystem stopped flag must be false");

  const resumedSlots = duckAiProvider.getPagesStatus();
  for (const s of resumedSlots) {
    assert.strictEqual(s.canonicalStatus, "IDLE", `Slot ${s.id} must transition to IDLE upon resume`);
  }
  console.log("  PASS 4.8: resumeAllDuckPages() restored subsystem status to RUNNING");

  // Clean up test tasks
  duckAiProvider.cancelAllTasks();

  console.log("\n=========================================================================");
  console.log("   ALL COMPREHENSIVE AUDIT TESTS PASSED WITH 100% EVIDENCE!            ");
  console.log("=========================================================================");
}

runComprehensiveAudit().catch((err) => {
  console.error("\n❌ Audit Test Failure:", err?.message || err);
  process.exit(1);
});
