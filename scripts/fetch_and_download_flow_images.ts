import fs from "fs";
import path from "path";
import axios from "axios";
import sharp from "sharp";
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

async function fetchAndDownloadImages() {
  const outputDir = path.resolve("./public/diagnostic_screens/cookies_study/5_images_test");
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const executablePath = "/root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome";
  const tempProfileDir = path.resolve("/tmp/cookie_flow_fetch_" + Date.now());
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

  const discoveredImageUrls = new Set<string>();
  page.on("response", (res) => {
    const url = res.url();
    if (url.includes("flow-content.google/image/") || (url.includes("googleusercontent.com") && res.headers()["content-type"]?.includes("image"))) {
      discoveredImageUrls.add(url);
    }
  });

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

  console.log("[Fetch] Loading project 1dc862d1-47db-44c9-bab3-c41d7239552f...");
  await page.goto("https://flow.google.com/project/1dc862d1-47db-44c9-bab3-c41d7239552f", {
    waitUntil: "networkidle2",
    timeout: 35000,
  });

  // Wait 10 seconds for all project assets to hydrate
  await new Promise((r) => setTimeout(r, 10000));
  await page.screenshot({ path: path.join(outputDir, "00_full_project_canvas_completed.jpg") });

  // Extract all images in the canvas and media gallery
  const pageImages = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll("img"));
    return imgs.map((img: any) => ({
      src: img.src,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      alt: img.alt,
    })).filter((i: any) => i.src && (i.src.includes("flow-content.google") || (i.src.includes("googleusercontent.com") && i.width > 200)));
  });

  console.log(`[Fetch] Discovered ${pageImages.length} large image elements in DOM.`);
  pageImages.forEach((img, idx) => console.log(` [${idx}] ${img.width}x${img.height} - ${img.src.slice(0, 100)}...`));

  // Merge with network URLs
  for (const item of pageImages) {
    discoveredImageUrls.add(item.src);
  }

  const validUrls = Array.from(discoveredImageUrls).filter(
    (u) => u.includes("flow-content.google") || (u.includes("googleusercontent.com") && !u.includes("s32-c-mo"))
  );

  console.log(`[Fetch] Total candidate URLs to download: ${validUrls.length}`);

  const downloadedAssets: any[] = [];
  let counter = 1;
  for (const url of validUrls) {
    try {
      console.log(`[Download ${counter}] Fetching: ${url.slice(0, 90)}...`);
      const res = await axios.get(url, { responseType: "arraybuffer", timeout: 25000 });
      const buf = Buffer.from(res.data);
      if (buf.length > 50000) { // filter small thumbnails
        const meta = await sharp(buf).metadata();
        const fileName = `generated_flow_image_${counter}.jpg`;
        const localPath = path.join(outputDir, fileName);
        fs.writeFileSync(localPath, buf);

        downloadedAssets.push({
          index: counter,
          fileName,
          filePath: `/public/diagnostic_screens/cookies_study/5_images_test/${fileName}`,
          resolution: `${meta.width}x${meta.height}`,
          fileSizeKb: Math.round(buf.length / 1024),
          url: url.slice(0, 120),
        });
        console.log(`[Download ${counter}] SUCCESS: Saved ${fileName} (${meta.width}x${meta.height}, ${Math.round(buf.length / 1024)} KB)`);
        counter++;
      }
    } catch (err: any) {
      console.log(`[Download ${counter}] Error: ${err.message}`);
    }
  }

  await browser.close();
  try {
    fs.rmSync(tempProfileDir, { recursive: true, force: true });
  } catch (_) {}

  console.log("\n==================================================");
  console.log("DOWNLOADED ASSETS VERIFICATION REPORT:");
  console.log("==================================================");
  console.log(JSON.stringify(downloadedAssets, null, 2));

  fs.writeFileSync(
    path.join(outputDir, "downloaded_assets_verified.json"),
    JSON.stringify(downloadedAssets, null, 2),
    "utf-8"
  );
}

fetchAndDownloadImages().catch(console.error);
