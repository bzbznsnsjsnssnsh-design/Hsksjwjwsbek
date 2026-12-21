import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function inspectBundles() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_bundles_" + Date.now());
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
    const jsUrls: string[] = [];

    page.on("response", async (res) => {
      const url = res.url();
      if (url.endsWith(".js") || url.includes("/_/js/") || url.includes("boq-labs-ai-sandbox")) {
        jsUrls.push(url);
        try {
          const text = await res.text();
          if (text.includes("GEM_PIX_2") || text.includes("HARBOR_SEAL") || text.includes("BELUGA")) {
            console.log("FOUND MODEL CONSTANTS IN JS BUNDLE:", url.slice(0, 100));
            fs.writeFileSync("/tmp/model_bundle.js", text);
          }
        } catch (_) {}
      }
    });

    await page.goto("https://www.google.com", { waitUntil: "domcontentloaded", timeout: 20000 });
    const cdp = await page.target().createCDPSession();
    const cdpCookies = buildCdpCookies(parsed.cookiesMap, rawCookieText);
    await cdp.send("Network.setCookies", { cookies: cdpCookies });

    const projectId = "40fdd858-5175-4f67-971d-d25eaa381c10";
    console.log("Navigating to Flow project page...");
    await page.goto(`https://flow.google.com/project/${projectId}`, { waitUntil: "networkidle2", timeout: 35000 });
    await new Promise((r) => setTimeout(r, 4000));

    console.log(`Loaded ${jsUrls.length} JS scripts.`);
  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

inspectBundles().catch(console.error);
