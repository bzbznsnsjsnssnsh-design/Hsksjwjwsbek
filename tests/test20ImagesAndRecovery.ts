import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";

interface TestImageResult {
  index: number;
  taskId: string;
  slotId: string;
  prompt: string;
  success: boolean;
  durationMs: number;
  localPath?: string;
  imageUrl?: string;
  candidateUrl?: string;
  dimensions?: { width: number; height: number };
  fileSizeKb?: number;
  channelStdev?: number[];
  sha256?: string;
  error?: string;
}

const BASE_URL = "http://127.0.0.1:3000";

const TEST_PROMPTS = [
  "Manga panel, Jin-Woo summoning shadows in a glowing blue dungeon cavern, dynamic high-contrast ink, ultra sharp",
  "Manga character portrait, Cha Hae-In wielding a radiant silver rapier with glowing aura, manhwa artstyle",
  "Manga wide scene, Monarch of Destruction surrounded by crimson flames engulfing a ruined fortress, epic fantasy",
  "Manga close-up, Igris kneeling in pitch-black armor with flowing scarlet feather plum, dark fantasy lineart",
  "Manga atmospheric shot, Floating purple runic gate opening above neon illuminated Seoul skyline at midnight",
  "Manga action scene, Hunter Association president radiating golden divine aura during strike, intense shading",
  "Manga panel, Beru unleashing sonic screech with dark violet energy shockwaves, detailed ink illustration",
  "Manga interior, Ancient monarch throne room with carved stone columns and ethereal blue torchlight",
  "Manga character sheet, Sung Jin-Ah holding a magical protection pendant that emits soft sapphire glow",
  "Manga landscape, Frozen dungeon tundra with towering ice crystals and distant glowing blizzard sky",
  "Manga panel, Iron the shadow giant slamming his heavy battleaxe into cracked crystalline ground",
  "Manga concept art, Kamish wrath daggers glowing with crimson dragon flames on ornate pedestal",
  "Manga scene, Healer squad casting emerald rejuvenation barriers around injured frontline raid hunters",
  "Manga panel, Shadow infantry emerging from obsidian mist in a subterranean stone labyrinth",
  "Manga battle scene, Twin monarch clash with shockwaves splintering marble pillars and stone floor",
  "Manga dramatic shot, Jin-Woo dual wielding daggers standing atop slain dungeon boss, moonlit silhouette",
  "Manga character detail, White Tiger guildmaster transforming into massive armored beast with fangs",
  "Manga portal chamber, Massive double-door dungeon gate with ominous runic glyphs carved in red",
  "Manga spell effect, Grand mage conjuring orbital meteors blazing through storm clouds onto arena",
  "Manga final panel, The Shadow Monarch eyes glowing electric blue beneath dark hood, ultimate power"
];

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function verifyImageIntegrity(filePath: string): Promise<{
  valid: boolean;
  dimensions?: { width: number; height: number };
  fileSizeKb?: number;
  channelStdev?: number[];
  sha256?: string;
  error?: string;
}> {
  if (!fs.existsSync(filePath)) {
    return { valid: false, error: `File not found on disk: ${filePath}` };
  }
  const stat = fs.statSync(filePath);
  const fileSizeKb = Math.round(stat.size / 1024);
  if (stat.size < 10240) {
    return { valid: false, fileSizeKb, error: `File size too small: ${stat.size} bytes (<10KB)` };
  }

  try {
    const fileBytes = fs.readFileSync(filePath);
    const sha256 = crypto.createHash("sha256").update(fileBytes).digest("hex");
    const meta = await sharp(fileBytes).metadata();
    const stats = await sharp(fileBytes).stats();
    const channelStdev = stats.channels.map((c) => Math.round(c.stdev * 100) / 100);

    if (!meta.width || !meta.height || meta.width < 200 || meta.height < 200) {
      return {
        valid: false,
        fileSizeKb,
        sha256,
        dimensions: { width: meta.width || 0, height: meta.height || 0 },
        error: `Invalid dimensions (${meta.width}x${meta.height})`,
      };
    }

    if (channelStdev.every((s) => s < 2)) {
      return {
        valid: false,
        fileSizeKb,
        sha256,
        dimensions: { width: meta.width, height: meta.height },
        channelStdev,
        error: "Image is blank/monochrome (channel stdev < 2)",
      };
    }

    return {
      valid: true,
      dimensions: { width: meta.width, height: meta.height },
      fileSizeKb,
      channelStdev,
      sha256,
    };
  } catch (err: any) {
    return { valid: false, fileSizeKb, error: `Sharp analysis failed: ${err.message}` };
  }
}

async function runTest() {
  console.log("================================================================================");
  console.log("=== NOVEL -> MANGA 1.1: 5-SLOT DUCK.AI 20-IMAGE AUDIT & RECOVERY VERIFICATION ===");
  console.log("================================================================================");

  // --- PART 1: SLOT RECOVERY & ANTI-DORMANCY TEST ---
  console.log("\n>>> PART 1: Testing Slot Crash & Autonomous Recovery Mechanism...");

  // 1. Check initial slots status
  const initRes = await fetch(`${BASE_URL}/api/novel-to-manga/duck-ai/dashboard-status`);
  const initStatus = await initRes.json();
  console.log(`Initial Connected Pages: ${initStatus.activeChromiumPagesCount}/5`);
  console.log(
    "Slot statuses:",
    initStatus.sessions.map((s: any) => `${s.id}: ${s.canonicalStatus} (${s.status})`).join(" | ")
  );

  // 2. Trigger intentional page crash on duck_page_3 to test recovery
  console.log("\n-> Simulating sudden tab disconnect on duck_page_3...");
  const closeRes = await fetch(`${BASE_URL}/api/novel-to-manga/duck-ai/pages/duck_page_3/crash`, {
    method: "POST",
  });
  const closeJson = await closeRes.json();
  console.log("Crash simulation response:", closeJson);

  // 3. Poll for recovery to RECOVERING then back to READY
  console.log("-> Watching slot recovery transition (max 30s)...");
  let recovered = false;
  const startRecWatch = Date.now();
  while (Date.now() - startRecWatch < 30000) {
    await sleep(2000);
    const pollRes = await fetch(`${BASE_URL}/api/novel-to-manga/duck-ai/dashboard-status`);
    const pollStatus = await pollRes.json();
    const slot3 = pollStatus.sessions.find((s: any) => s.id === "duck_page_3");
    console.log(`   [+${Math.round((Date.now() - startRecWatch) / 1000)}s] duck_page_3 status: ${slot3?.canonicalStatus} (${slot3?.status}) | URL: ${slot3?.currentUrl}`);

    if (slot3?.canonicalStatus === "READY" || slot3?.status === "READY") {
      recovered = true;
      console.log("✓ SUCCESS: duck_page_3 autonomously recovered back to READY!");
      break;
    }
  }

  if (!recovered) {
    console.warn("Notice: duck_page_3 did not finish auto-recovering within 30s. Triggering reinitialize endpoint...");
    await fetch(`${BASE_URL}/api/novel-to-manga/duck-ai/pages/duck_page_3/reinitialize`, { method: "POST" });
    await sleep(4000);
  }

  // --- PART 2: 20-IMAGE GENERATION TEST ACROSS 5 SLOTS ---
  console.log("\n>>> PART 2: Executing Actual 20-Image Generation Across 5 Real Duck.ai Slots...");
  console.log(`Target: 20 images total across slots [duck_page_1 .. duck_page_5]`);

  const results: TestImageResult[] = [];
  const slots = ["duck_page_1", "duck_page_2", "duck_page_3", "duck_page_4", "duck_page_5"];

  // We execute tasks in 4 batches of 5 concurrent requests (one per slot)
  const BATCH_SIZE = 5;
  const TOTAL_IMAGES = 20;

  for (let batchIdx = 0; batchIdx < TOTAL_IMAGES / BATCH_SIZE; batchIdx++) {
    console.log(`\n------------------------------------------------------------`);
    console.log(`--- DISPATCHING BATCH ${batchIdx + 1} OF ${TOTAL_IMAGES / BATCH_SIZE} (Images ${batchIdx * BATCH_SIZE + 1} to ${(batchIdx + 1) * BATCH_SIZE}) ---`);
    console.log(`------------------------------------------------------------`);

    const batchPromises = slots.map(async (slotId, slotOffset) => {
      // Stagger dispatch across slots by 1.2s to prevent HTTP burst contention
      await sleep(slotOffset * 1200);

      const imgIdx = batchIdx * BATCH_SIZE + slotOffset;
      const prompt = TEST_PROMPTS[imgIdx];
      const taskId = `test_task_${Date.now()}_img${imgIdx + 1}_${slotId}`;
      const startTime = Date.now();

      console.log(`[Image ${imgIdx + 1}/20] Dispatching to ${slotId} (Task: ${taskId}) -> "${prompt.slice(0, 45)}..."`);

      try {
        const genRes = await fetch(`${BASE_URL}/api/novel-to-manga/duck-ai/generate-image`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt,
            preferredPageId: slotId,
            pageId: slotId,
            slotId,
            taskId,
            sceneId: `test_scene_b${batchIdx + 1}_${slotId}`,
            count: 1,
            timeoutMs: 180000,
          }),
        });

        const durationMs = Date.now() - startTime;
        const genJson = await genRes.json();

        if (!genRes.ok || !genJson.success) {
          console.error(`[Image ${imgIdx + 1}/20 FAILED on ${slotId}] Error: ${genJson.error || genRes.statusText} (${durationMs}ms)`);
          return {
            index: imgIdx + 1,
            taskId,
            slotId,
            prompt,
            success: false,
            durationMs,
            error: genJson.error || `HTTP ${genRes.status}`,
          };
        }

        const candidateUrl = genJson.candidateUrl || (genJson.candidateUrls && genJson.candidateUrls[0]) || genJson.imageUrl;
        let localDiskPath = "";
        if (candidateUrl) {
          localDiskPath = path.resolve(process.cwd(), "public", candidateUrl.replace(/^\//, ""));
        }

        // Validate image file with Sharp and compute SHA-256
        const audit = await verifyImageIntegrity(localDiskPath);

        if (!audit.valid) {
          console.error(`[Image ${imgIdx + 1}/20 CORRUPT on ${slotId}] Sharp verification failed: ${audit.error}`);
          return {
            index: imgIdx + 1,
            taskId,
            slotId: genJson.slotId || slotId,
            prompt,
            success: false,
            durationMs,
            localPath: localDiskPath,
            candidateUrl,
            error: audit.error,
          };
        }

        console.log(`[Image ${imgIdx + 1}/20 SUCCESS on ${genJson.slotId || slotId}] Saved: ${path.basename(localDiskPath)} (${audit.dimensions?.width}x${audit.dimensions?.height}, ${audit.fileSizeKb}KB, SHA: ${audit.sha256?.slice(0, 12)}..., ${durationMs}ms)`);

        return {
          index: imgIdx + 1,
          taskId,
          slotId: genJson.slotId || slotId,
          prompt,
          success: true,
          durationMs,
          localPath: localDiskPath,
          imageUrl: genJson.imageUrl,
          candidateUrl,
          dimensions: audit.dimensions,
          fileSizeKb: audit.fileSizeKb,
          channelStdev: audit.channelStdev,
          sha256: audit.sha256,
        };
      } catch (err: any) {
        const durationMs = Date.now() - startTime;
        console.error(`[Image ${imgIdx + 1}/20 EXCEPTION on ${slotId}] ${err.message} (${durationMs}ms)`);
        return {
          index: imgIdx + 1,
          taskId,
          slotId,
          prompt,
          success: false,
          durationMs,
          error: err.message,
        };
      }
    });

    const batchResults = await Promise.all(batchPromises);
    results.push(...batchResults);
    console.log(`Batch ${batchIdx + 1} finished. Current success tally: ${results.filter((r) => r.success).length}/${results.length}`);
  }

  // --- PART 3: SLOT-BY-SLOT & SHA-256 UNIQUENESS AUDIT ---
  console.log("\n================================================================================");
  console.log("=== FINAL 20-IMAGE AUDIT REPORT & INTEGRITY BREAKDOWN ===");
  console.log("================================================================================");

  const totalAttempted = results.length;
  const totalSucceeded = results.filter((r) => r.success).length;
  const totalFailed = results.filter((r) => !r.success).length;

  const successfulResults = results.filter((r) => r.success);
  const sha256Set = new Set<string>();
  const duplicates: { file1: string; file2: string; sha: string }[] = [];

  for (const r of successfulResults) {
    if (r.sha256) {
      if (sha256Set.has(r.sha256)) {
        duplicates.push({ file1: "earlier file", file2: path.basename(r.localPath || ""), sha: r.sha256 });
      } else {
        sha256Set.add(r.sha256);
      }
    }
  }

  // Count images generated per slot
  const slotCounts: Record<string, number> = {};
  for (const s of slots) slotCounts[s] = 0;
  for (const r of successfulResults) {
    slotCounts[r.slotId] = (slotCounts[r.slotId] || 0) + 1;
  }

  console.log(`Total Attempted:           ${totalAttempted}`);
  console.log(`Successfully Saved & Valid:${totalSucceeded}`);
  console.log(`Failed:                    ${totalFailed}`);
  console.log(`Unique SHA-256 Hashes:     ${sha256Set.size} / ${successfulResults.length}`);
  console.log(`Duplicate Files Detected:  ${duplicates.length}`);
  console.log(`Success Rate:              ${Math.round((totalSucceeded / totalAttempted) * 100)}%`);

  console.log("\nDistribution across 5 Slots:");
  for (const [slot, count] of Object.entries(slotCounts)) {
    console.log(`  - ${slot}: ${count} images completed`);
  }

  console.log("\nDetailed Image-by-Image Verification Record:");
  for (const r of results) {
    const statusMark = r.success ? "✓ PASS" : "✗ FAIL";
    const details = r.success
      ? `${r.dimensions?.width}x${r.dimensions?.height}, ${r.fileSizeKb}KB, SHA:${r.sha256?.slice(0, 10)}..., ${r.durationMs}ms -> ${path.basename(r.localPath || "")}`
      : `Error: ${r.error} (${r.durationMs}ms)`;
    console.log(`[#${r.index.toString().padStart(2, "0")}] [${r.slotId}] [Task: ${r.taskId}] ${statusMark}: ${details}`);
  }

  // --- PART 4: POST-QUEUE SLOT FAILURE & RECOVERY TEST ---
  console.log("\n>>> PART 4: Verification of Slot Crash & Circuit Breaker under Operational State...");
  console.log("-> Simulating tab crash on duck_page_2...");
  await fetch(`${BASE_URL}/api/novel-to-manga/duck-ai/pages/duck_page_2/crash`, { method: "POST" });
  await sleep(1000);
  const statusAfterCrash = await (await fetch(`${BASE_URL}/api/novel-to-manga/duck-ai/dashboard-status`)).json();
  const page2Status = statusAfterCrash.sessions.find((s: any) => s.id === "duck_page_2");
  console.log(`Slot duck_page_2 immediate status after close: ${page2Status?.canonicalStatus} (${page2Status?.status})`);

  let recoveredPart4 = false;
  const watchP4Start = Date.now();
  while (Date.now() - watchP4Start < 25000) {
    await sleep(2000);
    const p4Poll = await (await fetch(`${BASE_URL}/api/novel-to-manga/duck-ai/dashboard-status`)).json();
    const p2 = p4Poll.sessions.find((s: any) => s.id === "duck_page_2");
    if (p2?.canonicalStatus === "READY" || p2?.status === "READY") {
      recoveredPart4 = true;
      console.log(`✓ SUCCESS: duck_page_2 autonomously recovered to READY within ${Math.round((Date.now() - watchP4Start) / 1000)}s!`);
      break;
    }
  }

  // Save audit log to disk
  const auditPath = path.resolve(process.cwd(), "duckai_20_image_audit.json");
  fs.writeFileSync(auditPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    totalAttempted,
    totalSucceeded,
    totalFailed,
    uniqueSha256Count: sha256Set.size,
    duplicateCount: duplicates.length,
    duplicates,
    slotCounts,
    successRate: `${Math.round((totalSucceeded / totalAttempted) * 100)}%`,
    recoveredPart1: recovered,
    recoveredPart4,
    results,
  }, null, 2));
  console.log(`\nFull audit details written to: ${auditPath}`);
}

runTest().catch((err) => {
  console.error("FATAL Test error:", err);
  process.exit(1);
});
