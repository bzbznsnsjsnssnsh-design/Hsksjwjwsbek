import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import puppeteer, { Page } from "puppeteer";

puppeteerExtra.use(StealthPlugin());

const rawCookieText = `
.google.com	TRUE	/	FALSE	1795849939	SEARCH_SAMESITE	CgQI_aAB
.google.com	TRUE	/	TRUE	1808127097	AEC	Aaa9EJq7NQk5EACyQbXokWrUjONsmaYOzQMmdOL_5R7YP--v0slzeQ3_cw
.google.com	TRUE	/	FALSE	1808127203	SID	g.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lAXCHOXt4rzOTmfgVRQ84m2gACgYKAXASARISFQHGX2MiCnaSl83mSUJ_WndCKB2g1xoVAUF8yKqLheaci3q7hErZEyk0TOdQ0076
.google.com	TRUE	/	TRUE	1808127203	__Secure-1PSID	g.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lANEqr4rQRl9HDXsWH-RkW9gACgYKAV0SARISFQHGX2Mi8gKjeLys4HkkxomgV_9QPhoVAUF8yKr-4_Br42iX-Df_Koiih_M00076
.google.com	TRUE	/	TRUE	1808127203	__Secure-3PSID	g.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lAaslGce8DhlMKtDhSKpvG6QACgYKAb8SARISFQHGX2MiTR01xh0VwNbK_Y5yodSsghoVAUF8yKrXJeeWsf_RZjPnFCb7Mw8D0076
.google.com	TRUE	/	FALSE	1808127203	HSID	AUeI1sqk9zcePXt_N
.google.com	TRUE	/	TRUE	1808127203	SSID	AiLhZpQL0_YCtpb6i
.google.com	TRUE	/	FALSE	1808127203	APISID	qXclQ1ODB5JahNG3/ACuwn6pKPTas7dkXu
.google.com	TRUE	/	TRUE	1808127203	SAPISID	DW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com	TRUE	/	TRUE	1808127203	__Secure-1PAPISID	DW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com	TRUE	/	TRUE	1808127203	__Secure-3PAPISID	DW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com	TRUE	/	TRUE	1808381804	NID	CpEDCAESwwIBOxGDSGSxm2YQTwPMcvBpbJ6g396ArcRVHfN_B3sd51a3IDiXfPmzbT_NHuKabb7xUjUcUUPX1XZxN_OSZ622Qj8sg5niOFKWuzelSU6L_tp-vs3p4kE3dRfR947HB5OgHycAmO7JSPSGzY5RwPU3Umy5nfB25ilyQPfTraK9ALE9vzVwfB4AKx-gAXV4pCkaHbIl3sTUlr_W_ME4gp9udWNLpDu0LFkDELZ9cOIQBOR5Oo7rc46jLK9F0YaQMD1W6A_EUaDtmNRj_zpFSZCxzkr4rs8KY1UMcYiWugNK_gvkgTr7BbhqMgmbZNhtkeDvYp7un8z_aemG6p37iNpB5Q5ehSzf0bnpjyvN3d7HZlKBLJ_lXOPBDkQy0bJSZ8KjKCW8sv8Mti-LgfQNcsnEVd5Xz-E-b4PCvTyXPD4x23Ze7CgBMkUB0qwHz4UjTGqBHIbSA_ww-g6wYVX78cevMmxxbkeftFcYNngVky4Z-B_cUtCRxFT0uQwJe3385Xi6GAw9l-iT7zXftgk
flow.google.com	FALSE	/	TRUE	1808381837	OSID	g.a000EAkQy-GapPHO4TqWZp7aOLPuvYkDeNMeLtsaN8PFm0P8S-kV3EVQttYtAHB91RIx6Fx5LwACgYKAe4SARISFQHGX2MiKXCdOhF-EMjYtnvEt7oFBRoVAUF8yKoJRfdNOcrnfZYsPe1s3hKX0076
flow.google.com	FALSE	/	TRUE	1808381837	__Secure-OSID	g.a000EAkQy-GapPHO4TqWZp7aOLPuvYkDeNMeLtsaN8PFm0P8S-kV7HjqEr2EUfuKdZnRNzqQyQACgYKAZMSARISFQHGX2MipL7swgwZtMqRmeYwehwmLRoVAUF8yKr9faXdFZuXFm0uBfcUDCMn0076
.google.com	TRUE	/	FALSE	1808382310	SIDCC	APD_SKFbS1lYQ7DK1nIdzMUS72NkBfTp4aDB7rQ5gE4Ng76dhU3eR6QiC7MvwiwitbPzkyUSRA
.google.com	TRUE	/	TRUE	1808382310	__Secure-1PSIDCC	APD_SKH3dR6_VXMxqb4Vp2IuXzch5VpcbS5fj59w0pBUI7ne-nyw0_GsBwpr2ZjOcpOhKk_ZDg
.google.com	TRUE	/	TRUE	1808382310	__Secure-3PSIDCC	APD_SKGIj2c0FpNGsImeKOF9LHkBajXzC95o-xFfrbMoO59_WIcwcqqqDsUrHbfrmVNnP0IY7So
`;

interface ParsedCookie {
  domain: string;
  name: string;
  value: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  expires?: number;
}

function parseNetscapeCookies(text: string): ParsedCookie[] {
  const lines = text.split("\n");
  const cookies: ParsedCookie[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split("\t");
    if (parts.length >= 7) {
      const [domain, , path, secureStr, expiresStr, name, value] = parts;
      cookies.push({
        domain,
        path,
        secure: secureStr.toUpperCase() === "TRUE",
        httpOnly: false, // Netscape format doesn't explicitly mark HttpOnly unless #HttpOnly_ prefix
        expires: parseInt(expiresStr, 10) || undefined,
        name,
        value,
      });
    }
  }
  return cookies;
}

async function runInvestigation() {
  const parsedCookies = parseNetscapeCookies(rawCookieText);
  console.log(`[Cookies] Parsed ${parsedCookies.length} cookies from input.`);
  parsedCookies.forEach((c) => console.log(` - ${c.name} (domain: ${c.domain})`));

  const outputDir = path.resolve("./public/diagnostic_screens/cookies_study");
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // Find Chrome executable
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    process.env.CHROME_BIN,
    "/root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome",
    "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
    "/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean) as string[];

  let executablePath = "";
  try {
    executablePath = puppeteer.executablePath();
  } catch (_) {}
  if (!executablePath || !fs.existsSync(executablePath)) {
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        executablePath = c;
        break;
      }
    }
  }

  console.log(`[Browser] Using executable: ${executablePath}`);

  const browser = await (puppeteerExtra as any).launch({
    executablePath,
    headless: "new",
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--disable-blink-features=AutomationControlled",
      "--window-size=1400,900",
      "--lang=en-US,en",
    ],
    defaultViewport: { width: 1400, height: 900 },
  });

  const page: Page = (await browser.pages())[0] || (await browser.newPage());

  await page.setUserAgent(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  );
  await page.setExtraHTTPHeaders({
    "Accept-Language": "en-US,en;q=0.9",
  });

  const cdp = await page.target().createCDPSession();

  // Set cookies via CDP Network.setCookies for comprehensive domain coverage
  const cdpCookies = parsedCookies.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path,
    expires: c.expires,
    secure: c.secure,
    httpOnly: ["SID", "SSID", "HSID", "APISID", "SAPISID", "__Secure-1PSID", "__Secure-3PSID", "__Secure-1PAPISID", "__Secure-3PAPISID", "OSID", "__Secure-OSID"].includes(c.name),
  }));

  // Also duplicate them for specific subdomains if needed (flow.google.com, aistudio.google.com)
  const additionalCookies: any[] = [];
  for (const c of cdpCookies) {
    if (c.domain === ".google.com") {
      additionalCookies.push({
        ...c,
        domain: "aistudio.google.com",
      });
      additionalCookies.push({
        ...c,
        domain: "flow.google.com",
      });
    }
  }

  await cdp.send("Network.setCookies", {
    cookies: [...cdpCookies, ...additionalCookies],
  });
  console.log(`[Browser] Injected ${cdpCookies.length + additionalCookies.length} cookies via CDP.`);

  // ==========================================
  // PART 1: TEST FLOW.GOOGLE.COM
  // ==========================================
  console.log("\n==========================================");
  console.log("TESTING 1: https://flow.google.com");
  console.log("==========================================");
  try {
    const flowRes = await page.goto("https://flow.google.com", {
      waitUntil: "networkidle2",
      timeout: 30000,
    });
    console.log(`[Flow] Final URL: ${page.url()}`);
    console.log(`[Flow] Title: ${await page.title()}`);
    console.log(`[Flow] HTTP Status: ${flowRes?.status()}`);

    await page.screenshot({ path: path.join(outputDir, "01_flow_landing.jpg") });

    // Inspect page content and state
    const flowDetails = await page.evaluate(() => {
      const text = document.body ? document.body.innerText.slice(0, 1500) : "";
      const buttons = Array.from(document.querySelectorAll("button, a")).map((el: any) => ({
        tag: el.tagName,
        text: (el.innerText || el.textContent || "").trim().slice(0, 80),
        href: el.getAttribute("href"),
        ariaLabel: el.getAttribute("aria-label"),
      })).filter(b => b.text || b.ariaLabel);

      const inputs = Array.from(document.querySelectorAll("input, textarea")).map((el: any) => ({
        tag: el.tagName,
        placeholder: el.getAttribute("placeholder"),
        type: el.getAttribute("type"),
        name: el.getAttribute("name"),
      }));

      return {
        url: window.location.href,
        title: document.title,
        textSnippet: text,
        buttonsCount: buttons.length,
        buttonsSample: buttons.slice(0, 15),
        inputs,
      };
    });

    console.log("[Flow] Page details:", JSON.stringify(flowDetails, null, 2));
  } catch (err: any) {
    console.error("[Flow] Error loading flow.google.com:", err.message);
  }

  // ==========================================
  // PART 2: TEST AISTUDIO.GOOGLE.COM
  // ==========================================
  console.log("\n==========================================");
  console.log("TESTING 2: https://aistudio.google.com");
  console.log("==========================================");
  try {
    const aiRes = await page.goto("https://aistudio.google.com", {
      waitUntil: "networkidle2",
      timeout: 35000,
    });
    console.log(`[AI Studio] Final URL: ${page.url()}`);
    console.log(`[AI Studio] Title: ${await page.title()}`);
    console.log(`[AI Studio] HTTP Status: ${aiRes?.status()}`);

    // Wait 5 seconds for Angular / React hydration
    await new Promise((r) => setTimeout(r, 5000));

    await page.screenshot({ path: path.join(outputDir, "02_aistudio_landing.jpg") });

    const aiDetails = await page.evaluate(() => {
      const text = document.body ? document.body.innerText.slice(0, 2000) : "";
      const buttons = Array.from(document.querySelectorAll("button, a, [role='button']")).map((el: any) => ({
        tag: el.tagName,
        text: (el.innerText || el.textContent || "").trim().slice(0, 80),
        ariaLabel: el.getAttribute("aria-label"),
      })).filter(b => b.text || b.ariaLabel);

      const inputs = Array.from(document.querySelectorAll("input, textarea, [contenteditable='true']")).map((el: any) => ({
        tag: el.tagName,
        placeholder: el.getAttribute("placeholder"),
        role: el.getAttribute("role"),
      }));

      // Check if user is logged in
      const avatarOrAccount = document.querySelector("img[alt*='Account'], [aria-label*='Google Account'], [aria-label*='account'], img[src*='googleusercontent']");

      return {
        url: window.location.href,
        title: document.title,
        isLoggedIn: !!avatarOrAccount,
        avatarAria: avatarOrAccount?.getAttribute("aria-label") || avatarOrAccount?.getAttribute("alt"),
        textSnippet: text,
        buttonsCount: buttons.length,
        buttonsSample: buttons.slice(0, 20),
        inputs,
      };
    });

    console.log("[AI Studio] Page details:", JSON.stringify(aiDetails, null, 2));

    // Also test navigating directly to a prompt / create prompt URL
    console.log("\n[AI Studio] Navigating to https://aistudio.google.com/prompts/new_chat...");
    await page.goto("https://aistudio.google.com/prompts/new_chat", { waitUntil: "networkidle2", timeout: 30000 });
    await new Promise((r) => setTimeout(r, 6000));
    await page.screenshot({ path: path.join(outputDir, "03_aistudio_new_chat.jpg") });

    const chatDetails = await page.evaluate(() => {
      const text = document.body ? document.body.innerText.slice(0, 2000) : "";
      const buttons = Array.from(document.querySelectorAll("button, a, [role='button'], mat-select, mat-option")).map((el: any) => ({
        tag: el.tagName,
        text: (el.innerText || el.textContent || "").trim().slice(0, 80),
        ariaLabel: el.getAttribute("aria-label"),
      })).filter(b => b.text || b.ariaLabel);

      const fileInputs = Array.from(document.querySelectorAll("input[type='file']")).map((el: any) => ({
        accept: el.getAttribute("accept"),
        multiple: el.getAttribute("multiple"),
      }));

      return {
        url: window.location.href,
        title: document.title,
        textSnippet: text,
        buttonsCount: buttons.length,
        buttonsSample: buttons.slice(0, 25),
        fileInputs,
      };
    });
    console.log("[AI Studio Chat] Details:", JSON.stringify(chatDetails, null, 2));

  } catch (err: any) {
    console.error("[AI Studio] Error loading aistudio.google.com:", err.message);
  }

  await browser.close();
  console.log("\n[Done] Investigation run finished.");
}

runInvestigation().catch(console.error);
