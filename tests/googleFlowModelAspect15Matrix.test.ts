/**
 * Comprehensive Automated Verification Suite:
 * Google Flow 15-Combination Matrix (3 Models x 5 Aspect Ratios)
 * + Backward Compatibility (Nano Banana 2)
 * + Request Construction, Task Persistence, Retry Preservation, and Strict Validation
 */

import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import {
  flowGenerationPerformanceService,
  resolveCanonicalFlowModelAndAspect,
} from "../server/flowGenerationPerformanceService.ts";
import {
  validateAndResolveAspectRatio,
  SUPPORTED_ASPECT_RATIOS,
  type FlowAspectRatio,
} from "../server/imageAspectHelper.ts";
import {
  formatFlowPromptWithDirectives,
  GOOGLE_FLOW_MODEL_NUM_MAP,
  GOOGLE_FLOW_ASPECT_ENUM_MAP,
} from "../server/googleFlowRpcClient.ts";
import { FlowBackgroundTaskEngine } from "../server/flowBackgroundTaskEngine.ts";
import { ParallelProductionOrchestrator } from "../server/parallelProductionOrchestrator.ts";
import type { FlowDisplayModelName } from "../src/types/novelToManga.ts";

export async function run15CombinationMatrixSuite() {
  console.log("======================================================================");
  console.log("   GOOGLE FLOW MODEL & ASPECT RATIO 15-COMBINATION MATRIX TEST SUITE   ");
  console.log("======================================================================");

  const REQUIRED_MODELS: Array<{
    displayName: FlowDisplayModelName;
    expectedInternalId: string;
    expectedModelNum: number;
  }> = [
    { displayName: "Nano Banana Pro", expectedInternalId: "GEM_PIX_2", expectedModelNum: 25 },
    { displayName: "Nano Banana 2 Lite", expectedInternalId: "HARBOR_SEAL", expectedModelNum: 31 },
    { displayName: "Nano Banana 2.1", expectedInternalId: "BELUGA", expectedModelNum: 36 },
  ];

  const REQUIRED_ASPECT_RATIOS: Array<{
    ratio: FlowAspectRatio;
    expectedAspectEnum: number;
    expectedNativeDimensions: { width: number; height: number };
  }> = [
    { ratio: "16:9", expectedAspectEnum: 3, expectedNativeDimensions: { width: 1376, height: 768 } },
    { ratio: "4:3", expectedAspectEnum: 5, expectedNativeDimensions: { width: 1200, height: 896 } },
    { ratio: "1:1", expectedAspectEnum: 1, expectedNativeDimensions: { width: 1024, height: 1024 } },
    { ratio: "3:4", expectedAspectEnum: 4, expectedNativeDimensions: { width: 896, height: 1200 } },
    { ratio: "9:16", expectedAspectEnum: 2, expectedNativeDimensions: { width: 768, height: 1376 } },
  ];

  console.log(`\n--- PART 1: TESTING FULL 15-COMBINATION MATRIX ---`);
  let combinationCount = 0;

  for (const m of REQUIRED_MODELS) {
    for (const a of REQUIRED_ASPECT_RATIOS) {
      combinationCount++;
      const comboLabel = `[Combo ${combinationCount}/15] Model: "${m.displayName}" | Ratio: "${a.ratio}"`;

      // 1. Model ID Resolution
      const resolvedModel = flowGenerationPerformanceService.validateAndResolveModel(m.displayName, false);
      assert.strictEqual(
        resolvedModel.internalModelId,
        m.expectedInternalId,
        `${comboLabel} - internal model ID mismatch: got ${resolvedModel.internalModelId}, expected ${m.expectedInternalId}`
      );
      assert.strictEqual(
        resolvedModel.modelId,
        m.displayName,
        `${comboLabel} - display name mismatch: got ${resolvedModel.modelId}, expected ${m.displayName}`
      );

      // 2. Aspect Ratio Resolution
      const resolvedAspect = validateAndResolveAspectRatio(a.ratio, false);
      assert.strictEqual(
        resolvedAspect.ratioStr,
        a.ratio,
        `${comboLabel} - ratio string mismatch: got ${resolvedAspect.ratioStr}, expected ${a.ratio}`
      );

      // 3. Centralized Canonical Resolution
      const canonical = resolveCanonicalFlowModelAndAspect({
        modelDisplayName: m.displayName,
        aspectRatio: a.ratio,
      });
      assert.strictEqual(canonical.modelId, m.displayName);
      assert.strictEqual(canonical.internalModelId, m.expectedInternalId);
      assert.strictEqual(canonical.aspectRatio, a.ratio);
      assert.strictEqual(canonical.aspectRatioEnum, a.expectedAspectEnum);

      // 4. Request Construction & Prompt Directives
      const promptResult = formatFlowPromptWithDirectives("A dark fantasy castle panel", m.displayName, a.ratio);
      assert.strictEqual(promptResult.canonicalModel, m.displayName);
      assert.strictEqual(promptResult.canonicalAspect, a.ratio);
      assert.ok(
        promptResult.formattedPrompt.includes(m.displayName),
        `${comboLabel} - prompt does not contain model directive`
      );
      assert.ok(
        promptResult.formattedPrompt.includes(a.ratio),
        `${comboLabel} - prompt does not contain aspect ratio directive`
      );

      // 5. Numeric Model and Aspect Enum Mappings
      const mappedModel = GOOGLE_FLOW_MODEL_NUM_MAP[m.expectedModelNum];
      assert.ok(mappedModel, `${comboLabel} - missing model enum mapping for ${m.expectedModelNum}`);
      assert.strictEqual(mappedModel.internalId, m.expectedInternalId);

      const mappedAspect = GOOGLE_FLOW_ASPECT_ENUM_MAP[a.expectedAspectEnum];
      assert.strictEqual(
        mappedAspect,
        a.ratio,
        `${comboLabel} - aspect enum mapping mismatch: got ${mappedAspect}, expected ${a.ratio}`
      );

      console.log(`  PASS: ${comboLabel}`);
    }
  }

  assert.strictEqual(combinationCount, 15, "Expected exactly 15 combinations tested.");
  console.log(`\nAll 15 combinations passed authoritative validation!`);

  console.log(`\n--- PART 2: TESTING BACKWARD COMPATIBILITY (Nano Banana 2) ---`);
  const legacyModel = "Nano Banana 2";
  const legacyResolved = flowGenerationPerformanceService.validateAndResolveModel(legacyModel, false);
  assert.strictEqual(legacyResolved.modelId, "Nano Banana 2");
  assert.strictEqual(legacyResolved.internalModelId, "beluga_display");

  for (const a of REQUIRED_ASPECT_RATIOS) {
    const legacyCanonical = resolveCanonicalFlowModelAndAspect({
      modelDisplayName: legacyModel,
      aspectRatio: a.ratio,
    });
    assert.strictEqual(legacyCanonical.modelId, "Nano Banana 2");
    assert.strictEqual(legacyCanonical.internalModelId, "beluga_display");
    assert.strictEqual(legacyCanonical.aspectRatio, a.ratio);
    console.log(`  PASS: Legacy Model "Nano Banana 2" (beluga_display) with Aspect "${a.ratio}"`);
  }

  console.log(`\n--- PART 3: TESTING STRICT VALIDATION & PREVENTION OF SILENT OVERRIDES ---`);
  // Invalid model in strict mode should throw MODEL_UNAVAILABLE
  assert.throws(
    () => flowGenerationPerformanceService.validateAndResolveModel("invalid-model-xyz", false),
    /MODEL_UNAVAILABLE/
  );
  console.log(`  PASS: Invalid model correctly throws MODEL_UNAVAILABLE in strict mode.`);

  // Invalid aspect ratio in strict mode should throw UNSUPPORTED_ASPECT_RATIO
  assert.throws(
    () => validateAndResolveAspectRatio("21:9", false),
    /UNSUPPORTED_ASPECT_RATIO/
  );
  console.log(`  PASS: Invalid aspect ratio correctly throws UNSUPPORTED_ASPECT_RATIO in strict mode.`);

  // Valid model with non-standard casing/spacing must resolve correctly
  const aliases = [
    { input: "nano banana pro", expected: "Nano Banana Pro" },
    { input: "GEM_PIX_2", expected: "Nano Banana Pro" },
    { input: "nano banana 2 lite", expected: "Nano Banana 2 Lite" },
    { input: "HARBOR_SEAL", expected: "Nano Banana 2 Lite" },
    { input: "nano banana 2.1", expected: "Nano Banana 2.1" },
    { input: "BELUGA", expected: "Nano Banana 2.1" },
  ];
  for (const al of aliases) {
    const res = flowGenerationPerformanceService.validateAndResolveModel(al.input, false);
    assert.strictEqual(res.modelId, al.expected, `Alias "${al.input}" failed to resolve to "${al.expected}"`);
  }
  console.log(`  PASS: All canonical aliases resolve cleanly without ambiguity.`);

  console.log(`\n--- PART 4: BACKGROUND TASK ENGINE PERSISTENCE & RETRY PRESERVATION ---`);
  const engine = FlowBackgroundTaskEngine.getInstance();
  const testSceneId = `test_scene_matrix_${Date.now()}`;

  const createdTask = engine.createTask({
    sceneId: testSceneId,
    sceneTitle: "Matrix Scene Test",
    prompt: "A neon-lit cyberpunk manhwa city in rainy night",
    stylePreset: "Korean Manhwa",
    modelDisplayName: "Nano Banana 2 Lite",
    aspectRatio: "9:16",
    maxAttempts: 3,
  });

  assert.strictEqual(createdTask.modelDisplayName, "Nano Banana 2 Lite");
  assert.strictEqual(createdTask.aspectRatio, "9:16");
  console.log(`  PASS: Created background task with model "${createdTask.modelDisplayName}" and ratio "${createdTask.aspectRatio}".`);

  // Verify task persistence on disk
  const dataDir = path.resolve(process.cwd(), "data/novel_to_manga");
  const tasksFile = path.join(dataDir, "flow_background_tasks.json");
  assert.ok(fs.existsSync(tasksFile), "Background tasks file must exist on disk");
  const savedTasks = JSON.parse(fs.readFileSync(tasksFile, "utf-8"));
  const foundTask = savedTasks.find((t: any) => t.taskId === createdTask.taskId);
  assert.ok(foundTask, "Task was not persisted to disk");
  assert.strictEqual(foundTask.modelDisplayName, "Nano Banana 2 Lite");
  assert.strictEqual(foundTask.aspectRatio, "9:16");
  console.log(`  PASS: Persisted task verified on disk with model and aspect ratio intact.`);

  // Verify retryTask preserves the original task settings
  const retriedTask = engine.retryTask(createdTask.taskId);
  assert.ok(retriedTask, "retryTask must return task object");
  assert.strictEqual(retriedTask.modelDisplayName, "Nano Banana 2 Lite");
  assert.strictEqual(retriedTask.aspectRatio, "9:16");
  console.log(`  PASS: Retried task preserves original model and aspect ratio.`);

  // Cleanup test task
  engine.cancelTask(createdTask.taskId);

  console.log(`\n--- PART 5: PARALLEL PRODUCTION ORCHESTRATOR CONFIGURATION FLOW ---`);
  const orchestrator = ParallelProductionOrchestrator.getInstance();
  const startRes = await orchestrator.startBatch({
    targetCategory: "SCENES",
    scenes: [{ id: "test_sc_01", scene_id: "test_sc_01", name: "Test Scene" }] as any,
    imageProvider: "google_flow",
    flowModel: "Nano Banana Pro",
    aspectRatio: "4:3",
  });

  const testBatch = orchestrator.getActiveBatch();
  assert.ok(testBatch, "Active batch must exist");
  assert.strictEqual(testBatch.flowModel, "Nano Banana Pro");
  assert.strictEqual(testBatch.aspectRatio, "4:3");
  console.log(`  PASS: Parallel orchestrator initialized batch with model "${testBatch.flowModel}" and ratio "${testBatch.aspectRatio}".`);
  orchestrator.cancelBatch(startRes.batchId);

  console.log(`\n--- PART 6: EXISTING EVIDENCE VERIFICATION ---`);
  const EXISTING_ASSETS = [
    {
      test: "Test A",
      assetId: "b5258d9d-3fa0-4ed6-90a6-961aab54c808",
      model: "Nano Banana Pro",
      internalModelId: "GEM_PIX_2",
      modelNum: 25,
      aspectRatio: "9:16",
      aspectEnum: 2,
      dimensions: "768 × 1376",
    },
    {
      test: "Test B",
      assetId: "30379b95-9044-468a-a7ed-9ba8ac209269",
      model: "Nano Banana 2 Lite",
      internalModelId: "HARBOR_SEAL",
      modelNum: 31,
      aspectRatio: "1:1",
      aspectEnum: 1,
      dimensions: "1024 × 1024",
    },
    {
      test: "Test C",
      assetId: "86597041-7a50-48bb-9852-93b509000f9c",
      model: "Nano Banana 2.1",
      internalModelId: "BELUGA",
      modelNum: 36,
      aspectRatio: "4:3",
      aspectEnum: 5,
      dimensions: "1200 × 896",
    },
  ];

  for (const asset of EXISTING_ASSETS) {
    const mappedM = GOOGLE_FLOW_MODEL_NUM_MAP[asset.modelNum];
    const mappedA = GOOGLE_FLOW_ASPECT_ENUM_MAP[asset.aspectEnum];
    assert.strictEqual(mappedM.displayName, asset.model);
    assert.strictEqual(mappedM.internalId, asset.internalModelId);
    assert.strictEqual(mappedA, asset.aspectRatio);
    console.log(`  PASS: ${asset.test} (${asset.model} [${asset.aspectRatio}]) enum mappings match: ModelNum ${asset.modelNum} -> ${asset.internalModelId}, AspectEnum ${asset.aspectEnum} -> ${asset.aspectRatio}, Dims: ${asset.dimensions}`);
  }

  console.log("\n======================================================================");
  console.log("   ALL 15-COMBINATION MATRIX & PIPELINE TESTS COMPLETED: 100% PASS   ");
  console.log("======================================================================\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run15CombinationMatrixSuite()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Test Suite Failed:", err);
      process.exit(1);
    });
}
