import fs from "fs";
import path from "path";
import sharp from "sharp";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";
import { fetchRealFlowSessionContext, generateImageInRemoteFlowProject } from "../server/googleFlowRpcClient.ts";

async function run() {
  const account2Path = path.resolve(process.cwd(), "data/google_flow_account_2_cookies.txt");
  if (!fs.existsSync(account2Path)) {
    console.error("Account 2 cookies missing");
    process.exit(1);
  }

  const raw = fs.readFileSync(account2Path, "utf-8");
  const session = new GoogleFlowSession();
  const parsed = session.parseCredentials(raw);

  const ctx = await fetchRealFlowSessionContext(parsed.cookiesMap, "/");
  console.log("Account 2 Context:", {
    authenticated: ctx.authenticated,
    email: ctx.email ? ctx.email.slice(0, 3) + "***@" + ctx.email.split("@")[1] : "None",
    hasXsrfToken: Boolean(ctx.xsrfToken),
  });

  if (!ctx.authenticated) {
    throw new Error("Account 2 is not authenticated");
  }

  const targetProjectId = "40fdd858-5175-4f67-971d-d25eaa381c10";
  const uniquePrompt = `Manhwa panel, glowing azure spirit fox on celestial obsidian ruins under starry night sky, dramatic cinematic lighting, sharp linework, masterpiece, account_2_verify_${Date.now()}`;

  console.log(`Starting real generation in Account 2 project ${targetProjectId}...`);
  console.log(`Prompt: "${uniquePrompt}"`);

  const genResult = await generateImageInRemoteFlowProject({
    flowProjectId: targetProjectId,
    prompt: uniquePrompt,
    modelDisplayName: "🍌 Nano Banana 2.1",
    aspectRatio: "16:9",
    cookiesMap: parsed.cookiesMap,
    sessionContext: ctx,
    timeoutMs: 90000,
  });

  console.log("\nGeneration Succeeded!");
  console.log("  flowGenerationId:", genResult.flowGenerationId);
  console.log("  flowAssetId:", genResult.flowAssetId);
  console.log("  flowProjectUrl:", genResult.flowProjectUrl);
  console.log("  internalModelId:", genResult.internalModelId);
  console.log("  imageBuffer length:", genResult.imageBuffer.length);

  const meta = await sharp(genResult.imageBuffer).metadata();
  console.log("  Image validation:", {
    format: meta.format,
    width: meta.width,
    height: meta.height,
    channels: meta.channels,
  });

  // Save the candidate image into public/manga_storage/scenes/scene_flow_test_01/candidates/
  const candidateDir = path.resolve(process.cwd(), "public/manga_storage/scenes/scene_flow_test_01/candidates");
  if (!fs.existsSync(candidateDir)) {
    fs.mkdirSync(candidateDir, { recursive: true });
  }

  const fileName = `flow_acc2_${genResult.flowAssetId.slice(0, 8)}_${Date.now()}.jpg`;
  const targetFilePath = path.join(candidateDir, fileName);
  fs.writeFileSync(targetFilePath, genResult.imageBuffer);
  console.log(`Saved validated candidate image to: ${targetFilePath}`);

  console.log("\nVerifying Account 1 cookie file status...");
  const acc1Path = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const stat1 = fs.statSync(acc1Path);
  console.log(`Account 1 cookie file size: ${stat1.size} bytes, mtime: ${stat1.mtime.toISOString()}`);
}

run().catch((err) => {
  console.error("Account 2 Live Generation error:", err?.message || err);
  process.exit(1);
});
