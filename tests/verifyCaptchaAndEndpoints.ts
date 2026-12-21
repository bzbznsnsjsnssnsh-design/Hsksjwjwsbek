import fs from "fs";
import path from "path";
import { geminiCaptchaService } from "../server/geminiCaptchaService.ts";
import { geminiCookiesNovelService } from "../server/geminiCookiesNovelService.ts";
import { duckAiProvider } from "../server/duckAiProvider.ts";

async function verifyAll() {
  console.log("================================================================================");
  console.log("🚀 VERIFYING CAPTCHA INTEGRATION, GEMINI COOKIES & ANOMALY-STATE ENDPOINTS");
  console.log("================================================================================");

  // 1. Verify Gemini Cookies
  console.log("\n[Test 1] Verifying Gemini Cookies file loading...");
  const cookiesStr = geminiCookiesNovelService.loadDefaultGeminiCookiesFromFile();
  console.log(`✓ Loaded cookies string (length: ${cookiesStr.length})`);
  if (!cookiesStr || cookiesStr.length < 50) {
    throw new Error("Cookies string too short or missing!");
  }

  // 2. Verify Gemini Captcha Service with real uploaded Duck.ai captcha image
  console.log("\n[Test 2] Testing Gemini Captcha Service with uploaded Duck.ai image...");
  const sampleImgPath = path.resolve(process.cwd(), "public/assets/aistudio/IMG_________________360_9eaf8f01.png");
  if (fs.existsSync(sampleImgPath)) {
    const b64 = fs.readFileSync(sampleImgPath).toString("base64");
    const solveRes = await geminiCaptchaService.solveCaptchaWithGemini({
      task: "duck",
      image_data: [b64],
      grid: "3x3",
    });
    console.log("✓ Gemini Captcha Solve Result:", {
      success: solveRes.success,
      source: solveRes.source,
      data: solveRes.data,
      modelUsed: solveRes.modelUsed,
      durationMs: solveRes.durationMs,
    });
    if (!solveRes.success || !Array.isArray(solveRes.data)) {
      throw new Error("Gemini Captcha solver failed to return boolean array");
    }
  } else {
    console.warn("Sample image not found at:", sampleImgPath);
  }

  // 3. Verify Duck.ai 5 Slots
  console.log("\n[Test 3] Verifying 5 Duck.ai Slots structure and isolation...");
  const slots = duckAiProvider.getSlots();
  console.log(`✓ Found ${slots.length} Duck.ai slots:`);
  slots.forEach((s, idx) => {
    console.log(`   Slot ${idx + 1}: id="${s.id}", name="${s.name}", status="${s.status}", isBusy=${s.isBusy}`);
  });
  if (slots.length !== 5) {
    throw new Error(`Expected 5 slots, found ${slots.length}`);
  }

  // 4. Verify Anomaly State inspection across slots
  console.log("\n[Test 4] Testing Anomaly State Inspection across slots...");
  for (const s of slots) {
    const anomalyState = await duckAiProvider.getAnomalyChallengeState(s.id);
    console.log(`   Slot ${s.id} Anomaly State: hasChallenge=${anomalyState.hasChallenge}, task="${anomalyState.task}", tilesCount=${anomalyState.tiles?.length || 0}`);
  }

  // 5. Verify Captcha Incidents tracking
  console.log("\n[Test 5] Verifying Captcha Incidents list...");
  const incidents = duckAiProvider.getCaptchaIncidents();
  console.log(`✓ Total recorded incidents: ${incidents.length}`);

  console.log("\n================================================================================");
  console.log("✅ ALL VERIFICATIONS COMPLETED SUCCESSFULLY!");
  console.log("================================================================================");
}

verifyAll().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
