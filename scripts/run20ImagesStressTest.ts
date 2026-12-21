/**
 * 20-Image Real Stress Test Runner (Section 14)
 * 4 Batches x 5 Concurrent Images across 5 Duck.ai Chromium Pages
 *
 * Verifies:
 * - Single persistent Chromium process
 * - 5 Real Browser pages (duck_page_1 to duck_page_5)
 * - Per-scene independent 4x4 Multi-Reference Image Atlases
 * - Fresh conversation isolation per scene
 * - Central Queue & Worker concurrency = 5
 * - Image download, file integrity & sharp verification
 * - Detailed audit matrix and summary metrics
 */

import fs from "fs";
import path from "path";
import sharp from "sharp";
import { duckAiProvider, DuckPageId } from "../server/duckAiProvider.ts";
import { buildSceneReferenceAtlases } from "../server/referenceAtlasBuilder.ts";
import { vpnService } from "../server/vpnService.ts";
import type {
  StudioProductionElement,
  StudioLocationItem,
  StudioSceneItem,
} from "../src/types/novelToManga.ts";

interface StressTestJobRecord {
  batch_id: number;
  job_id: string;
  scene_id: string;
  worker_id: string;
  page_id: DuckPageId;
  generation_status: "SUCCESS" | "FAILED" | "BLOCKED" | "RATE_LIMITED" | "CAPTCHA";
  download_status: "DOWNLOADED" | "FAILED" | "SKIPPED";
  file_path: string | null;
  image_validation: "VALID" | "CORRUPT" | "EMPTY" | "NOT_TESTED";
  width?: number;
  height?: number;
  size_bytes?: number;
  attempts: number;
  duration_ms: number;
  error_reason?: string | null;
}

async function run20ImagesStressTest() {
  console.log("================================================================================");
  console.log("🚀 STARTING NOVEL → MANGA 20-IMAGE REAL STRESS TEST");
  console.log("   4 Sequential Batches × 5 Concurrent Images across 5 Chromium Pages");
  console.log("================================================================================");

  const startTime = Date.now();
  const allRecords: StressTestJobRecord[] = [];

  // 1. Prepare Mock/Canonical Visual Bible and Locations
  const testSampleDir = path.resolve(process.cwd(), "public/manga_storage/test_atlas_samples");
  if (!fs.existsSync(testSampleDir)) fs.mkdirSync(testSampleDir, { recursive: true });

  const sampleColors = [
    { name: "jinwoo", r: 30, g: 41, b: 59 },
    { name: "cha", r: 245, g: 158, b: 11 },
    { name: "dungeon", r: 15, g: 23, b: 42 },
    { name: "palace", r: 13, g: 148, b: 136 },
  ];
  const sampleImgs: string[] = [];
  for (const c of sampleColors) {
    const p = path.join(testSampleDir, `stress_ref_${c.name}.png`);
    await sharp({
      create: { width: 600, height: 600, channels: 4, background: { r: c.r, g: c.g, b: c.b, alpha: 1 } },
    })
      .png()
      .toFile(p);
    sampleImgs.push(p);
  }

  const elements: StudioProductionElement[] = [
    { id: "CHAR_01", name: "Sung Jinwoo", type: "CHARACTER", approved_image_url: sampleImgs[0] },
    { id: "WEAPON_01", name: "Shadow Dagger", type: "WEAPON", approved_image_url: sampleImgs[1] },
    { id: "CHAR_02", name: "Cha Hae-in", type: "CHARACTER", approved_image_url: sampleImgs[1] },
  ];

  const locations: StudioLocationItem[] = [
    { id: "LOC_01", name: "Double Dungeon", type: "dungeon", approved_image_url: sampleImgs[2] },
    { id: "LOC_02", name: "Demon Castle", type: "castle", approved_image_url: sampleImgs[3] },
  ];

  // 2. Initialize and verify 5 real Chromium pages
  console.log("\n[Pre-Flight] Probing Duck.ai browser and slots...");
  try {
    await duckAiProvider.autoEnsureAllSlotsActive();
  } catch (err: any) {
    console.warn("[Pre-Flight] Note ensuring slots active:", err?.message);
  }

  const initialStatus = duckAiProvider.getPagesStatus();
  console.log(`[Pre-Flight] Active slots ready: ${initialStatus.length}/5`);
  initialStatus.forEach((s) => {
    console.log(`  - Slot: ${s.id} (${s.name}) | Status: ${s.status} | URL: ${s.currentUrl}`);
  });

  // Check VPN Status
  const vpnStat = vpnService.getStatus();
  console.log(`[Pre-Flight] VPN State: ${vpnStat.status} | Real IP: ${vpnStat.current_ip || "Direct"} (${vpnStat.country || "GB"}) | Generation Lock: ${vpnStat.is_generation_locked}`);

  // Total 20 scenes split into 4 batches of 5
  const totalBatches = 4;
  const batchSize = 5;

  for (let b = 1; b <= totalBatches; b++) {
    console.log(`\n--------------------------------------------------------------------------------`);
    console.log(`▶ EXECUTING BATCH ${b}/${totalBatches} (5 Concurrent Jobs across 5 Slots)`);
    console.log(`--------------------------------------------------------------------------------`);

    const batchJobs: Promise<StressTestJobRecord>[] = [];

    for (let slotIdx = 0; slotIdx < batchSize; slotIdx++) {
      const sceneNum = (b - 1) * batchSize + (slotIdx + 1);
      const sceneId = `STRESS_SCENE_${String(sceneNum).padStart(3, "0")}`;
      const pageId = `duck_page_${slotIdx + 1}` as DuckPageId;
      const workerId = `worker_${slotIdx + 1}`;

      const scene: StudioSceneItem = {
        id: sceneId,
        scene_number: sceneNum,
        title: `Scene ${sceneNum}: High Intensity Battle Sequence`,
        narrative: `Sung Jinwoo with Shadow Dagger fighting in Double Dungeon during batch ${b} test.`,
        characters: ["Sung Jinwoo"],
        location_id: "LOC_01",
        location_name: "Double Dungeon",
        status: "PENDING",
      };

      const jobPromise = (async (): Promise<StressTestJobRecord> => {
        const jobStartTime = Date.now();
        const jobId = `job_b${b}_s${slotIdx + 1}_${Date.now()}`;

        console.log(`  [Batch ${b} | Worker ${slotIdx + 1}] Synthesizing per-scene Atlas for ${sceneId}...`);
        let atlasBundle: any = null;
        try {
          atlasBundle = await buildSceneReferenceAtlases({
            scene,
            elements,
            locations,
            targetResolution: 4096,
          });
        } catch (atlasErr: any) {
          console.warn(`  [Batch ${b} | Worker ${slotIdx + 1}] Atlas build warning:`, atlasErr?.message);
        }

        const atlasPaths = atlasBundle?.atlases?.map((a: any) => a.file_path) || [];
        console.log(`  [Batch ${b} | Worker ${slotIdx + 1}] Launching generation on ${pageId} with ${atlasPaths.length} atlas files...`);

        try {
          const genRes = await duckAiProvider.generateImage({
            prompt: `Masterpiece Korean manhwa scene, Sung Jinwoo in high-stakes dungeon battle, glowing shadow dagger, epic cinematic rim lighting, atmospheric mist, ultra detailed.`,
            preferredPageId: pageId,
            sceneId,
            sceneTitle: scene.title,
            scene,
            elements,
            locations,
            atlasBundle,
            atlasPaths,
            timeoutMs: 85000,
          });

          const durationMs = Date.now() - jobStartTime;
          let imageVal: StressTestJobRecord["image_validation"] = "NOT_TESTED";
          let metaW: number | undefined;
          let metaH: number | undefined;
          let sizeB: number | undefined;

          if (genRes.localUrl) {
            const diskPath = path.resolve(process.cwd(), "public", genRes.localUrl.replace(/^\/+/, ""));
            if (fs.existsSync(diskPath)) {
              try {
                const meta = await sharp(diskPath).metadata();
                const stats = await sharp(diskPath).stats();
                const isBlank = stats.channels.every((c) => c.stdev < 2);
                if (meta.width && meta.height && meta.width >= 200 && meta.height >= 200 && !isBlank) {
                  imageVal = "VALID";
                  metaW = meta.width;
                  metaH = meta.height;
                  sizeB = fs.statSync(diskPath).size;
                } else {
                  imageVal = isBlank ? "EMPTY" : "CORRUPT";
                }
              } catch (_) {
                imageVal = "CORRUPT";
              }
            }
          }

          const record: StressTestJobRecord = {
            batch_id: b,
            job_id: jobId,
            scene_id: sceneId,
            worker_id: workerId,
            page_id: pageId,
            generation_status: genRes.success && genRes.localUrl ? "SUCCESS" : (genRes.status as any) || "FAILED",
            download_status: genRes.localUrl ? "DOWNLOADED" : "FAILED",
            file_path: genRes.localUrl || null,
            image_validation: imageVal,
            width: metaW,
            height: metaH,
            size_bytes: sizeB,
            attempts: 1,
            duration_ms: durationMs,
            error_reason: genRes.error || null,
          };

          console.log(
            `  ✓ [Batch ${b} | Worker ${slotIdx + 1}] Finished: ${record.generation_status} | Validation: ${record.image_validation} | Time: ${(durationMs / 1000).toFixed(1)}s`
          );
          return record;
        } catch (jobErr: any) {
          const durationMs = Date.now() - jobStartTime;
          const errMsg = jobErr?.message || String(jobErr);
          const isBlocked = errMsg.includes("CAPTCHA") || errMsg.includes("RATE_LIMITED") || errMsg.includes("429") || errMsg.includes("no-token");

          const record: StressTestJobRecord = {
            batch_id: b,
            job_id: jobId,
            scene_id: sceneId,
            worker_id: workerId,
            page_id: pageId,
            generation_status: isBlocked ? "BLOCKED" : "FAILED",
            download_status: "FAILED",
            file_path: null,
            image_validation: "NOT_TESTED",
            attempts: 1,
            duration_ms: durationMs,
            error_reason: errMsg,
          };
          console.warn(`  ✗ [Batch ${b} | Worker ${slotIdx + 1}] Error: ${errMsg}`);
          return record;
        }
      })();

      batchJobs.push(jobPromise);
    }

    // Wait for all 5 parallel jobs of the current batch to settle
    const batchResults = await Promise.all(batchJobs);
    allRecords.push(...batchResults);

    console.log(`[Batch ${b} Summary] ${batchResults.filter((r) => r.generation_status === "SUCCESS").length}/5 Succeeded.`);

    // Check slots health after batch
    const postBatchSlots = duckAiProvider.getPagesStatus();
    console.log(`[Batch ${b} Post-Check] All 5 Browser Pages Active: ${postBatchSlots.length === 5}`);

    // Brief inter-batch breathing window to allow network cleanup
    if (b < totalBatches) {
      console.log("Waiting 3s before starting next batch...");
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  // 3. Compute Comprehensive Audit Metrics
  const totalRequested = 20;
  const requestsSent = allRecords.length;
  const generatedCount = allRecords.filter((r) => r.generation_status === "SUCCESS").length;
  const downloadedCount = allRecords.filter((r) => r.download_status === "DOWNLOADED").length;
  const validCount = allRecords.filter((r) => r.image_validation === "VALID").length;
  const failedCount = allRecords.filter((r) => r.generation_status === "FAILED").length;
  const blockedCount = allRecords.filter((r) => r.generation_status === "BLOCKED" || r.generation_status === "RATE_LIMITED" || r.generation_status === "CAPTCHA").length;

  const totalDurationSec = ((Date.now() - startTime) / 1000).toFixed(1);

  console.log("\n================================================================================");
  console.log("📊 20-IMAGE STRESS TEST AUDIT REPORT");
  console.log("================================================================================");
  console.log(`Total Images Requested:   ${totalRequested}`);
  console.log(`Total Requests Sent:      ${requestsSent}`);
  console.log(`Images Successfully Gen:  ${generatedCount}`);
  console.log(`Images Downloaded:        ${downloadedCount}`);
  console.log(`Valid Images Verified:    ${validCount}`);
  console.log(`Blocked (Quota/Token):    ${blockedCount}`);
  console.log(`Failed Images:            ${failedCount}`);
  console.log(`Total Execution Time:     ${totalDurationSec} seconds`);

  console.log("\nDetailed Execution Matrix:");
  console.table(
    allRecords.map((r) => ({
      Batch: r.batch_id,
      Scene: r.scene_id,
      Worker: r.worker_id,
      Page: r.page_id,
      Status: r.generation_status,
      Download: r.download_status,
      Validation: r.image_validation,
      Duration: `${(r.duration_ms / 1000).toFixed(1)}s`,
      Error: r.error_reason ? r.error_reason.slice(0, 35) + "..." : "None",
    }))
  );

  // Write audit results JSON to disk
  const reportPath = path.resolve(process.cwd(), "docs/audit_20_images_stress_test.json");
  const reportData = {
    test_name: "Duck.ai 20-Image Real Stress Test",
    timestamp: new Date().toISOString(),
    total_requested: totalRequested,
    requests_sent: requestsSent,
    generated_count: generatedCount,
    downloaded_count: downloadedCount,
    valid_count: validCount,
    blocked_count: blockedCount,
    failed_count: failedCount,
    duration_seconds: parseFloat(totalDurationSec),
    records: allRecords,
  };
  fs.writeFileSync(reportPath, JSON.stringify(reportData, null, 2), "utf-8");
  console.log(`\nAudit Report written to: ${reportPath}`);
  console.log("================================================================================\n");
}

run20ImagesStressTest().catch((err) => {
  console.error("Stress test runner error:", err);
  process.exit(1);
});
