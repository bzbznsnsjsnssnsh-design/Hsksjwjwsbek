import { flowBrowserService } from "./server/flowBrowserService.ts";
import { proactiveBrowserManager, AUTHORITATIVE_CO_CREATOR_URL, PRIMARY_CO_CREATOR_TAB_ID } from "./server/proactiveBrowserManager.ts";

async function inspectSession() {
  console.log("=== INSPECTING LIVE CHROMIUM & GOOGLE SESSION ===");

  // 1. Check browser
  const browser = flowBrowserService.getBrowser();
  if (!browser || !browser.isConnected()) {
    console.log("Connecting/recovering browser session...");
    await flowBrowserService.ensureBrowserSession();
  }

  const currentBrowser = flowBrowserService.getBrowser();
  if (!currentBrowser) {
    console.error("FATAL: Unable to access Chromium browser instance!");
    process.exit(1);
  }

  const pages = await currentBrowser.pages();
  console.log(`\n[Pages Count]: ${pages.length} pages found in Chromium.`);

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const url = page.url();
    let title = "";
    try {
      title = await page.title();
    } catch (_) {}
    console.log(`Page #${i + 1}: [Title: "${title}"] [URL: "${url}"]`);
  }

  // 2. Check cookies via CDP (Network.getAllCookies) safely (WITHOUT logging values)
  try {
    const activePage = flowBrowserService.getActivePage() || pages[0];
    const client = await activePage.target().createCDPSession();
    const { cookies } = await client.send("Network.getAllCookies");
    
    // Group cookie names by domain
    const domains: Record<string, string[]> = {};
    for (const c of cookies) {
      if (!domains[c.domain]) domains[c.domain] = [];
      domains[c.domain].push(c.name);
    }

    console.log(`\n[CDP Cookies Analysis]: Total ${cookies.length} cookies found across domains:`);
    for (const [dom, names] of Object.entries(domains)) {
      console.log(`  - Domain: ${dom} (${names.length} cookies): [${names.join(", ")}]`);
    }

    const hasSid = cookies.some((c) => c.name === "SID" || c.name === "__Secure-1PSID" || c.name === "HSID");
    const hasSapisid = cookies.some((c) => c.name === "SAPISID" || c.name === "__Secure-3PSID");
    const hasAiStudioAuth = cookies.some((c) => c.domain.includes("aistudio.google.com") || c.name.includes("oauth") || c.name.includes("session"));
    
    console.log(`\n[Auth Key Presence]:`);
    console.log(`  - Google Main Auth (SID / __Secure-1PSID / HSID): ${hasSid}`);
    console.log(`  - Google Secure Auth (SAPISID / __Secure-3PSID): ${hasSapisid}`);
    console.log(`  - AI Studio Domain Cookies: ${hasAiStudioAuth}`);
  } catch (err: any) {
    console.error("Failed to inspect CDP cookies:", err.message);
  }

  // 3. Inspect Primary Co-Creator Tab
  console.log("\n[3. Inspecting Primary Co-Creator Tab]");
  const primaryTab = await proactiveBrowserManager.ensurePrimaryTabOpen();
  console.log("Primary Tab Meta:", primaryTab);

  const status = await proactiveBrowserManager.getFullStatus(false);
  console.log("\nFull Status Result:");
  console.log("  - Active Tab ID:", status.activeTabId);
  console.log("  - Current URL:", status.currentUrl);
  console.log("  - Page Title:", status.pageTitle);
  console.log("  - Google Session Status:", status.googleSession);

  // 4. Detailed DOM probe of the active Co-Creator page
  const page = flowBrowserService.getActivePage();
  if (page) {
    console.log("\n[4. Detailed DOM & Accessibility Probe]");
    const currentUrl = page.url();
    console.log("Active Page URL:", currentUrl);

    // Wait a brief moment if page is loading
    try {
      await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 3000 }).catch(() => {});
    } catch (_) {}

    const domSummary = await page.evaluate(() => {
      const title = document.title;
      const bodyText = (document.body?.innerText || "").slice(0, 1000);
      const buttons = Array.from(document.querySelectorAll("button")).map((b) => ({
        text: (b.innerText || b.getAttribute("aria-label") || "").trim().slice(0, 50),
        id: b.id || undefined,
        className: b.className?.slice ? b.className.slice(0, 50) : undefined,
        disabled: b.disabled,
      })).filter((b) => b.text.length > 0).slice(0, 30);

      const links = Array.from(document.querySelectorAll("a")).map((a) => ({
        text: (a.innerText || a.getAttribute("aria-label") || "").trim().slice(0, 50),
        href: a.href?.slice(0, 100),
      })).filter((a) => a.text.length > 0).slice(0, 20);

      const inputs = Array.from(document.querySelectorAll("input, textarea")).map((inp) => ({
        tag: inp.tagName.toLowerCase(),
        type: (inp as HTMLInputElement).type,
        placeholder: (inp as HTMLInputElement).placeholder || undefined,
        ariaLabel: inp.getAttribute("aria-label") || undefined,
      })).slice(0, 15);

      const hasSignInForm = !!document.querySelector("input[type='email'], input[name='identifier'], #identifierId");
      const hasAiStudioNav = !!document.querySelector("mat-sidenav, nav, [role='navigation']");
      const hasChatInput = !!document.querySelector("textarea, [contenteditable='true'], input[type='text']");

      return {
        title,
        bodyPreview: bodyText.replace(/\n+/g, " "),
        buttonsCount: document.querySelectorAll("button").length,
        buttons,
        linksCount: document.querySelectorAll("a").length,
        links,
        inputs,
        hasSignInForm,
        hasAiStudioNav,
        hasChatInput,
      };
    });

    console.log("DOM Summary:", JSON.stringify(domSummary, null, 2));
  }

  process.exit(0);
}

inspectSession().catch((err) => {
  console.error("Inspect failed:", err);
  process.exit(1);
});
