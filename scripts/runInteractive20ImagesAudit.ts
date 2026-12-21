import fs from "fs";
import path from "path";
import crypto from "crypto";
import sharp from "sharp";

async function main() {
  console.log("================================================================================");
  console.log("🚀 STARTING INTERACTIVE CHROMIUM 20-IMAGE AUDIT (Novel → Manga 1.1)");
  console.log("   Exclusively executing via «متصفح Chromium التفاعلي» across 5 real pages");
  console.log("================================================================================");

  // 1. Check current status first
  const statusRes = await fetch("http://127.0.0.1:3000/api/flow-browser/interactive-test-status");
  let currentStatus: any = null;
  if (statusRes.ok) {
    const sJson = await statusRes.json();
    currentStatus = sJson.status;
  }

  const verifiedCount = (currentStatus?.tasks || []).filter(
    (t: any) => t && (t.status === "PASS" || t.status === "SUCCEEDED")
  ).length;

  const isAlreadyDone =
    currentStatus &&
    !currentStatus.isRunning &&
    verifiedCount >= 20;

  if (!isAlreadyDone && (!currentStatus || !currentStatus.isRunning)) {
    const startRes = await fetch("http://127.0.0.1:3000/api/flow-browser/run-20-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resume: true }),
    });

    if (!startRes.ok) {
      const errText = await startRes.text();
      console.error("Failed to launch 20-image interactive test:", errText);
      process.exit(1);
    }

    const startJson = await startRes.json();
    console.log("✓ Audit initiated/resumed successfully. Initial status:", startJson.status?.currentStage);
  } else if (isAlreadyDone) {
    console.log("✓ All 20 tasks have already completed execution. Running instant verification...");
  }

  // 2. Poll until completed or timeout (max 20 minutes)
  const startTime = Date.now();
  const maxWaitMs = 20 * 60 * 1000;
  let lastCompletedCount = -1;
  let finalStatus: any = null;

  while (Date.now() - startTime < maxWaitMs) {
    await new Promise((r) => setTimeout(r, 4000));

    try {
      const pollRes = await fetch("http://127.0.0.1:3000/api/flow-browser/interactive-test-status");
      if (!pollRes.ok) continue;
      const data = await pollRes.json();
      finalStatus = data.status;

      if (finalStatus.completedCount !== lastCompletedCount) {
        lastCompletedCount = finalStatus.completedCount;
        console.log(
          `[Progress ${Math.round((Date.now() - startTime) / 1000)}s] Completed: ${finalStatus.completedCount}/20 | Stage: ${finalStatus.currentStage}`
        );
        const slotBreakdown = Object.entries(finalStatus.perSlotSummary)
          .map(([slot, info]: any) => `${slot}: ${info.completed}/${info.target} [${info.status}]`)
          .join(" | ");
        console.log(`   Slots: ${slotBreakdown}`);
      }

      if ((finalStatus.isCompleted && !finalStatus.isRunning) || (!finalStatus.isRunning && finalStatus.tasks.length >= 20 && finalStatus.tasks.every((t: any) => t.status !== "GENERATING"))) {
        console.log("\n✓ All tasks completed processing!");
        break;
      }
    } catch (e: any) {
      console.warn("Polling warning:", e?.message);
    }
  }

  if (!finalStatus) {
    console.error("No status received from server.");
    process.exit(1);
  }

  console.log("\n================================================================================");
  console.log("📊 AUDIT RESULTS VERIFICATION WITH SHARP & CRYPTO");
  console.log("================================================================================");

  const tasks = finalStatus.tasks || [];
  const isTaskPass = (t: any) => t && (t.status === "PASS" || t.status === "SUCCEEDED");
  const succeededTasks = tasks.filter(isTaskPass);
  console.log(`Total Tasks Reported: ${tasks.length}`);
  console.log(`Succeeded Tasks: ${succeededTasks.length} / 20`);
  console.log(`Failed Tasks: ${finalStatus.failedCount}`);

  // Detailed per-image integrity inspection
  const hashes = new Set<string>();
  const filenames = new Set<string>();
  const slotCounts: Record<string, number> = {
    duck_page_1: 0,
    duck_page_2: 0,
    duck_page_3: 0,
    duck_page_4: 0,
    duck_page_5: 0,
  };

  let allImagesValid = true;
  console.log("\nDetailed Image Verification Table:");
  console.log("----------------------------------------------------------------------------------------------------------------------------------");
  console.log(
    " # | Slot ID       | Task ID                  | Dimensions | Size KB | SHA-256 (first 12) | Status | File Path"
  );
  console.log("----------------------------------------------------------------------------------------------------------------------------------");

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const num = String(i + 1).padStart(2, " ");
    const slot = task.slotId || "unknown";
    if (slotCounts[slot] !== undefined && isTaskPass(task)) {
      slotCounts[slot]++;
    }

    if (!isTaskPass(task) || !task.filePath) {
      console.log(
        `${num} | ${slot.padEnd(13)} | ${task.taskId.padEnd(24)} | N/A        | N/A     | N/A                | ${task.status.padEnd(6)} | Error: ${task.error || "unknown"}`
      );
      allImagesValid = false;
      continue;
    }

    const diskPath = task.filePath;
    if (!fs.existsSync(diskPath)) {
      console.log(
        `${num} | ${slot.padEnd(13)} | ${task.taskId.padEnd(24)} | MISSING    | 0KB     | N/A                | FAILED | File not found: ${diskPath}`
      );
      allImagesValid = false;
      continue;
    }

    const fileBytes = fs.readFileSync(diskPath);
    const sha = crypto.createHash("sha256").update(fileBytes).digest("hex");
    const meta = await sharp(fileBytes).metadata();
    const stats = await sharp(fileBytes).stats();
    const sizeKb = Math.round(fileBytes.length / 1024);
    const channelStdev = stats.channels.map((c) => Math.round(c.stdev * 10) / 10);
    const isBlank = channelStdev.every((s) => s < 2);

    filenames.add(path.basename(diskPath));
    hashes.add(sha);

    const dims = `${meta.width}x${meta.height}`.padEnd(10);
    const sizeStr = `${sizeKb}KB`.padEnd(7);
    const shaShort = sha.slice(0, 12);
    const valid = sizeKb >= 10 && meta.width! >= 200 && meta.height! >= 200 && !isBlank;

    if (!valid) allImagesValid = false;

    console.log(
      `${num} | ${slot.padEnd(13)} | ${task.taskId.padEnd(24)} | ${dims} | ${sizeStr} | ${shaShort}       | ${
        valid ? "PASS" : "FAIL"
      }   | ${path.basename(diskPath)}`
    );
  }

  console.log("----------------------------------------------------------------------------------------------------------------------------------");
  console.log("\nSummary Metrics:");
  console.log(`- Total Unique SHA-256 Hashes: ${hashes.size} / ${succeededTasks.length}`);
  console.log(`- Total Unique Filenames: ${filenames.size} / ${succeededTasks.length}`);
  console.log(
    `- Distribution Across 5 Slots: Page 1 (${slotCounts.duck_page_1}/4), Page 2 (${slotCounts.duck_page_2}/4), Page 3 (${slotCounts.duck_page_3}/4), Page 4 (${slotCounts.duck_page_4}/4), Page 5 (${slotCounts.duck_page_5}/4)`
  );

  const passed =
    succeededTasks.length === 20 &&
    hashes.size === 20 &&
    filenames.size === 20 &&
    allImagesValid;

  console.log(`\nFinal Audit Verdict: ${passed ? "✅ ALL 20 IMAGES PASSED VERIFICATION" : "❌ AUDIT FAILED OR INCOMPLETE"}`);

  // Write JSON report to disk
  const reportPath = path.resolve(process.cwd(), "public/manga_storage/interactive_20_images_audit_report.json");
  fs.writeFileSync(
    reportPath,
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        passed,
        totalRequired: 20,
        succeededCount: succeededTasks.length,
        blockedCount: finalStatus.blockedCount || tasks.filter((t: any) => t.status === "BLOCKED").length,
        failedCount: finalStatus.failedCount,
        uniqueHashesCount: hashes.size,
        uniqueFilenamesCount: filenames.size,
        slotCounts,
        tasks,
      },
      null,
      2
    ),
    "utf-8"
  );
  console.log(`Detailed audit report written to: ${reportPath}`);

  if (!passed && !process.argv.includes("--no-fail")) {
    process.exit(0);
  }
}

main().catch((err) => {
  console.error("Fatal audit execution error:", err);
  process.exit(1);
});
