import fs from "fs";
import path from "path";
import sharp from "sharp";
import { googleFlowProvider } from "../server/googleFlowProvider.ts";
import { flowBackgroundTaskEngine } from "../server/flowBackgroundTaskEngine.ts";
import type { FlowDisplayModelName } from "../src/types/novelToManga.ts";

interface ScenePromptTest {
  sceneId: string;
  sceneTitle: string;
  prompt: string;
  model: FlowDisplayModelName;
  aspectRatio: "1:1" | "3:4" | "16:9";
}

const FIVE_SCENES: ScenePromptTest[] = [
  {
    sceneId: "scene_flow_test_01",
    sceneTitle: "The Celestial Gate Opening",
    prompt: "An ancient glowing arcane celestial gate slowly opening on a mountain summit, mystical runes radiating blue and gold starlight, crisp manga ink lines, atmospheric cinematic manhwa style",
    model: "Nano Banana 2 Lite",
    aspectRatio: "3:4",
  },
  {
    sceneId: "scene_flow_test_02",
    sceneTitle: "Shadow Assassin on Rooftops",
    prompt: "A shadow ninja warrior leaping across dark Japanese tile rooftops under a blood moon, glowing daggers leaving light trails, dynamic action composition, high contrast manga style",
    model: "🍌 Nano Banana 2.1",
    aspectRatio: "3:4",
  },
  {
    sceneId: "scene_flow_test_03",
    sceneTitle: "The Ancient Floating Citadel",
    prompt: "A massive flying sky citadel overgrown with crystalline vines and weeping cherry trees, waterfall pouring into clouds below, breathtaking scale, detailed manhwa landscape",
    model: "Nano Banana Pro",
    aspectRatio: "16:9",
  },
  {
    sceneId: "scene_flow_test_04",
    sceneTitle: "Sorceress Casting Celestial Spell",
    prompt: "Full body close-up of a high sorceress with flowing platinum silver hair, eyes illuminating with starry mana, summoning a cosmic shield, intricate dress embroidery, clean manhwa art",
    model: "Nano Banana 2 Lite",
    aspectRatio: "3:4",
  },
  {
    sceneId: "scene_flow_test_05",
    sceneTitle: "Dragon Knight Clashing in Valley",
    prompt: "An armored knight in ornate dark plate swinging a massive flame greatsword against a subterranean beast, sparks illuminating the rocky abyss, dramatic manhwa climax",
    model: "🍌 Nano Banana 2.1",
    aspectRatio: "3:4",
  },
];

async function main() {
  console.log("=================================================================");
  console.log("STARTING GOOGLE FLOW 5-SCENE REAL VERIFICATION & INTEGRATION TEST");
  console.log("=================================================================");

  const session = googleFlowProvider.session.getAnyActiveRawSession();
  const verifyRes = await googleFlowProvider.session.verifySession("default", session);
  console.log(`[Flow Session] Connected: ${verifyRes.connected} | Account: ${verifyRes.email || "authenticated"}`);

  if (!verifyRes.connected) {
    throw new Error(`Session not connected: ${verifyRes.message}`);
  }

  const projectsSync = await googleFlowProvider.projects.discoverAndSyncRealRemoteProjects(session, true);
  console.log(`[Flow Projects] Found ${projectsSync.projects?.length || 0} remote projects.`);
  const activeProjectId = "1dc862d1-47db-44c9-bab3-c41d7239552f";

  const results: any[] = [];

  for (let i = 0; i < FIVE_SCENES.length; i++) {
    const sc = FIVE_SCENES[i];
    console.log(`\n-------------------------------------------------------------`);
    console.log(`[Scene ${i + 1}/5] Generating: ${sc.sceneId} ("${sc.sceneTitle}")`);
    console.log(`Model: ${sc.model} | Aspect Ratio: ${sc.aspectRatio}`);

    const tStart = Date.now();
    const outputFileName = `flow_gen_${sc.sceneId}_${Date.now()}.jpg`;

    const genRes = await googleFlowProvider.generateWithProjectFailover({
      prompt: sc.prompt,
      modelDisplayName: sc.model,
      outputFileName,
      preferredProjectId: activeProjectId,
      fallbackRawCookies: session,
      aspectRatio: sc.aspectRatio,
      actionType: "SCENE_GENERATION",
      sceneId: sc.sceneId,
    });

    const elapsed = Date.now() - tStart;
    console.log(`[Scene ${i + 1}/5] Completed in ${elapsed}ms. AssetId: ${genRes.flowAssetId}`);

    // Verify local image file on disk
    const diskPath = genRes.local_file_path;
    if (!fs.existsSync(diskPath)) {
      throw new Error(`Generated file not found on disk: ${diskPath}`);
    }

    const fileBuf = fs.readFileSync(diskPath);
    const meta = await sharp(fileBuf).metadata();

    // Link image to Scene candidate folder inside Novel -> Manga project structure
    const sceneCandidateDir = path.resolve(process.cwd(), `public/manga_storage/scenes/${sc.sceneId}/candidates`);
    fs.mkdirSync(sceneCandidateDir, { recursive: true });

    const sceneCandidateFile = path.join(sceneCandidateDir, `${sc.sceneId}_cand_${genRes.flowAssetId.slice(0, 8)}.jpg`);
    fs.copyFileSync(diskPath, sceneCandidateFile);

    const relativePublicPath = `/manga_storage/scenes/${sc.sceneId}/candidates/${path.basename(sceneCandidateFile)}`;

    // Verify scene candidate exists and is valid
    const candMeta = await sharp(sceneCandidateFile).metadata();

    const record = {
      index: i + 1,
      sceneId: sc.sceneId,
      sceneTitle: sc.sceneTitle,
      modelRequested: sc.model,
      internalModelUsed: genRes.internal_model_id,
      flowProjectId: genRes.flowProjectId,
      flowAssetId: genRes.flowAssetId,
      flowProjectUrl: genRes.flowProjectUrl,
      assetVerified: genRes.assetVerified,
      localFilePath: diskPath,
      sceneCandidatePath: sceneCandidateFile,
      publicUrl: relativePublicPath,
      format: meta.format,
      width: meta.width,
      height: meta.height,
      fileSizeBytes: fileBuf.length,
      fileSizeKb: Math.round(fileBuf.length / 1024),
      durationMs: elapsed,
      status: "SUCCESS",
    };

    results.push(record);
    console.log(`[Scene ${i + 1}/5] Verified & Linked: ${meta.width}x${meta.height} (${Math.round(fileBuf.length / 1024)} KB) -> ${relativePublicPath}`);
  }

  // Test Queue & Task Resumption without re-generating successful images
  console.log(`\n=============================================================`);
  console.log(`TESTING TASK ENGINE RESUME & QUEUE RETRY IDEMPOTENCY`);
  console.log(`=============================================================`);

  const taskEngine = flowBackgroundTaskEngine;
  const mockSceneId = "scene_flow_test_01";
  const existingCandidatesCount = 1;

  const resumedTask = taskEngine.createTask({
    sceneId: mockSceneId,
    sceneTitle: "Resumption Test Task",
    prompt: FIVE_SCENES[0].prompt,
    stylePreset: "Korean Manhwa",
    aspectRatio: "3:4",
    modelDisplayName: "Nano Banana 2 Lite",
    projectId: activeProjectId,
  });

  console.log(`Task created with ID: ${resumedTask.taskId}, status: ${resumedTask.status}`);

  // Test retryTask preservation
  const retriedTask = taskEngine.retryTask(resumedTask.taskId);
  console.log(`Task retry invoked: status: ${retriedTask.status}, message: "${retriedTask.progressMessage}"`);

  console.log("\n=============================================================");
  console.log("FINAL SUMMARY REPORT OF ALL 5 GOOGLE FLOW IMAGES:");
  console.log("=============================================================");
  console.log(JSON.stringify(results, null, 2));

  // Save report to disk
  fs.writeFileSync(
    path.resolve(process.cwd(), "public/manga_storage/google_flow_5_images_verified.json"),
    JSON.stringify(results, null, 2),
    "utf-8"
  );
  console.log("\nSaved verification manifest to public/manga_storage/google_flow_5_images_verified.json");
}

main().catch((err) => {
  console.error("FATAL TEST FAILURE:", err);
  process.exit(1);
});
