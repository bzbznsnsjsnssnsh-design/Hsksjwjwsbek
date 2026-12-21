import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function checkSettings() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_check_tune_" + Date.now());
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

    const tuneBtn = await page.$("button[aria-label='Settings']");
    if (tuneBtn) {
      console.log("Clicking button[aria-label='Settings']...");
      await tuneBtn.click();
      await new Promise((r) => setTimeout(r, 1500));
      const result = await page.evaluate(() => {
        const panes = Array.from(document.querySelectorAll(".cdk-overlay-pane, [role='dialog'], [role='menu'], .mat-mdc-menu-panel"));
        return panes.map((p: any) => ({
          text: (p.innerText || "").trim(),
          items: Array.from(p.querySelectorAll("button, [role='menuitem'], [role='radio'], input, mat-select, label")).map((i: any) => ({
            tag: i.tagName,
            text: (i.textContent || "").trim(),
            aria: i.getAttribute("aria-label"),
          }))
        }));
      });
      console.log("Settings panel content:", JSON.stringify(result, null, 2));
    } else {
      console.log("button[aria-label='Settings'] not found");
    }

    // Also check agent instructions
    const instBtn = await page.$("button[aria-label='Agent instructions']");
    if (instBtn) {
      console.log("\nClicking button[aria-label='Agent instructions']...");
      await instBtn.click();
      await new Promise((r) => setTimeout(r, 1500));
      const result = await page.evaluate(() => {
        const panes = Array.from(document.querySelectorAll(".cdk-overlay-pane, [role='dialog'], [role='menu']"));
        return panes.map((p: any) => ({
          text: (p.innerText || "").trim(),
        }));
      });
      console.log("Agent instructions content:", JSON.stringify(result, null, 2));
    }
  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

checkSettings().catch(console.error);
