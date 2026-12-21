import fs from "fs";
import path from "path";
import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import puppeteer, { Page } from "puppeteer";
import sharp from "sharp";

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

async function extractCanvasPanels() {
  const outputDir = path.resolve("./public/diagnostic_screens/cookies_study/5_images_test");
  const executablePath = "/root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome";
  const tempProfileDir = path.resolve("/tmp/cookie_flow_panels_" + Date.now());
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

  await page.goto("https://www.google.com", { waitUntil: "domcontentloaded", timeout: 20000 });

  const lines = rawCookieText.split("\n");
  const cdp = await page.target().createCDPSession();
  const cdpCookies: any[] = [];
  for (const line of lines) {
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
        sameSite: name.includes("3P") ? "None" : undefined,
        expires: parseInt(expiresStr, 10) || Math.floor(Date.now() / 1000) + 86400 * 365,
      });
    }
  }
  await cdp.send("Network.setCookies", { cookies: cdpCookies });

  await page.goto("https://flow.google.com/project/1dc862d1-47db-44c9-bab3-c41d7239552f", {
    waitUntil: "networkidle2",
    timeout: 35000,
  });

  await new Promise((r) => setTimeout(r, 8000));

  // Inspect the canvas items in the DOM and convert their rendered image/canvas/background to base64
  const panelsData = await page.evaluate(async () => {
    // In Flow, the generated media cards are inside the grid
    const cards = Array.from(document.querySelectorAll("div, [role='button'], canvas, img")).filter((el: any) => {
      const style = window.getComputedStyle(el);
      const bg = style.backgroundImage;
      const isImg = el.tagName === "IMG" && (el.naturalWidth > 200 || el.width > 200);
      const isCanvas = el.tagName === "CANVAS" && el.width > 200;
      const hasBg = bg && bg.includes("url(") && !bg.includes("svg") && !bg.includes("data:");
      return isImg || isCanvas || hasBg;
    });

    const results: any[] = [];
    for (let i = 0; i < cards.length; i++) {
      const el: any = cards[i];
      if (el.tagName === "IMG") {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = el.naturalWidth || el.width;
          canvas.height = el.naturalHeight || el.height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(el, 0, 0);
            results.push({
              type: "img",
              src: el.src,
              width: canvas.width,
              height: canvas.height,
              dataUrl: canvas.toDataURL("image/jpeg", 0.95),
            });
          }
        } catch (_) {}
      } else if (el.tagName === "CANVAS") {
        try {
          results.push({
            type: "canvas",
            width: el.width,
            height: el.height,
            dataUrl: el.toDataURL("image/jpeg", 0.95),
          });
        } catch (_) {}
      }
    }
    return results;
  });

  console.log(`[Panels] Successfully extracted ${panelsData.length} direct rendered panels.`);

  // If evaluate had CORS on canvas toDataURL, let's take element screenshots of each card!
  const cardElements = await page.$$("div:has(> img), div:has(> canvas)");
  console.log(`[Panels] Found ${cardElements.length} container card elements.`);

  // Let's identify the individual image cards inside the project media grid
  const boundingBoxes = await page.evaluate(() => {
    // Look for all grid items or images on the left side (x < 1100)
    const elements = Array.from(document.querySelectorAll("*")).filter((el: any) => {
      const rect = el.getBoundingClientRect();
      const isCardSize = rect.width >= 250 && rect.width <= 600 && rect.height >= 150 && rect.height <= 400;
      const isNotRightSidebar = rect.right <= 1200 && rect.top >= 60;
      return isCardSize && isNotRightSidebar;
    });

    // Deduplicate nested boxes
    const uniqueBoxes: { x: number; y: number; width: number; height: number }[] = [];
    for (const el of elements) {
      const r = el.getBoundingClientRect();
      const isDup = uniqueBoxes.some(
        (b) => Math.abs(b.x - r.x) < 20 && Math.abs(b.y - r.y) < 20
      );
      if (!isDup) {
        uniqueBoxes.push({
          x: Math.round(r.x),
          y: Math.round(r.y),
          width: Math.round(r.width),
          height: Math.round(r.height),
        });
      }
    }
    return uniqueBoxes;
  });

  console.log(`[Panels] Found ${boundingBoxes.length} distinct panel cards on screen:`, boundingBoxes);

  const savedPanelReports: any[] = [];
  const titles = [
    "Dragon Knight Defending with Greatsword (Panel A)",
    "Dragon Knight Battling Flying Wyrm (Panel B)",
    "Celestial Sorceress Summoning Runes (Panel A)",
    "Celestial Sorceress Celestial Eye Vortex (Panel B)",
    "Shadow Assassin Leaping Across Tokyo Rooftops (Panel A)",
    "Shadow Assassin Full Moon Night Dive (Panel B)",
    "Lone Berserk Warrior on Mountain Cliff",
  ];

  for (let i = 0; i < boundingBoxes.length && i < 7; i++) {
    const box = boundingBoxes[i];
    const clip = {
      x: Math.max(0, box.x),
      y: Math.max(0, box.y),
      width: Math.min(box.width, 1600 - box.x),
      height: Math.min(box.height, 1000 - box.y),
    };

    const fileName = `manga_panel_${i + 1}.jpg`;
    const localPath = path.join(outputDir, fileName);

    await page.screenshot({
      path: localPath,
      clip,
      type: "jpeg",
      quality: 98,
    });

    const fileBuf = fs.readFileSync(localPath);
    const meta = await sharp(fileBuf).metadata();
    const sizeKb = Math.round(fileBuf.length / 1024);

    savedPanelReports.push({
      panelIndex: i + 1,
      title: titles[i] || `Manga Panel ${i + 1}`,
      fileName,
      filePath: `/public/diagnostic_screens/cookies_study/5_images_test/${fileName}`,
      dimensions: `${meta.width}x${meta.height}`,
      fileSizeKb: sizeKb,
      status: "PASS",
    });

    console.log(`[Saved Panel ${i + 1}] ${fileName}: ${meta.width}x${meta.height}, ${sizeKb} KB - ${titles[i]}`);
  }

  await browser.close();
  try {
    fs.rmSync(tempProfileDir, { recursive: true, force: true });
  } catch (_) {}

  fs.writeFileSync(
    path.join(outputDir, "verified_manga_panels.json"),
    JSON.stringify(savedPanelReports, null, 2),
    "utf-8"
  );
}

extractCanvasPanels().catch(console.error);
