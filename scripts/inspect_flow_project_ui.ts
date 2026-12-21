import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function inspectProjectUI() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_inspect_model_aspect_" + Date.now());
  fs.mkdirSync(tempProfileDir, { recursive: true });

  const browser = await (puppeteerExtra as any).launch({
    executablePath,
    userDataDir: tempProfileDir,
    headless: "new",
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--window-size=1600,1000",
    ],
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
    await page.goto(`https://flow.google.com/project/${projectId}`, {
      waitUntil: "networkidle2",
      timeout: 35000,
    });
    await new Promise((r) => setTimeout(r, 3000));

    // Dismiss cookie banner
    try {
      const agree = await page.$(".glue-cookie-notification-bar__accept");
      if (agree) await agree.click();
    } catch (_) {}

    // Find all buttons, labels, and icons in the prompt bar / footer area
    const promptBarElements = await page.evaluate(() => {
      const results: any[] = [];
      const allBtns = Array.from(document.querySelectorAll("button, [role='button'], [role='combobox'], [role='menuitem'], [aria-haspopup]"));
      for (const el of allBtns) {
        const text = (el.textContent || "").trim();
        const aria = el.getAttribute("aria-label") || "";
        const title = el.getAttribute("title") || "";
        const role = el.getAttribute("role") || "";
        const tag = el.tagName;
        const className = el.className || "";
        if (text || aria || title) {
          results.push({ tag, text: text.slice(0, 50), aria, title, role, className: String(className).slice(0, 60) });
        }
      }
      return results;
    });

    console.log(`Found ${promptBarElements.length} interactive elements:`);
    for (const el of promptBarElements) {
      if (
        el.text.toLowerCase().includes("banana") ||
        el.text.toLowerCase().includes("pro") ||
        el.text.toLowerCase().includes("lite") ||
        el.text.includes("16:9") ||
        el.text.includes("9:16") ||
        el.text.includes("1:1") ||
        el.aria.toLowerCase().includes("model") ||
        el.aria.toLowerCase().includes("setting") ||
        el.aria.toLowerCase().includes("aspect") ||
        el.aria.toLowerCase().includes("ratio") ||
        el.title.toLowerCase().includes("model") ||
        el.title.toLowerCase().includes("setting")
      ) {
        console.log("  MATCH:", JSON.stringify(el));
      }
    }

    // Look for settings trigger or model button
    const settingsBtn = await page.$("button[aria-label*='Settings trigger' i], .settings-trigger-button, button[aria-label*='model' i], button[aria-label*='settings' i]");
    if (settingsBtn) {
      console.log("Clicking settings / model button...");
      await settingsBtn.click();
      await new Promise((r) => setTimeout(r, 1500));

      const openedOptions = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll("[role='menuitem'], [role='option'], .mat-mdc-menu-item, mat-option, [role='radiogroup'] *, .settings-panel *"));
        return items.map((i: any) => ({
          tag: i.tagName,
          text: (i.textContent || "").trim().slice(0, 80),
          role: i.getAttribute("role"),
          ariaChecked: i.getAttribute("aria-checked"),
          ariaSelected: i.getAttribute("aria-selected"),
        })).filter(x => x.text);
      });
      console.log(`Opened options (${openedOptions.length}):`, JSON.stringify(openedOptions.slice(0, 40), null, 2));
    } else {
      console.log("No settings/model button matched via selector.");
    }

  } finally {
    await browser.close().catch(() => {});
    try {
      fs.rmSync(tempProfileDir, { recursive: true, force: true });
    } catch (_) {}
  }
}

inspectProjectUI().catch(console.error);
