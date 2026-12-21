import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function inspectSubmitAgentRun() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_inspect_submit_" + Date.now());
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

    let submitReq: any = null;
    let submitRes: any = null;

    page.on("request", (req) => {
      const u = req.url();
      if (u.includes("SubmitAgentRun")) {
        submitReq = {
          url: u,
          headers: req.headers(),
          postData: req.postData(),
        };
      }
    });

    page.on("response", async (res) => {
      const u = res.url();
      if (u.includes("SubmitAgentRun")) {
        try {
          const text = await res.text();
          submitRes = {
            status: res.status(),
            headers: res.headers(),
            body: text,
          };
        } catch (e: any) {
          submitRes = { error: e.message };
        }
      }
    });

    await page.goto("https://www.google.com", { waitUntil: "domcontentloaded", timeout: 20000 });
    const cdp = await page.target().createCDPSession();
    const cdpCookies = buildCdpCookies(parsed.cookiesMap, rawCookieText);
    await cdp.send("Network.setCookies", { cookies: cdpCookies });

    const projectId = "40fdd858-5175-4f67-971d-d25eaa381c10";
    await page.goto(`https://flow.google.com/project/${projectId}`, { waitUntil: "networkidle2", timeout: 35000 });
    await new Promise((r) => setTimeout(r, 4000));

    console.log("Typing and submitting prompt...");
    await page.waitForSelector(".ProseMirror, div[contenteditable='true']", { timeout: 15000 });
    await page.click(".ProseMirror, div[contenteditable='true']");
    await new Promise((r) => setTimeout(r, 300));
    await page.keyboard.type("Ancient mystic crystal cavern glowing with emerald light", { delay: 5 });
    await new Promise((r) => setTimeout(r, 500));
    await page.keyboard.press("Enter");

    await new Promise((r) => setTimeout(r, 5000));

    if (submitReq) {
      console.log("\n--- SUBMIT REQUEST ---");
      console.log("URL:", submitReq.url);
      console.log("PostData:", submitReq.postData);
      try {
        const decoded = decodeURIComponent(submitReq.postData);
        console.log("Decoded PostData:", decoded);
        const match = decoded.match(/f\.req=(.*?)&at=/);
        if (match) {
          console.log("Parsed f.req JSON:", JSON.stringify(JSON.parse(match[1]), null, 2));
        }
      } catch (e) {
        console.log("Error parsing:", e);
      }
    } else {
      console.log("No SubmitAgentRun request captured.");
    }

    if (submitRes) {
      console.log("\n--- SUBMIT RESPONSE ---");
      console.log("Status:", submitRes.status);
      console.log("Body:", submitRes.body?.slice(0, 1500));
    }

  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

inspectSubmitAgentRun().catch(console.error);
