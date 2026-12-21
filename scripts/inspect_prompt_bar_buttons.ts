import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function inspectPromptBar() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_inspect_pbar_" + Date.now());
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
    console.log(`Navigating to https://flow.google.com/project/${projectId}...`);
    await page.goto(`https://flow.google.com/project/${projectId}`, { waitUntil: "networkidle2", timeout: 35000 });
    await new Promise((r) => setTimeout(r, 4000));

    // Look at all buttons inside the prompt bar container
    const details = await page.evaluate(() => {
      const pm = document.querySelector(".ProseMirror, div[contenteditable='true']");
      let container = pm?.parentElement;
      while (container && container.tagName !== "BODY" && !container.classList.contains("prompt-bar-container") && !container.classList.contains("prompt-container")) {
        if (container.querySelectorAll("button").length > 2) break;
        container = container.parentElement;
      }

      const allBtns = Array.from(document.querySelectorAll("button")).map((b: any) => {
        const r = b.getBoundingClientRect();
        return {
          text: (b.textContent || "").trim(),
          aria: b.getAttribute("aria-label"),
          title: b.getAttribute("title"),
          className: b.className,
          y: Math.round(r.y),
          x: Math.round(r.x),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      }).filter(b => b.y > 650 && b.w > 0);

      return { allBtns };
    });

    console.log("Buttons at the bottom of the screen (y > 650):");
    console.log(JSON.stringify(details.allBtns, null, 2));

  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

inspectPromptBar().catch(console.error);
