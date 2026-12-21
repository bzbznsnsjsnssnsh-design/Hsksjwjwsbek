import fs from "fs";
import path from "path";
import { flowBrowserService } from "../server/flowBrowserService.ts";
import { AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";

async function inspectNewSession() {
  console.log("=== Importing new cookies and inspecting Proactive Co-Creator live ===");

  const cookieFilePath = path.resolve(process.cwd(), "data/gemini_cookies.txt");
  const rawCookieData = fs.readFileSync(cookieFilePath, "utf-8");

  // Import cookies
  const importResult = await flowBrowserService.importCookies(rawCookieData);
  console.log("Import Result:", JSON.stringify(importResult, null, 2));

  // Ensure browser session to Co-Creator URL
  console.log("Navigating to AUTHORITATIVE_CO_CREATOR_URL:", AUTHORITATIVE_CO_CREATOR_URL);
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);

  const browser = flowBrowserService.getBrowser();
  if (!browser) {
    console.error("Browser failed to initialize!");
    process.exit(1);
  }

  const pages = await browser.pages();
  const page = pages[0];

  // Wait 6 seconds for redirects / hydration
  console.log("Waiting 6 seconds for page lifecycle...");
  await new Promise((r) => setTimeout(r, 6000));

  const currentUrl = page.url();
  const title = await page.title();
  console.log("Current Page URL:", currentUrl);
  console.log("Current Page Title:", title);

  const screenshotDir = path.resolve(process.cwd(), "public/diagnostic_screens");
  if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });

  const screenPath = path.join(screenshotDir, "proactive_new_cookies_live.jpg");
  await page.screenshot({ path: screenPath, quality: 75, type: "jpeg" });
  console.log("Screenshot saved at:", screenPath);

  // Inspect frames
  const frames = page.frames();
  console.log(`Found ${frames.length} frames:`);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    console.log(`  Frame [${i}]: url = ${f.url()}, name = ${f.name()}`);
  }

  // Check if we are on Google sign-in page or authenticated in AI Studio
  const authState = await page.evaluate(() => {
    const isSignInPage = window.location.href.includes("accounts.google.com");
    const emailElem = document.querySelector('[aria-label*="Google Account:"], [aria-label*="حساب Google:"]');
    const email = emailElem ? emailElem.getAttribute("aria-label") : null;
    const bodySnippet = document.body ? document.body.innerText.slice(0, 300).replace(/\n+/g, " ") : "";
    return {
      isSignInPage,
      email,
      bodySnippet
    };
  });
  console.log("Auth State:", JSON.stringify(authState, null, 2));

  // If iframe exists, inspect inside iframe
  const coCreatorFrame = frames.find(f => f.url().includes("proactive-co-creator") || f.url().includes("run.app"));
  if (coCreatorFrame) {
    console.log("Co-Creator frame detected:", coCreatorFrame.url());
    const frameDetails = await coCreatorFrame.evaluate(() => {
      const selects = Array.from(document.querySelectorAll("select")).map(s => ({
        id: s.id,
        className: s.className,
        options: Array.from(s.options).map(o => o.value)
      }));
      const textareas = Array.from(document.querySelectorAll("textarea")).map(t => ({
        placeholder: t.placeholder,
        value: t.value
      }));
      const buttons = Array.from(document.querySelectorAll("button")).map(b => (b.innerText || b.textContent || "").trim()).filter(Boolean);
      return { selects, textareas, buttonsCount: buttons.length, buttonsSnippet: buttons.slice(0, 15) };
    });
    console.log("Frame Details:", JSON.stringify(frameDetails, null, 2));
  } else {
    console.log("Co-Creator frame not found yet in frames list.");
  }
}

inspectNewSession()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Inspect failed:", err);
    process.exit(1);
  });
