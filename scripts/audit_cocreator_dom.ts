import fs from "fs";
import path from "path";
import { flowBrowserService } from "../server/flowBrowserService.ts";
import { proactiveBrowserManager, AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";

async function auditLiveCoCreator() {
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);
  await proactiveBrowserManager.ensurePrimaryTabOpen();
  const browser = flowBrowserService.getBrowser();
  if (!browser) {
    console.error("Browser not running");
    process.exit(1);
  }
  const pages = await browser.pages();
  const page = pages.find((p) => p.url().includes("proactive_co_creator")) || pages[0];
  if (!page) {
    console.error("No active page");
    process.exit(1);
  }

  console.log("Analyzing page:", page.url(), await page.title());

  // Wait a moment for dynamic applet hydration
  await new Promise((r) => setTimeout(r, 4000));

  // Inspect frames
  const frames = page.frames();
  console.log("Total frames found:", frames.length);

  const frameDetails: any[] = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const u = f.url();
    const name = f.name();
    let textSnippet = "";
    let inputsCount = 0;
    let buttonsCount = 0;
    let imagesCount = 0;
    try {
      const evaluation = await f.evaluate(() => {
        const bodyText = document.body ? document.body.innerText.slice(0, 500) : "";
        const inputs = document.querySelectorAll("input, textarea, [contenteditable='true']");
        const buttons = document.querySelectorAll("button, [role='button']");
        const images = document.querySelectorAll("img, canvas, svg");
        const interactiveElements = Array.from(buttons).map((b) => ({
          text: (b.textContent || "").trim().slice(0, 50),
          ariaLabel: b.getAttribute("aria-label"),
          title: b.getAttribute("title"),
          tag: b.tagName,
          disabled: b.hasAttribute("disabled"),
        }));
        const inputElements = Array.from(inputs).map((inp) => ({
          tag: inp.tagName,
          type: (inp as HTMLInputElement).type,
          placeholder: inp.getAttribute("placeholder"),
          ariaLabel: inp.getAttribute("aria-label"),
          valueLength: (inp as any).value ? (inp as any).value.length : 0,
        }));
        return {
          bodyText,
          inputsCount: inputs.length,
          buttonsCount: buttons.length,
          imagesCount: images.length,
          interactiveElements: interactiveElements.slice(0, 20),
          inputElements,
        };
      });
      frameDetails.push({
        index: i,
        url: u,
        name,
        evaluation,
      });
    } catch (err: any) {
      frameDetails.push({
        index: i,
        url: u,
        name,
        evalError: err?.message,
      });
    }
  }

  // Take a fresh high-resolution screenshot
  await page.screenshot({ path: "public/proactive_audit_screenshot.jpg", fullPage: false });

  const auditReport = {
    analyzedAt: new Date().toISOString(),
    pageUrl: page.url(),
    pageTitle: await page.title(),
    totalFrames: frames.length,
    frames: frameDetails,
  };

  fs.writeFileSync("docs/audit_cocreator_live.json", JSON.stringify(auditReport, null, 2), "utf-8");
  console.log("Audit saved to docs/audit_cocreator_live.json");
}

auditLiveCoCreator().then(() => {
  console.log("Audit complete.");
  process.exit(0);
}).catch((e) => {
  console.error("Audit error:", e);
  process.exit(1);
});
