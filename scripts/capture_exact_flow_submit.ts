import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function captureExactSubmit() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_capture_exact_" + Date.now());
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

    const captured: any[] = [];
    page.on("request", (req) => {
      const u = req.url();
      if (req.method() === "POST") {
        captured.push({
          url: u,
          headers: req.headers(),
          postData: req.postData(),
        });
      }
    });

    await page.goto("https://www.google.com", { waitUntil: "domcontentloaded", timeout: 20000 });
    const cdp = await page.target().createCDPSession();
    const cdpCookies = buildCdpCookies(parsed.cookiesMap, rawCookieText);
    await cdp.send("Network.setCookies", { cookies: cdpCookies });

    const projectId = "1dc862d1-47db-44c9-bab3-c41d7239552f";
    console.log(`Navigating to https://flow.google.com/project/${projectId}...`);
    await page.goto(`https://flow.google.com/project/${projectId}`, { waitUntil: "domcontentloaded", timeout: 35000 });

    try {
      const agreeBtn = await page.$(".glue-cookie-notification-bar__accept");
      if (agreeBtn) await agreeBtn.click();
    } catch (_) {}

    await page.waitForSelector(".ProseMirror, div[contenteditable='true']", { timeout: 20000 });
    console.log("ProseMirror editor ready.");

    // Clear requests before typing
    captured.length = 0;

    await page.click(".ProseMirror, div[contenteditable='true']");
    await page.keyboard.type("Test capture prompt for direct rpc analysis", { delay: 1 });
    await new Promise((r) => setTimeout(r, 100));

    console.log("Pressing Enter to submit prompt...");
    await page.keyboard.press("Enter");

    await new Promise((r) => setTimeout(r, 6000));

    console.log(`Captured ${captured.length} POST requests after submission:`);
    for (let i = 0; i < captured.length; i++) {
      const c = captured[i];
      console.log(`\n[Request ${i + 1}] URL: ${c.url}`);
      const pd = c.postData || "";
      if (pd.includes("f.req=")) {
        const decoded = decodeURIComponent(pd);
        console.log(`Decoded postData (first 500 chars): ${decoded.slice(0, 500)}`);
        const rpcMatch = decoded.match(/\[\[\["([^"]+)"/);
        if (rpcMatch) {
          console.log(`RPC ID: ${rpcMatch[1]}`);
        }
      } else {
        console.log(`Raw postData (first 300 chars): ${pd.slice(0, 300)}`);
      }
    }
  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

captureExactSubmit().catch(console.error);
