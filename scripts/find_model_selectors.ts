import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function findModelAndAspectSelectors() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_find_selectors_" + Date.now());
  fs.mkdirSync(tempProfileDir, { recursive: true });

  const browser = await (puppeteerExtra as any).launch({
    executablePath,
    userDataDir: tempProfileDir,
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--window-size=1600,1000"],
    defaultViewport: { width: 1600, height: 1000 },
  });

  try {
    const page: Page = (await browser.pages())[0] || (await browser.newPage());
    await page.goto("https://www.google.com", { waitUntil: "domcontentloaded", timeout: 20000 });

    const cdp = await page.target().createCDPSession();
    const cdpCookies = buildCdpCookies(parsed.cookiesMap, rawCookieText);
    await cdp.send("Network.setCookies", { cookies: cdpCookies });

    const projectId = "40fdd858-5175-4f67-971d-d25eaa381c10";
    await page.goto(`https://flow.google.com/project/${projectId}`, { waitUntil: "networkidle2", timeout: 35000 });
    await new Promise((r) => setTimeout(r, 4000));

    // Search for all elements containing "Banana" or "Aspect" or "Ratio" or "16:9" or "Pro" or "Lite"
    const matches = await page.evaluate(() => {
      const all = Array.from(document.querySelectorAll("*"));
      const res: any[] = [];
      for (const el of all) {
        if (el.children.length > 3) continue;
        const text = (el.textContent || "").trim();
        const aria = el.getAttribute("aria-label") || "";
        if (
          text.includes("Banana") ||
          text.includes("Nano") ||
          text.includes("BELUGA") ||
          text.includes("HARBOR") ||
          text.includes("GEM_PIX") ||
          text.includes("16:9") ||
          text.includes("9:16") ||
          text.includes("Aspect") ||
          aria.includes("Banana") ||
          aria.includes("model") ||
          aria.includes("Model") ||
          aria.includes("Aspect")
        ) {
          const rect = el.getBoundingClientRect();
          res.push({
            tag: el.tagName,
            text: text.slice(0, 100),
            aria,
            className: el.className,
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            w: Math.round(rect.width),
            h: Math.round(rect.height),
          });
        }
      }
      return res;
    });

    console.log("Found matches in DOM:", JSON.stringify(matches, null, 2));

    // Also check what buttons exist around the prompt bar (y > 700)
    const bottomButtons = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("button, [role='button'], mat-select, [aria-haspopup]"));
      return btns.map((b: any) => {
        const r = b.getBoundingClientRect();
        return {
          tag: b.tagName,
          text: (b.textContent || "").trim().slice(0, 50),
          aria: b.getAttribute("aria-label"),
          title: b.getAttribute("title"),
          className: b.className,
          r: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        };
      }).filter((b: any) => b.r.y > 600 && b.r.w > 0);
    });
    console.log("Bottom buttons around prompt bar:", JSON.stringify(bottomButtons, null, 2));

  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

findModelAndAspectSelectors().catch(console.error);
