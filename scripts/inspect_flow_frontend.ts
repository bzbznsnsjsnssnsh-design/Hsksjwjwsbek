import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function inspectFlowFrontend() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_inspect_frontend_" + Date.now());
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

    // Inspect window and Angular/Lit state, search for model IDs in script contents or localStorage
    const pageInfo = await page.evaluate(() => {
      // Look for localStorage / sessionStorage
      const storage: Record<string, string> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) storage[k] = localStorage.getItem(k) || "";
      }

      // Check WIZ_global_data
      const wiz = (window as any).WIZ_global_data || {};

      // Check all script tags content or src
      const scripts = Array.from(document.querySelectorAll("script")).map(s => s.src || s.textContent?.slice(0, 200));

      return { storage, wizKeys: Object.keys(wiz), scriptsCount: scripts.length };
    });

    console.log("Storage:", JSON.stringify(pageInfo.storage, null, 2));
    console.log("WIZ keys:", pageInfo.wizKeys);

    // Let's search inside the project's loaded JS bundles for "GEM_PIX_2", "HARBOR_SEAL", "BELUGA", "ogiZ0b"
    const jsUrls = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("script[src]")).map((s: any) => s.src);
    });
    console.log("Loaded JS URLs:", jsUrls);

  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

inspectFlowFrontend().catch(console.error);
