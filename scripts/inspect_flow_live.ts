import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import puppeteer, { Page } from "puppeteer";

puppeteerExtra.use(StealthPlugin());

const rawCookieText = `# Netscape HTTP Cookie File
# https://curl.haxx.se/rfc/cookie_spec.html
# This is a generated file! Do not edit.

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
.google.com	TRUE	/	FALSE	1808385465	SIDCC	APD_SKGK7O--lpto5pZ627zeNT-CQDC-97axTde5Xt1T5jXA3j5H_Jj0g7-CoYhNguT5u2EC4w
.google.com	TRUE	/	TRUE	1808385465	__Secure-1PSIDCC	APD_SKHJP9jXexHjuNtJBzJ-w2jMWeQ99rkE5XbgqnL-kheXe5wmeQKtFYSM_OfSHnyghnEmRQ
.google.com	TRUE	/	TRUE	1808385465	__Secure-3PSIDCC	APD_SKG444rkCV6XHQjSHMPR_T7POih1dvGbov9D3W4irSMO-gB11eyy8U6zhelu-s_IwSdxBis
`;

async function main() {
  const executablePath = "/root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome";
  const tempProfileDir = path.resolve("/tmp/flow_inspect_" + Date.now());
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

  page.on("request", (req) => {
    const url = req.url();
    if (url.includes("batchexecute") || url.includes("FlowService") || url.includes("AiSandbox")) {
      const postData = req.postData();
      console.log(`[REQ] ${req.method()} ${url}`);
      if (postData) {
        console.log(`[POST DATA] ${postData.slice(0, 400)}`);
      }
    }
  });

  page.on("response", async (res) => {
    const url = res.url();
    if (url.includes("batchexecute")) {
      try {
        const text = await res.text();
        console.log(`[RESP ${res.status()}] ${url.slice(0, 80)}`);
        console.log(`[RESP BODY] ${text.slice(0, 400)}`);
      } catch (_) {}
    }
  });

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
  console.log(`\nNavigating to https://flow.google.com/project/${targetProjectId}...`);
  await page.goto(`https://flow.google.com/project/${targetProjectId}`, {
    waitUntil: "networkidle2",
    timeout: 35000,
  });

  await new Promise((r) => setTimeout(r, 6000));
  await page.screenshot({ path: "/tmp/flow_project_workspace.jpg" });

  const elements = await page.evaluate(() => {
    const textareas = Array.from(document.querySelectorAll("textarea, [contenteditable='true'], input[type='text']")).map((el: any) => ({
      tag: el.tagName,
      placeholder: el.getAttribute("placeholder"),
      className: el.className,
      id: el.id,
      ariaLabel: el.getAttribute("aria-label"),
    }));

    const buttons = Array.from(document.querySelectorAll("button, [role='button']")).map((el: any) => ({
      text: (el.innerText || el.textContent || "").trim().slice(0, 50),
      ariaLabel: el.getAttribute("aria-label"),
      className: el.className,
    })).filter(b => b.text || b.ariaLabel);

    return { textareas, buttons: buttons.slice(0, 25) };
  });

  console.log("Elements found in project page:", JSON.stringify(elements, null, 2));

  await browser.close();
}

main().catch(console.error);
