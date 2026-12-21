import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function inspectSettingsMenu() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_inspect_menu_" + Date.now());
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

    // Check what text settings-trigger-button has
    const triggerInfo = await page.evaluate(() => {
      const btn = document.querySelector(".settings-trigger-button");
      return btn ? { text: (btn.textContent || "").trim(), innerHTML: btn.innerHTML } : null;
    });
    console.log("Settings trigger button info:", triggerInfo);

    // Click Settings button
    const settingsBtn = await page.$("button[aria-label='Settings'], .settings-trigger-button");
    if (settingsBtn) {
      console.log("Clicking Settings button...");
      await settingsBtn.click();
      await new Promise((r) => setTimeout(r, 2000));

      const popoverInfo = await page.evaluate(() => {
        const panes = Array.from(document.querySelectorAll(".cdk-overlay-pane, mat-dialog-container, [role='menu'], [role='dialog'], .mat-mdc-menu-panel"));
        return panes.map((p: any) => ({
          classes: p.className,
          text: (p.textContent || "").trim(),
          elements: Array.from(p.querySelectorAll("button, [role='menuitem'], [role='option'], [role='radio'], mat-radio-button, mat-select, .mat-mdc-menu-item, span")).map((el: any) => ({
            tag: el.tagName,
            text: (el.textContent || "").trim(),
            aria: el.getAttribute("aria-label"),
            role: el.getAttribute("role"),
            className: el.className,
          })).filter((e: any) => e.text.length > 0 && e.text.length < 50),
        }));
      });
      console.log("Popover panes found:", JSON.stringify(popoverInfo, null, 2));
    }
  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

inspectSettingsMenu().catch(console.error);
