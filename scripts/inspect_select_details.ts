import { flowBrowserService } from "../server/flowBrowserService.ts";
import { AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";

async function inspectSelectDetails() {
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);
  const browser = flowBrowserService.getBrowser();
  if (!browser) {
    console.error("No browser");
    process.exit(1);
  }

  const pages = await browser.pages();
  const page = pages[0];

  let f: any = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const frames = page.frames();
    f = frames.find(fr => fr.url().includes("proactive-co-creator") || fr.url().includes("run.app"));
    if (f) break;
    await new Promise(r => setTimeout(r, 1000));
  }
  if (!f) {
    console.error("No frame");
    process.exit(1);
  }

  // Wait 3s for React hydration
  await new Promise(r => setTimeout(r, 3000));

  const details = await f.evaluate(() => {
    const selects = Array.from(document.querySelectorAll("select"));
    const data = selects.map((s, idx) => ({
      index: idx,
      outerHTML: s.outerHTML,
      currentValue: s.value,
      options: Array.from(s.options).map(o => ({ value: o.value, text: o.text, selected: o.selected })),
      parentHTML: s.parentElement ? s.parentElement.outerHTML.slice(0, 300) : ""
    }));

    const ta = document.querySelector("textarea");
    const taData = ta ? {
      outerHTML: ta.outerHTML,
      currentValue: ta.value
    } : null;

    const buttons = Array.from(document.querySelectorAll("button")).map(b => ({
      outerHTML: b.outerHTML.slice(0, 150),
      text: (b.innerText || b.textContent || "").trim(),
      ariaLabel: b.getAttribute("aria-label"),
      disabled: b.disabled
    }));

    return { selectsCount: selects.length, data, taData, buttons };
  });

  console.log("SELECT DETAILS:\n", JSON.stringify(details, null, 2));
  process.exit(0);
}

inspectSelectDetails().catch(e => {
  console.error("Error:", e);
  process.exit(1);
});
