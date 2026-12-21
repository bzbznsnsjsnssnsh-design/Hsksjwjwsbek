import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer";
import { getChromeExecutablePath, buildCdpCookies } from "../server/googleFlowRpcClient.ts";
import { GoogleFlowSession } from "../server/googleFlowProvider.ts";

(puppeteerExtra as any).use(StealthPlugin());

async function dumpModelControls() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const rawCookieText = fs.readFileSync(cookiePath, "utf-8");
  const session = new GoogleFlowSession("account_1");
  const parsed = session.parseCredentials(rawCookieText);

  const executablePath = getChromeExecutablePath();
  const tempProfileDir = path.resolve("/tmp/flow_dump_model_ctrls_" + Date.now());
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

    // Focus editor first
    await page.click(".ProseMirror, div[contenteditable='true']");
    await new Promise((r) => setTimeout(r, 1000));

    // Inspect the right-hand side panel or prompt bar controls
    const editorControls = await page.evaluate(() => {
      // Look for any model dropdown or chips
      const chipsAndSelects = Array.from(document.querySelectorAll("mat-select, mat-chip, .model-selector, .aspect-ratio-selector, [role='listbox'], [aria-haspopup='listbox']")).map((el: any) => ({
        tag: el.tagName,
        text: (el.textContent || "").trim(),
        aria: el.getAttribute("aria-label"),
        className: el.className,
      }));
      return chipsAndSelects;
    });
    fs.writeFileSync("/tmp/editor_controls.json", JSON.stringify(editorControls, null, 2));
    console.log("Editor controls count:", editorControls.length);

    // Click "Add ingredients to the prompt box" (add button)
    const addBtn = await page.$("button[aria-label*='ingredients' i]");
    if (addBtn) {
      await addBtn.click();
      await new Promise((r) => setTimeout(r, 1500));
      const addMenu = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll("[role='menuitem'], .mat-mdc-menu-item"));
        return items.map((i: any) => (i.textContent || "").trim());
      });
      fs.writeFileSync("/tmp/add_menu.json", JSON.stringify(addMenu, null, 2));
      console.log("Add menu items:", addMenu);
    }
  } finally {
    await browser.close().catch(() => {});
    try { fs.rmSync(tempProfileDir, { recursive: true, force: true }); } catch (_) {}
  }
}

dumpModelControls().catch(console.error);
