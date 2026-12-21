import fs from "fs";
import path from "path";
import { flowBrowserService } from "../server/flowBrowserService.ts";
import { AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";

async function dismissModalAndInspect() {
  console.log("=== Dismissing modal and inspecting Proactive Co-Creator ===");
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);
  const browser = flowBrowserService.getBrowser();
  if (!browser) {
    console.error("No browser");
    process.exit(1);
  }

  const pages = await browser.pages();
  const page = pages[0];

  // Click "Skip" button on the modal
  console.log("Clicking Skip on modal...");
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button"));
    const skipBtn = buttons.find(b => (b.innerText || b.textContent || "").trim() === "Skip");
    if (skipBtn) {
      skipBtn.click();
      console.log("Clicked Skip button");
    }
  });

  await new Promise(r => setTimeout(r, 2000));

  // If there's another modal or "OK, got it", click it
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button"));
    for (const b of buttons) {
      const txt = (b.innerText || b.textContent || "").trim();
      if (["Got it", "OK, got it", "Next", "Done", "Dismiss", "Close"].includes(txt)) {
        b.click();
      }
    }
  });

  await new Promise(r => setTimeout(r, 3000));

  // Take screenshot after dismissing modal
  const screenshotDir = path.resolve(process.cwd(), "public/diagnostic_screens");
  const postModalShot = path.join(screenshotDir, "cocreator_post_modal.jpg");
  await page.screenshot({ path: postModalShot, type: "jpeg", quality: 75 });
  console.log("Screenshot after modal dismissal saved at:", postModalShot);

  // Now find the applet iframe
  const iframes = await page.evaluate(() => {
    return Array.from(document.querySelectorAll("iframe")).map(f => ({
      src: f.src,
      id: f.id,
      name: f.name,
      className: f.className,
      rect: {
        x: f.getBoundingClientRect().x,
        y: f.getBoundingClientRect().y,
        w: f.getBoundingClientRect().width,
        h: f.getBoundingClientRect().height,
      }
    }));
  });
  console.log("Found iframes on page:", JSON.stringify(iframes, null, 2));

  // Find frames in Puppeteer
  const frames = page.frames();
  console.log("Puppeteer frames count:", frames.length);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    console.log(`Frame ${i} URL: ${f.url()}`);
    if (f.url().includes("run.app") || f.url().includes("proactive") || f !== page.mainFrame()) {
      try {
        const frameContent = await f.evaluate(() => {
          return {
            title: document.title,
            bodyLength: document.body ? document.body.innerText.length : 0,
            bodySnippet: document.body ? document.body.innerText.slice(0, 400).replace(/\n+/g, " ") : "",
            buttons: Array.from(document.querySelectorAll("button")).map(b => (b.innerText || b.textContent || "").trim()).filter(Boolean),
            inputs: Array.from(document.querySelectorAll("input, textarea")).map(el => ({
              tag: el.tagName,
              type: (el as any).type,
              placeholder: (el as any).placeholder
            }))
          };
        });
        console.log(`Frame ${i} content:`, JSON.stringify(frameContent, null, 2));
      } catch (err: any) {
        console.log(`Frame ${i} error:`, err.message);
      }
    }
  }

  process.exit(0);
}

dismissModalAndInspect().catch(e => {
  console.error("Error:", e);
  process.exit(1);
});
