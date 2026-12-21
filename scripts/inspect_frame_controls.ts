import fs from "fs";
import path from "path";
import { flowBrowserService } from "../server/flowBrowserService.ts";
import { AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";

async function main() {
  console.log("Starting inspect_frame_controls...");
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);
  const browser = flowBrowserService.getBrowser();
  if (!browser) {
    console.error("No browser available");
    process.exit(1);
  }

  const pages = await browser.pages();
  const page = pages[0];

  // Wait a moment
  await new Promise(r => setTimeout(r, 4000));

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

  // Find Co-Creator frame
  let coCreatorFrame: any = null;
  for (let attempt = 0; attempt < 10; attempt++) {
    const frames = page.frames();
    coCreatorFrame = frames.find(f => f.url().includes("proactive-co-creator") || f.url().includes("run.app"));
    if (coCreatorFrame) break;
    await new Promise(r => setTimeout(r, 1000));
  }

  if (!coCreatorFrame) {
    console.error("Co-Creator frame not found");
    process.exit(1);
  }

  console.log("Co-Creator frame found:", coCreatorFrame.url());

  const info = await coCreatorFrame.evaluate(() => {
    // Collect all elements with text matching our targets
    const targets = ["16:9", "1:1", "9:16", "4:3", "3:4", "512px", "1K", "2K", "4K", "Image", "Story", "Video", "Generate"];
    const elements: any[] = [];

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    let node: Node | null = walker.currentNode;
    while (node) {
      const el = node as HTMLElement;
      const text = (el.innerText || "").trim();
      if (targets.includes(text) && el.children.length === 0) {
        elements.push({
          tag: el.tagName,
          text,
          className: el.className,
          id: el.id,
          role: el.getAttribute("role"),
          parentTag: el.parentElement?.tagName,
          parentClass: el.parentElement?.className,
          isButton: el.tagName === "BUTTON" || el.getAttribute("role") === "button" || el.closest("button") !== null,
          closestButtonClass: el.closest("button")?.className,
          dataset: { ...el.dataset }
        });
      }
      node = walker.nextNode();
    }

    const textarea = document.querySelector("textarea");
    const textareaInfo = textarea ? {
      tag: textarea.tagName,
      placeholder: textarea.placeholder,
      className: textarea.className,
      value: textarea.value,
      attributes: Array.from(textarea.attributes).map(a => `${a.name}="${a.value}"`)
    } : null;

    return { elements, textareaInfo };
  });

  console.log("Frame Controls Info:\n", JSON.stringify(info, null, 2));

  // Let's test setting prompt, selecting 2K resolution, and selecting 16:9 aspect ratio!
  console.log("\n--- Testing control interactions ---");
  const testInteraction = await coCreatorFrame.evaluate(() => {
    // 1. Textarea
    const ta = document.querySelector("textarea") as HTMLTextAreaElement | null;
    let oldVal = "";
    let newVal = "";
    if (ta) {
      oldVal = ta.value;
      // Clear completely
      ta.value = "";
      ta.focus();
      // Set value with input event
      const testText = "TEST PROMPT FOR NOVEL TO MANGA " + Date.now();
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      if (nativeSetter) {
        nativeSetter.call(ta, testText);
      } else {
        ta.value = testText;
      }
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      ta.dispatchEvent(new Event("change", { bubbles: true }));
      newVal = ta.value;
    }

    // 2. Click "2K" button
    const buttons = Array.from(document.querySelectorAll("button, [role='button']")) as HTMLElement[];
    const res2kBtn = buttons.find(b => (b.innerText || "").trim() === "2K");
    let clicked2K = false;
    let res2KClassAfter = "";
    if (res2kBtn) {
      res2kBtn.click();
      clicked2K = true;
      res2KClassAfter = res2kBtn.className;
    }

    // 3. Click "16:9" button
    const ar169Btn = buttons.find(b => (b.innerText || "").trim() === "16:9");
    let clicked169 = false;
    let ar169ClassAfter = "";
    if (ar169Btn) {
      ar169Btn.click();
      clicked169 = true;
      ar169ClassAfter = ar169Btn.className;
    }

    // 4. Check active classes of all resolution & aspect buttons
    const activeStates: Record<string, { className: string, isSelected: boolean }> = {};
    for (const b of buttons) {
      const txt = (b.innerText || "").trim();
      if (["16:9", "1:1", "9:16", "4:3", "3:4", "512px", "1K", "2K", "4K"].includes(txt)) {
        const cls = b.className;
        const isSelected = cls.includes("active") || cls.includes("selected") || cls.includes("bg-") || cls.includes("primary") || b.getAttribute("aria-pressed") === "true";
        activeStates[txt] = { className: cls, isSelected };
      }
    }

    return {
      oldVal,
      newVal,
      clicked2K,
      res2KClassAfter,
      clicked169,
      ar169ClassAfter,
      activeStates
    };
  });

  console.log("Interaction test result:\n", JSON.stringify(testInteraction, null, 2));

  // Take screenshot
  const shotPath = path.resolve(process.cwd(), "public/diagnostic_screens/cocreator_controls_tested.jpg");
  await page.screenshot({ path: shotPath, type: "jpeg", quality: 80 });
  console.log("Screenshot saved at:", shotPath);

  process.exit(0);
}

main().catch(err => {
  console.error("Error:", err);
  process.exit(1);
});
