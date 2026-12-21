import { flowBrowserService } from "../server/flowBrowserService.ts";
import { AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";

async function inspectModelSettings() {
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);
  const browser = flowBrowserService.getBrowser();
  if (!browser) { console.error("No browser"); process.exit(1); }
  const page = (await browser.pages())[0];

  let f: any = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    f = page.frames().find(fr => fr.url().includes("proactive-co-creator") || fr.url().includes("run.app"));
    if (f) break;
    await new Promise(r => setTimeout(r, 1000));
  }
  if (!f) { console.error("No frame"); process.exit(1); }

  const modalInfo = await f.evaluate(() => {
    const btn = document.querySelector("button[aria-label=\"Model Settings\"]") as HTMLElement;
    if (btn) {
      btn.click();
    }
    return { clicked: Boolean(btn) };
  });

  await new Promise(r => setTimeout(r, 1000));

  const contentAfterClick = await f.evaluate(() => {
    const dialog = document.querySelector("[role=\"dialog\"], .modal, [class*=\"modal\"], [class*=\"dialog\"], [class*=\"popup\"]");
    const text = document.body ? document.body.innerText.replace(/\n+/g, " ") : "";
    return {
      hasDialog: Boolean(dialog),
      dialogText: dialog ? (dialog as HTMLElement).innerText : "",
      bodySnippet: text.slice(0, 500)
    };
  });

  console.log("Model Settings Info:", JSON.stringify({ modalInfo, contentAfterClick }, null, 2));
  process.exit(0);
}

inspectModelSettings().catch(e => { console.error(e); process.exit(1); });
