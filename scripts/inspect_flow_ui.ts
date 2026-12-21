import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import puppeteer, { Page } from "puppeteer";
import { googleFlowProvider } from "../server/googleFlowProvider.ts";

puppeteerExtra.use(StealthPlugin());

async function inspectUi() {
  const cookiePath = path.resolve(process.cwd(), "data/google_flow_cookies.txt");
  const cookieTxt = fs.readFileSync(cookiePath, "utf-8");
  const projectId = "40fdd858-5175-4f67-971d-d25eaa381c10";

  const executablePath = "/root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome";
  const tempProfileDir = path.resolve("/tmp/cookie_inspect_" + Date.now());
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
      "--disable-blink-features=AutomationControlled",
      "--window-size=1600,1000",
      "--lang=en-US,en",
    ],
    defaultViewport: { width: 1600, height: 1000 },
  });

  const page: Page = (await browser.pages())[0] || (await browser.newPage());

  const networkCalls: any[] = [];
  page.on("request", (req) => {
    const url = req.url();
    if (url.includes("FlowService") || url.includes("Agent") || url.includes("batchexecute") || url.includes("run")) {
      networkCalls.push({
        url,
        method: req.method(),
        postData: req.postData()?.slice(0, 300),
      });
    }
  });

  await page.goto("https://www.google.com", { waitUntil: "domcontentloaded", timeout: 20000 });

  const cdp = await page.target().createCDPSession();
  const cdpCookies: any[] = [];
  const lines = cookieTxt.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split("\t");
    if (parts.length >= 7) {
      const [domain, , cpath, secureStr, expiresStr, name, value] = parts;
      const isSecure = secureStr.toUpperCase() === "TRUE" || name.startsWith("__Secure-");
      cdpCookies.push({
        name,
        value,
        domain: domain.startsWith(".") ? domain : `.${domain}`,
        path: cpath || "/",
        secure: isSecure,
        httpOnly: ["SID", "SSID", "HSID", "APISID", "SAPISID", "__Secure-1PSID", "__Secure-3PSID", "__Secure-1PAPISID", "__Secure-3PAPISID", "OSID", "__Secure-OSID"].includes(name),
        sameSite: name.includes("3P") ? "None" : undefined,
        expires: parseInt(expiresStr, 10) || Math.floor(Date.now() / 1000) + 86400 * 365,
      });
    }
  }
  await cdp.send("Network.setCookies", { cookies: cdpCookies });

  const projectUrl = `https://flow.google.com/project/${projectId}`;
  console.log(`[Inspect] Navigating to ${projectUrl}...`);
  await page.goto(projectUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
  await new Promise((r) => setTimeout(r, 5000));

  await page.screenshot({ path: "/tmp/flow_project_initial.jpg" });

  const uiAnalysis = await page.evaluate(() => {
    const prose = document.querySelector("div.ProseMirror");
    let containerInfo: any = null;
    if (prose) {
      const parent = prose.closest("form, [class*='prompt'], [class*='input'], [class*='bar'], footer, [class*='bottom']");
      const nearbyButtons = parent
        ? Array.from(parent.querySelectorAll("button, [role='button']")).map((b: any) => ({
            tag: b.tagName,
            text: (b.innerText || b.textContent || "").trim(),
            ariaLabel: b.getAttribute("aria-label"),
            title: b.getAttribute("title"),
            className: b.className,
            disabled: b.disabled,
          }))
        : [];
      containerInfo = {
        parentTag: parent?.tagName,
        parentClass: parent?.className,
        nearbyButtons,
      };
    }

    const allButtons = Array.from(document.querySelectorAll("button, [role='button']")).map((b: any) => ({
      text: (b.innerText || b.textContent || "").trim().slice(0, 50),
      ariaLabel: b.getAttribute("aria-label"),
      title: b.getAttribute("title"),
      className: b.className,
      disabled: (b as any).disabled,
    })).filter((b) => b.text || b.ariaLabel || b.title);

    return {
      containerInfo,
      allButtons,
    };
  });

  console.log("[Inspect] UI Analysis:", JSON.stringify(uiAnalysis, null, 2));

  // Now let's try typing into ProseMirror and see what happens
  console.log("[Inspect] Typing prompt into ProseMirror...");
  await page.focus("div.ProseMirror");
  await page.keyboard.type("A high-tech cyberpunk laboratory at night", { delay: 10 });
  await new Promise((r) => setTimeout(r, 1000));

  await page.screenshot({ path: "/tmp/flow_project_typed.jpg" });

  // Re-check nearby buttons now that text is entered
  const buttonsAfterTyping = await page.evaluate(() => {
    const prose = document.querySelector("div.ProseMirror");
    const parent = prose?.closest("form, [class*='prompt'], [class*='input'], [class*='bar'], footer, [class*='bottom']") || prose?.parentElement?.parentElement;
    return parent
      ? Array.from(parent.querySelectorAll("button, [role='button']")).map((b: any) => ({
          tag: b.tagName,
          text: (b.innerText || b.textContent || "").trim(),
          ariaLabel: b.getAttribute("aria-label"),
          title: b.getAttribute("title"),
          className: b.className,
          disabled: b.disabled,
        }))
      : [];
  });
  console.log("[Inspect] Buttons after typing:", JSON.stringify(buttonsAfterTyping, null, 2));

  // Try clicking the submit/generate button or pressing Enter
  console.log("[Inspect] Trying click on submit/send button...");
  const clicked = await page.evaluate(() => {
    const prose = document.querySelector("div.ProseMirror");
    const parent = prose?.closest("form, [class*='prompt'], [class*='input'], [class*='bar'], footer, [class*='bottom']") || prose?.parentElement?.parentElement;
    if (parent) {
      const btn = parent.querySelector("button:not([disabled]), [role='button']:not([aria-disabled='true'])");
      if (btn) {
        (btn as HTMLElement).click();
        return { clicked: true, text: (btn as HTMLElement).innerText, aria: btn.getAttribute("aria-label") };
      }
    }
    return { clicked: false };
  });
  console.log("[Inspect] Button click result:", clicked);

  // If not clicked, try pressing Enter
  if (!clicked.clicked) {
    console.log("[Inspect] Trying Enter keypress...");
    await page.keyboard.press("Enter");
  }

  // Wait 5 seconds and check network calls
  await new Promise((r) => setTimeout(r, 5000));
  await page.screenshot({ path: "/tmp/flow_project_after_submit.jpg" });
  console.log("[Inspect] Network calls recorded during submit:", JSON.stringify(networkCalls, null, 2));

  await browser.close();
}

inspectUi().catch(console.error);
