import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function inspectAgentActions() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_inspect_actions_" + Date.now());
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

    // Click article_spark (Agent instructions)
    const agentBtn = await page.$("button[aria-label*='Agent instructions' i]");
    if (agentBtn) {
      console.log("Clicking Agent instructions button...");
      await agentBtn.click();
      await new Promise((r) => setTimeout(r, 1500));
      const popover = await page.evaluate(() => {
        const panes = Array.from(document.querySelectorAll(".cdk-overlay-pane, mat-dialog-container, [role='dialog'], [role='menu']"));
        return panes.map((p: any) => ({
          text: (p.textContent || "").trim().slice(0, 500),
          html: p.innerHTML.slice(0, 500),
        }));
      });
      console.log("Agent instructions overlay:", JSON.stringify(popover, null, 2));
    }

    // Click Add ingredients button
    const addBtn = await page.$("button[aria-label*='Add ingredients' i]");
    if (addBtn) {
      console.log("Clicking Add ingredients button...");
      await addBtn.click();
      await new Promise((r) => setTimeout(r, 1500));
      const addMenu = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll(".cdk-overlay-pane, [role='menu'], [role='menuitem']"));
        return items.map((it: any) => (it.textContent || "").trim().slice(0, 200));
      });
      console.log("Add menu items:", addMenu);
    }
  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

inspectAgentActions().catch(console.error);
