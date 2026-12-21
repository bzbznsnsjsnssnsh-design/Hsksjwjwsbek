import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function monitorFlowNetwork() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_monitor_net_" + Date.now());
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

    const rpcs: any[] = [];
    page.on("request", (req) => {
      const u = req.url();
      if (u.includes("batchexecute") || u.includes("rpc") || u.includes("service") || u.includes("submit") || u.includes("generate")) {
        rpcs.push({
          type: "REQUEST",
          url: u,
          postData: req.postData()?.slice(0, 500),
          method: req.method(),
        });
      }
    });

    page.on("response", async (res) => {
      const u = res.url();
      if (u.includes("batchexecute")) {
        try {
          const text = await res.text();
          rpcs.push({
            type: "RESPONSE",
            url: u,
            status: res.status(),
            textPreview: text.slice(0, 400),
          });
        } catch (_) {}
      }
    });

    await page.goto("https://www.google.com", { waitUntil: "domcontentloaded", timeout: 20000 });
    const cdp = await page.target().createCDPSession();
    const cdpCookies = buildCdpCookies(parsed.cookiesMap, rawCookieText);
    await cdp.send("Network.setCookies", { cookies: cdpCookies });

    const projectId = "40fdd858-5175-4f67-971d-d25eaa381c10";
    console.log(`Navigating to https://flow.google.com/project/${projectId}...`);
    await page.goto(`https://flow.google.com/project/${projectId}`, { waitUntil: "networkidle2", timeout: 35000 });
    await new Promise((r) => setTimeout(r, 4000));

    console.log(`Captured ${rpcs.length} RPCs/requests:`);
    for (const r of rpcs) {
      console.log(r);
    }
  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

monitorFlowNetwork().catch(console.error);
