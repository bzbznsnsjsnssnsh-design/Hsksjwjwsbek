import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import puppeteer, { Page } from "puppeteer";

puppeteerExtra.use(StealthPlugin());

const rawCookieText = fs.readFileSync("/app/applet/data/google_flow_cookies.txt", "utf-8");

async function main() {
  const executablePath = "/root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome";
  const tempProfileDir = path.resolve("/tmp/flow_settings_inspect_" + Date.now());
  fs.mkdirSync(tempProfileDir, { recursive: true });

  const browser = await (puppeteerExtra as any).launch({
    executablePath,
    userDataDir: tempProfileDir,
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--window-size=1600,1000"],
    defaultViewport: { width: 1600, height: 1000 },
  });

  const page: Page = (await browser.pages())[0] || (await browser.newPage());
  await page.goto("https://www.google.com", { waitUntil: "domcontentloaded", timeout: 20000 });

  const cdp = await page.target().createCDPSession();
  const cdpCookies: any[] = [];
  for (const line of rawCookieText.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split("\t");
    if (parts.length >= 7) {
      const [domain, , path, secureStr, expiresStr, name, value] = parts;
      const isSecure = secureStr.toUpperCase() === "TRUE" || name.startsWith("__Secure-");
      cdpCookies.push({
        name,
        value,
        domain: domain.startsWith(".") ? domain : `.${domain}`,
        path: path || "/",
        secure: isSecure,
        httpOnly: ["SID", "SSID", "HSID", "APISID", "SAPISID", "__Secure-1PSID", "__Secure-3PSID", "__Secure-1PAPISID", "__Secure-3PAPISID", "OSID", "__Secure-OSID"].includes(name),
        expires: parseInt(expiresStr, 10) || Math.floor(Date.now() / 1000) + 86400 * 365,
      });
    }
  }
  await cdp.send("Network.setCookies", { cookies: cdpCookies });

  const targetProjectId = "40fdd858-5175-4f67-971d-d25eaa381c10";
  await page.goto(`https://flow.google.com/project/${targetProjectId}`, { waitUntil: "networkidle2", timeout: 35000 });
  await new Promise((r) => setTimeout(r, 4000));

  try {
    const agreeBtn = await page.$(".glue-cookie-notification-bar__accept");
    if (agreeBtn) await agreeBtn.click();
  } catch (_) {}

  console.log("Looking for settings trigger button...");
  const settingsBtn = await page.$("button[aria-label*='Settings trigger' i], .settings-trigger-button");
  if (settingsBtn) {
    console.log("Clicking settings trigger button...");
    await settingsBtn.click();
    await new Promise((r) => setTimeout(r, 1500));
    await page.screenshot({ path: "/tmp/flow_settings_opened.jpg" });

    const menuItems = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll("[role='menuitem'], [role='option'], .mat-mdc-menu-item, mat-option, .settings-panel *")).map((el: any) => ({
        tag: el.tagName,
        text: (el.innerText || el.textContent || "").trim().slice(0, 80),
        role: el.getAttribute("role"),
        className: el.className,
      })).filter(i => i.text);
      return items;
    });

    console.log("Menu items found:", JSON.stringify(menuItems.slice(0, 30), null, 2));
  } else {
    console.log("Settings trigger button not found");
  }

  // Also check "Add ingredients to the prompt box" button
  const addIngBtn = await page.$("button[aria-label*='Add ingredients' i], .add-menu-trigger");
  if (addIngBtn) {
    console.log("Clicking add ingredients button...");
    await addIngBtn.click();
    await new Promise((r) => setTimeout(r, 1500));
    const addMenuItems = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll("[role='menuitem'], .mat-mdc-menu-item")).map((el: any) => ({
        text: (el.innerText || el.textContent || "").trim().slice(0, 80),
      })).filter(i => i.text);
      return items;
    });
    console.log("Add ingredients menu items:", JSON.stringify(addMenuItems, null, 2));
  }

  await browser.close();
}

main().catch(console.error);
