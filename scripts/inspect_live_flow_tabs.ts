import { proactiveBrowserManager } from "../server/proactiveBrowserManager.ts";

async function main() {
  console.log("=== INSPECTING LIVE CHROMIUM TABS IN PROACTIVE BROWSER ===");
  const tabs = proactiveBrowserManager.getAllTabs();
  console.log(`Found ${tabs.length} tabs in memory.`);

  for (const tabRec of tabs) {
    console.log(`\n--- Tab: ${tabRec.id} ---`);
    console.log(`URL: ${tabRec.url}`);
    console.log(`Title: ${tabRec.title}`);
    console.log(`State: ${tabRec.state}`);

    const page = proactiveBrowserManager.getPageById(tabRec.id);
    if (!page) {
      console.log("No Puppeteer page object found!");
      continue;
    }

    try {
      const pageInfo = await page.evaluate(() => {
        const title = document.title;
        const currentUrl = window.location.href;
        const bodyText = document.body ? document.body.innerText.slice(0, 500) : "";
        const buttons = Array.from(document.querySelectorAll("button, a")).map(el => ({
          tag: el.tagName,
          text: (el.textContent || "").trim().slice(0, 50),
          href: (el as any).href || null,
          ariaLabel: el.getAttribute("aria-label")
        })).filter(b => b.text || b.ariaLabel).slice(0, 20);

        return { title, currentUrl, bodyText, buttons };
      });

      console.log("Page info:", JSON.stringify(pageInfo, null, 2));

      // Check cookies in this page
      const cookies = await page.cookies();
      const flowCookies = cookies.filter(c => c.domain.includes("flow") || c.domain.includes("google"));
      console.log(`Cookies on page (${cookies.length} total, ${flowCookies.length} Google/Flow):`);
      for (const c of flowCookies) {
        console.log(`  - ${c.name} (domain: ${c.domain}, path: ${c.path}, httpOnly: ${c.httpOnly}, secure: ${c.secure})`);
      }
    } catch (err: any) {
      console.error(`Error inspecting tab ${tabRec.id}:`, err.message);
    }
  }
}

main().catch(console.error);
