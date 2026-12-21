import { flowBrowserService } from "../server/flowBrowserService.ts";
import { AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";

async function inspectSelects() {
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);
  const browser = flowBrowserService.getBrowser();
  if (!browser) {
    console.error("No browser");
    process.exit(1);
  }

  const pages = await browser.pages();
  const page = pages[0];
  
  // Dismiss outer modals if any
  try {
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      for (const b of buttons) {
        const txt = (b.innerText || b.textContent || "").trim();
        if (["Skip", "Got it", "OK, got it", "Dismiss", "Agree"].includes(txt)) {
          b.click();
        }
      }
    });
  } catch (_) {}

  let f: any = null;
  for (let attempt = 0; attempt < 10; attempt++) {
    const frames = page.frames();
    f = frames.find(fr => fr.url().includes("proactive-co-creator") || fr.url().includes("run.app"));
    if (f) break;
    await new Promise(r => setTimeout(r, 1000));
  }
  if (!f) {
    console.error("No frame");
    process.exit(1);
  }

  const selectData = await f.evaluate(() => {
    const selects = Array.from(document.querySelectorAll("select")).map((sel, idx) => {
      const options = Array.from(sel.querySelectorAll("option")).map(opt => ({
        value: opt.value,
        text: opt.text,
        selected: opt.selected
      }));
      return {
        index: idx,
        id: sel.id,
        name: sel.name,
        value: sel.value,
        ariaLabel: sel.getAttribute("aria-label"),
        className: sel.className,
        parentElementText: sel.parentElement ? sel.parentElement.innerText.replace(/\n+/g, " ") : "",
        options
      };
    });
    return selects;
  });

  console.log("ALL SELECTS IN FRAME:\n", JSON.stringify(selectData, null, 2));

  // Now test changing the selects!
  const changeTest = await f.evaluate(() => {
    const selects = Array.from(document.querySelectorAll("select"));
    const arSelect = selects.find(s => Array.from(s.options).some(o => o.text === "16:9" || o.value === "16:9"));
    const resSelect = selects.find(s => Array.from(s.options).some(o => o.text === "2K" || o.value === "2K"));

    let arBefore = arSelect ? arSelect.value : null;
    let resBefore = resSelect ? resSelect.value : null;

    if (arSelect) {
      arSelect.value = "16:9";
      arSelect.dispatchEvent(new Event("change", { bubbles: true }));
      arSelect.dispatchEvent(new Event("input", { bubbles: true }));
    }

    if (resSelect) {
      resSelect.value = "2K";
      resSelect.dispatchEvent(new Event("change", { bubbles: true }));
      resSelect.dispatchEvent(new Event("input", { bubbles: true }));
    }

    let arAfter = arSelect ? arSelect.value : null;
    let resAfter = resSelect ? resSelect.value : null;

    return {
      arFound: Boolean(arSelect),
      arBefore,
      arAfter,
      resFound: Boolean(resSelect),
      resBefore,
      resAfter
    };
  });

  console.log("CHANGE TEST RESULT:\n", JSON.stringify(changeTest, null, 2));
  process.exit(0);
}

inspectSelects().catch(e => {
  console.error("Error:", e);
  process.exit(1);
});
