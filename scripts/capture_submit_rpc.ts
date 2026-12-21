import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function captureSubmitRpc() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_capture_submit_" + Date.now());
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

    const capturedRpcs: any[] = [];
    page.on("request", (req) => {
      const u = req.url();
      if (req.method() === "POST" && (u.includes("batchexecute") || u.includes("google.com"))) {
        capturedRpcs.push({
          url: u,
          postData: req.postData()?.slice(0, 1000),
          time: Date.now(),
        });
      }
    });

    await page.goto("https://www.google.com", { waitUntil: "domcontentloaded", timeout: 20000 });
    const cdp = await page.target().createCDPSession();
    const cdpCookies = buildCdpCookies(parsed.cookiesMap, rawCookieText);
    await cdp.send("Network.setCookies", { cookies: cdpCookies });

    const projectId = "40fdd858-5175-4f67-971d-d25eaa381c10";
    await page.goto(`https://flow.google.com/project/${projectId}`, { waitUntil: "networkidle2", timeout: 35000 });
    await new Promise((r) => setTimeout(r, 4000));

    // Clear requests before typing prompt
    capturedRpcs.length = 0;
    const submitStart = Date.now();

    console.log("Typing and submitting prompt...");
    await page.waitForSelector(".ProseMirror, div[contenteditable='true']", { timeout: 15000 });
    await page.click(".ProseMirror, div[contenteditable='true']");
    await new Promise((r) => setTimeout(r, 300));
    await page.keyboard.type("Cyberpunk alley glowing cyan signs, digital rain", { delay: 5 });
    await new Promise((r) => setTimeout(r, 500));
    await page.keyboard.press("Enter");

    await new Promise((r) => setTimeout(r, 4000));

    console.log(`Captured ${capturedRpcs.length} POST requests after Enter:`);
    for (const r of capturedRpcs) {
      console.log(`URL: ${r.url.slice(0, 120)}`);
      console.log(`PostData: ${r.postData?.slice(0, 300)}`);
      console.log("---");
    }

  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

captureSubmitRpc().catch(console.error);
