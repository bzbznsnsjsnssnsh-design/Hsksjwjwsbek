import fs from "fs";
import path from "path";
import puppeteer from "puppeteer";
import { flowBrowserService } from "../server/flowBrowserService.ts";
import { proactiveBrowserManager, AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";

const CO_CREATOR_COOKIES_RAW = `# Netscape HTTP Cookie File
# https://curl.haxx.se/rfc/cookie_spec.html
# This is a generated file! Do not edit.

.google.com	TRUE	/	FALSE	1795849939	SEARCH_SAMESITE	CgQI_aAB
.aistudio.google.com	TRUE	/	FALSE	1808692000	_ga	GA1.1.1064337444.1789916177
.aistudio.google.com	TRUE	/	FALSE	1797692177	_gcl_au	1.1.2049619646.1789916177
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
.google.com	TRUE	/	TRUE	1808685870	NID	CosDCAESvQIBM9AglwwVujd4p3HtHDocYFORYIqsqcINxi9lgeDIgY1FyGnQeaPf6Gy43OE2HCn58exStth7ay3GiUTHC74SoH205qAOGSGxcSzsztZOHVQ_LKLwJeaJpNCDqFBucHxs30XAD8ZGkHPxY3a6vLqxRDogGp1mr15WAwHRoUp3bD0W4JkpqMwfZk72nrxbKYHkZgWEbxTLj2kdPkWBQGfo5gGmH_WeHirZSdj6h_Zii4GrMrLpkjfE4ZS0D8WXmNlQFspkxQxps78wNrf2ZXrwKjelnqxV2mLoIlHWxno6B4EneTf9sbNRTq73k9YVk_5csM4r7DM2MkmBNFt9ncXDIZZ2y1_wM0ForEw725ofNHy12pFr2tWa6kD-v9fn1M0sQ5l-u8VEZElkEYrZ34CKXKpMViBxcHRPG4eX0igBMkUBcEpCzxYa_gcS-2gb-U0rx9Wv5qQgwyu-yTu0uVtaqzYfs4v2iqPMkD35F82yYLNVqDYYMPTkYCchXjJIutw_jO4lbw4
.aistudio.google.com	TRUE	/	FALSE	1808692000	_ga_P1DBVKWT6V	GS2.1.s1793139999$o20$g1$t1793139999$j60$l0$h770297424
.aistudio.google.com	TRUE	/	FALSE	1808692000	_ga_RJSPDF5Y0Q	GS2.1.s1793139999$o20$g1$t1793140000$j59$l0$h0
.google.com	TRUE	/	FALSE	1808692008	SIDCC	APD_SKG0SmavrNGRqStqm2w-gzjY2CF8PJy7cZAvJBFbEA-FJlrojZ1lUwA_CFpG5YjrBYnsMg
.google.com	TRUE	/	TRUE	1808692008	__Secure-1PSIDCC	APD_SKG1QqxtV786rGULrfIiuhe_bqWCnNYbUqXj-DUm_wE_-Sjb3XnVNw8Syi6ip7GKPjIzTw
.google.com	TRUE	/	TRUE	1808692008	__Secure-3PSIDCC	APD_SKGcjZ50c-kd68zJWf_MbdVDQZiBkujMaBegXS2h16kpXiFHm5IcSwhL8LekTSVdJ_8mNMc`;

async function run() {
  console.log("=== Proactive Co-Creator Live Inspection Test ===");
  
  // 1. Launch / ensure browser
  console.log("1. Ensuring browser session...");
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);

  // 2. Import cookies
  console.log("2. Importing Co-Creator Netscape cookies...");
  const importRes = await flowBrowserService.importCookies(CO_CREATOR_COOKIES_RAW);
  console.log("Import result:", importRes);

  const browser = flowBrowserService.getBrowser();
  if (!browser) {
    console.error("Browser not found!");
    process.exit(1);
  }

  // 3. Open authoritative Co-Creator page
  console.log("3. Navigating to authoritative URL:", AUTHORITATIVE_CO_CREATOR_URL);
  const pages = await browser.pages();
  const page = pages.length > 0 ? pages[0] : await browser.newPage();
  
  try {
    await page.goto(AUTHORITATIVE_CO_CREATOR_URL, { waitUntil: "networkidle2", timeout: 35000 });
  } catch (e: any) {
    console.warn("Navigation warning (proceeding):", e.message);
  }

  await new Promise(r => setTimeout(r, 4000));

  const currentUrl = page.url();
  const title = await page.title();
  console.log("Current URL:", currentUrl);
  console.log("Page Title:", title);

  // Take screenshot
  const screenshotDir = path.resolve(process.cwd(), "public/diagnostic_screens");
  if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });
  const shotPath = path.join(screenshotDir, "cocreator_live_inspection.jpg");
  await page.screenshot({ path: shotPath, type: "jpeg", quality: 75 });
  console.log("Screenshot saved at:", shotPath);

  // Inspect DOM and Iframes
  const domInfo = await page.evaluate(() => {
    const text = document.body ? document.body.innerText : "";
    const iframes = Array.from(document.querySelectorAll("iframe")).map(f => ({
      id: f.id,
      src: f.src,
      name: f.name,
      className: f.className,
      width: f.offsetWidth,
      height: f.offsetHeight
    }));

    const textareas = Array.from(document.querySelectorAll("textarea")).map(t => ({
      id: t.id,
      name: t.name,
      placeholder: t.placeholder,
      ariaLabel: t.getAttribute("aria-label"),
      value: t.value
    }));

    const inputs = Array.from(document.querySelectorAll("input")).map(i => ({
      id: i.id,
      type: i.type,
      name: i.name,
      placeholder: i.placeholder,
      ariaLabel: i.getAttribute("aria-label")
    }));

    const buttons = Array.from(document.querySelectorAll("button")).map(b => ({
      text: (b.innerText || b.textContent || "").trim(),
      ariaLabel: b.getAttribute("aria-label"),
      title: b.title,
      disabled: b.disabled
    })).filter(b => b.text || b.ariaLabel);

    const images = Array.from(document.querySelectorAll("img")).map(img => ({
      src: img.src.slice(0, 100),
      alt: img.alt,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height
    }));

    const hasLoginPrompt = text.includes("Sign in") || text.includes("تسجيل الدخول") || Boolean(document.querySelector("#identifierId"));
    const isRejected = text.includes("This browser or app may not be secure") || text.includes("قد لا يكون هذا المتصفح أو التطبيق آمنًا");

    return {
      textLength: text.length,
      textSnippet: text.slice(0, 500).replace(/\n+/g, " "),
      iframesCount: iframes.length,
      iframes,
      textareasCount: textareas.length,
      textareas,
      inputsCount: inputs.length,
      inputs: inputs.slice(0, 15),
      buttonsCount: buttons.length,
      buttons: buttons.slice(0, 20),
      imagesCount: images.length,
      images: images.slice(0, 10),
      hasLoginPrompt,
      isRejected
    };
  });

  console.log("DOM inspection:", JSON.stringify(domInfo, null, 2));

  // If there are iframes, inspect inside the iframe!
  const frames = page.frames();
  console.log(`Total Frames found: ${frames.length}`);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    console.log(`Frame ${i}: name=${f.name()}, url=${f.url()}`);
    try {
      const frameInfo = await f.evaluate(() => {
        const text = document.body ? document.body.innerText : "";
        const inputs = Array.from(document.querySelectorAll("input, textarea")).map(el => ({
          tag: el.tagName,
          placeholder: (el as any).placeholder,
          ariaLabel: el.getAttribute("aria-label"),
        }));
        const buttons = Array.from(document.querySelectorAll("button")).map(b => ({
          text: (b.innerText || b.textContent || "").trim(),
          ariaLabel: b.getAttribute("aria-label"),
        }));
        return {
          url: window.location.href,
          textLength: text.length,
          textSnippet: text.slice(0, 300).replace(/\n+/g, " "),
          inputs,
          buttons: buttons.slice(0, 10),
        };
      });
      console.log(`Frame ${i} details:`, JSON.stringify(frameInfo, null, 2));
    } catch (frameErr: any) {
      console.log(`Frame ${i} evaluate error:`, frameErr.message);
    }
  }

  process.exit(0);
}

run().catch(err => {
  console.error("Test failed:", err);
  process.exit(1);
});
