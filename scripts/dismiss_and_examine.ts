import { flowBrowserService } from "../server/flowBrowserService.ts";
import { proactiveBrowserManager, AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";

async function dismissBannersAndExamine() {
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);
  const browser = flowBrowserService.getBrowser();
  if (!browser) return;
  const pages = await browser.pages();
  const page = pages.find((p) => p.url().includes("proactive_co_creator")) || pages[0];
  if (!page) return;

  console.log("Current page URL:", page.url());

  // Click "OK, got it" or "Skip" or close dialogs
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button, [role='button']")) as HTMLElement[];
    for (const b of buttons) {
      const text = (b.textContent || "").trim();
      if (text.includes("OK, got it") || text.includes("Skip") || text.includes("Got it")) {
        console.log("Clicking dialog button:", text);
        b.click();
      }
    }
  });

  await new Promise((r) => setTimeout(r, 2000));

  await page.screenshot({ path: "public/proactive_cleared_screenshot.jpg" });
  console.log("Screenshot after dismissing banners saved to public/proactive_cleared_screenshot.jpg");

  const state = await page.evaluate(() => {
    const promptTextarea = document.querySelector('textarea[placeholder*="Make changes"], textarea[placeholder*="Ask"], textarea') as HTMLTextAreaElement | null;
    const sendButton = document.querySelector('button[aria-label*="Send"], button[aria-label*="run"], button[type="submit"]') as HTMLElement | null;
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    const previewTab = document.querySelector('button[aria-label="Preview"], [role="tab"]:has-text("Preview")') as HTMLElement | null;
    const codeTab = document.querySelector('button[aria-label="Code"]') as HTMLElement | null;
    const artifactsTab = document.querySelector('button[aria-label="Artifacts"]') as HTMLElement | null;

    return {
      hasPromptTextarea: Boolean(promptTextarea),
      promptPlaceholder: promptTextarea?.placeholder || null,
      hasSendButton: Boolean(sendButton),
      hasFileInput: Boolean(fileInput),
      hasPreviewTab: Boolean(previewTab),
      hasCodeTab: Boolean(codeTab),
      hasArtifactsTab: Boolean(artifactsTab),
      currentUrl: window.location.href,
      pageTitle: document.title,
    };
  });

  console.log("Proactive Co-Creator Clean State:", JSON.stringify(state, null, 2));
}

dismissBannersAndExamine().then(() => {
  process.exit(0);
}).catch((e) => {
  console.error(e);
  process.exit(1);
});
