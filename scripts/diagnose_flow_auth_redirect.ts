import fs from "fs";
import path from "path";
import puppeteer from "puppeteer";

const PROFILE_DIR = path.resolve(process.cwd(), "data/google_persistent_profile");
const SCREENSHOT_PATH = path.resolve(process.cwd(), "public/diagnostic_screens/flow_signin_page.jpg");

const RAW_COOKIES = `# Netscape HTTP Cookie File
# https://curl.haxx.se/rfc/cookie_spec.html
# This is a generated file! Do not edit.

.google.com\tTRUE\t/\tFALSE\t1795849939\tSEARCH_SAMESITE\tCgQI_aAB
.aistudio.google.com\tTRUE\t/\tFALSE\t1808777953\t_ga\tGA1.1.1064337444.1789916177
.aistudio.google.com\tTRUE\t/\tFALSE\t1797692177\t_gcl_au\t1.1.2049619646.1789916177
.google.com\tTRUE\t/\tTRUE\t1808127097\tAEC\tAaa9EJq7NQk5EACyQbXokWrUjONsmaYOzQMmdOL_5R7YP--v0slzeQ3_cw
.google.com\tTRUE\t/\tFALSE\t1808127203\tSID\tg.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lAXCHOXt4rzOTmfgVRQ84m2gACgYKAXASARISFQHGX2MiCnaSl83mSUJ_WndCKB2g1xoVAUF8yKqLheaci3q7hErZEyk0TOdQ0076
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-1PSID\tg.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lANEqr4rQRl9HDXsWH-RkW9gACgYKAV0SARISFQHGX2Mi8gKjeLys4HkkxomgV_9QPhoVAUF8yKr-4_Br42iX-Df_Koiih_M00076
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-3PSID\tg.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lAaslGce8DhlMKtDhSKpvG6QACgYKAb8SARISFQHGX2MiTR01xh0VwNbK_Y5yodSsghoVAUF8yKrXJeeWsf_RZjPnFCb7Mw8D0076
.google.com\tTRUE\t/\tFALSE\t1808127203\tHSID\tAUeI1sqk9zcePXt_N
.google.com\tTRUE\t/\tTRUE\t1808127203\tSSID\tAiLhZpQL0_YCtpb6i
.google.com\tTRUE\t/\tFALSE\t1808127203\tAPISID\tqXclQ1ODB5JahNG3/ACuwn6pKPTas7dkXu
.google.com\tTRUE\t/\tTRUE\t1808127203\tSAPISID\tDW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-1PAPISID\tDW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-3PAPISID\tDW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com\tTRUE\t/\tTRUE\t1808777947\tNID\tCpADCAESwgIBM9Agl0n7_hixiCW1O718QM5wXKbLFIZCj709hdoVOYWYWslN9pVn8_DmAD3TOJIAJRYhpUoPYLLCDNg7RBDPIWCKZNmO4h7_35rFaaNxHcQA4cc5GVFaiX8eWUppjqqB5JPnJPpL7G_qwICzIIzTlhWT99lHokQLU6ICCJR4Cx4Y3DPhP2qT4WJ1MyUJvTCWP53abrpFxJsZ-oxaMVHFhTdU0ZlgN_DWXz-jsPBZgHM1uSnT5Fcjm1VRQ36rZRUmgClHIFHaQ9ItxAOOKJdciu-TLM2gsW52maL2Gi5A_S9yJZ8UkTJveQAUCrg-U9zrYIlb5SuRST2bN87tzT--0ankcrHd7wVF2y0fRGzlCvdPRzKWCmubn_C-zBmHNvE1QkXsP1PqYlDKcgtS9EyT-vJKDHbOv1FyG3CQCQDWIuJkKAEyRQFwSkLPR4cdKJ9JOOfevz5jJ8MD68C3QsTVOg1npU_ac0QDNPbK2zS6qPHOocmbN6ASFjOX_SnKk_CGfGROd0-VnqKmBQ
.aistudio.google.com\tTRUE\t/\tFALSE\t1808777952\t_ga_RJSPDF5Y0Q\tGS2.1.s1793225947$o35$g1$t1793225952$j55$l0$h0
.aistudio.google.com\tTRUE\t/\tFALSE\t1808777953\t_ga_P1DBVKWT6V\tGS2.1.s1793225947$o35$g1$t1793225952$j55$l0$h1953456144
.google.com\tTRUE\t/\tFALSE\t1808777985\tSIDCC\tAPD_SKHV-QaP7sen5uPIA04i1PHM6wE0_mKflOBlX161xx_p1FjSOSIzwnnvpiQhdTL6cXJ-eg
.google.com\tTRUE\t/\tTRUE\t1808777985\t__Secure-1PSIDCC\tAPD_SKGslzT2HA0Vw5up7mB0geFvRxR-jw4LIAh_F1fewLEoXiGzkS8fG0k1Iq19GnZEzmB9Mg
.google.com\tTRUE\t/\tTRUE\t1808777985\t__Secure-3PSIDCC\tAPD_SKFGn4ypRoj2asr-fu5ogNdr1YvgHqnfGd6DaPnwBPo0aZAR_a0du48fu8pZDqhS0tjRhz4`;

function parseNetscapeCookies(text: string) {
  const lines = text.split("\n");
  const cookies = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split("\t");
    if (parts.length >= 7) {
      cookies.push({
        domain: parts[0],
        path: parts[2],
        secure: parts[3].toLowerCase() === "true",
        expires: parseInt(parts[4], 10),
        name: parts[5],
        value: parts[6],
      });
    }
  }
  return cookies;
}

async function main() {
  console.log("=== تشخيص مصادقة Google Flow بدقة واكتشاف سبب طلب تسجيل الدخول ===");
  
  // 1. Fetch current status from running server
  const statusRes = await fetch("http://localhost:3000/api/proactive/status");
  const status = await statusRes.json();
  console.log("حالة الخادم المشغل:", {
    browserStatus: status.browserStatus,
    activeTabId: status.activeTabId,
    tabsCount: status.tabs?.length,
    userDataDir: status.userDataDir,
  });

  // Let's import the user's cookies first
  console.log("\n[1] استيراد كوكيز Co-Creator عبر API الخادم...");
  const impRes = await fetch("http://localhost:3000/api/proactive/cookies/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cookies: RAW_COOKIES }),
  });
  const impData = await impRes.json();
  console.log("نتيجة استيراد الكوكيز:", {
    success: impData.success,
    count: impData.count,
    googleSession: impData.session?.status,
    isSignedIn: impData.session?.isSignedIn,
  });

  // 2. Switch to Google Flow
  console.log("\n[2] تنفيذ التبديل إلى Google Flow عبر API...");
  const switchRes = await fetch("http://localhost:3000/api/proactive/tabs/switch-flow-cocreator", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target: "flow" }),
  });
  const switchData = await switchRes.json();
  console.log("نتيجة التبديل إلى Flow:", {
    success: switchData.success,
    targetUrl: switchData.targetUrl,
    tabs: switchData.tabs?.map((t: any) => ({ id: t.id, url: t.url, title: t.title })),
  });

  // 3. Inspect what the primary page sees
  console.log("\n[3] فحص DOM وبيانات التبويب الأول على flow.google.com...");
  const activeTab = switchData.tabs?.[0];
  console.log("الرابط الفعلي للتبويب الأول:", activeTab?.url);

  // Let's check using viewer-state endpoint or execute inspection
  const viewerRes = await fetch("http://localhost:3000/api/proactive/viewer-state");
  const viewerData = await viewerRes.json();
  console.log("حالة عارض المتصفح الحية:", {
    currentUrl: viewerData.currentUrl,
    pageTitle: viewerData.pageTitle,
    tabs: viewerData.tabs?.map((t: any) => ({ id: t.id, url: t.url, title: t.title })),
  });

  // Check saved session cookies file
  const savedFile = path.join(PROFILE_DIR, "saved_session_cookies.json");
  if (fs.existsSync(savedFile)) {
    const data = JSON.parse(fs.readFileSync(savedFile, "utf-8"));
    const cookies = Array.isArray(data) ? data : data.cookies || [];
    console.log(`\n[4] فحص الكوكيز المحفوظة داخل ملف المستخدم (${cookies.length} كوكيز):`);
    const flowCookies = cookies.filter((c: any) => (c.domain || "").includes("flow.google.com"));
    const accountsCookies = cookies.filter((c: any) => (c.domain || "").includes("accounts.google.com"));
    const googleCookies = cookies.filter((c: any) => (c.domain || "").includes(".google.com"));
    console.log("- كوكيز flow.google.com:", flowCookies.map((c: any) => c.name));
    console.log("- كوكيز accounts.google.com:", accountsCookies.map((c: any) => c.name));
    console.log("- كوكيز .google.com الرئيسية:", googleCookies.map((c: any) => c.name));
  }
}

main().catch(console.error);
