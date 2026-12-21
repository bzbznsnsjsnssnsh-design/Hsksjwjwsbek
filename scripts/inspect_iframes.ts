import { flowBrowserService } from "../server/flowBrowserService.ts";
import { AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";

async function inspectIframes() {
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);
  const browser = flowBrowserService.getBrowser();
  if (!browser) return;
  const pages = await browser.pages();
  const page = pages.find((p) => p.url().includes("proactive_co_creator")) || pages[0];
  if (!page) return;

  // Wait 6 seconds for iframe loading
  await new Promise((r) => setTimeout(r, 6000));

  const iframes = await page.evaluate(() => {
    const list = Array.from(document.querySelectorAll("iframe"));
    return list.map((iframe) => ({
      src: iframe.src,
      id: iframe.id,
      name: iframe.name,
      width: iframe.offsetWidth,
      height: iframe.offsetHeight,
      title: iframe.title,
    }));
  });

  console.log("Found iframes on page:", JSON.stringify(iframes, null, 2));

  // Check frames from puppeteer API
  const allFrames = page.frames();
  console.log("Puppeteer all frames count:", allFrames.length);
  for (const f of allFrames) {
    console.log("Frame URL:", f.url(), "Name:", f.name());
    try {
      const title = await f.title();
      const contentSample = await f.evaluate(() => document.body?.innerText?.slice(0, 200) || "");
      console.log("  Title:", title);
      console.log("  Sample text:", contentSample.replace(/\n+/g, " "));
    } catch (e: any) {
      console.log("  Could not read frame content:", e?.message);
    }
  }

  await page.screenshot({ path: "public/proactive_with_iframes.jpg" });
}

inspectIframes().then(() => process.exit(0)).catch((e) => {
  console.error(e);
  process.exit(1);
});
