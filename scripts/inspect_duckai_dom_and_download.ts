import fs from "fs";
import path from "path";
import { duckAiProvider } from "../server/duckAiProvider.ts";
import { vpnService } from "../server/vpnService.ts";

async function runDomInspection() {
  console.log("================================================================================");
  console.log("[Phase 1: Duck.ai DOM Inspection] Starting...");
  console.log("================================================================================");

  const slot = duckAiProvider.getSlots()[0];
  const page = await duckAiProvider.ensureSlotPage(slot);
  console.log(`[Phase 1] Using slot: ${slot.name} (${slot.id})`);
  console.log(`[Phase 1] Current URL: ${page.url()}`);

  // 1. Dismiss any onboarding / agreement modal
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button, [role='button'], a"));
    for (const b of buttons) {
      const txt = ((b as HTMLElement).innerText || b.textContent || "").trim().toLowerCase();
      const aria = (b.getAttribute("aria-label") || "").trim().toLowerCase();
      if (
        txt.includes("get started") ||
        aria.includes("get started") ||
        txt.includes("start chatting") ||
        aria.includes("start chatting") ||
        txt.includes("i agree") ||
        txt === "agree" ||
        txt === "continue"
      ) {
        (b as HTMLElement).click();
        return true;
      }
    }
    return false;
  }).catch(() => false);

  await new Promise((r) => setTimeout(r, 600));

  // 2. Click "Create & Edit Images" if available
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button, [role='button'], a"));
    for (const b of buttons) {
      const txt = ((b as HTMLElement).innerText || b.textContent || "").trim().toLowerCase();
      if (
        txt.includes("create & edit images") ||
        txt.includes("create images") ||
        txt.includes("new image") ||
        (txt.includes("create") && txt.includes("image"))
      ) {
        (b as HTMLElement).click();
        return true;
      }
    }
    return false;
  }).catch(() => false);

  await new Promise((r) => setTimeout(r, 500));

  // 3. Wait for textarea
  const inputSelector = "textarea[aria-label*='Ask' i], textarea[placeholder*='Ask' i], form textarea, textarea, [role='textbox']";
  await page.waitForSelector(inputSelector, { timeout: 15000 });
  console.log("[Phase 1] Found input textarea");

  // Record initial images
  const initialImgCount = await page.evaluate(() => document.querySelectorAll("img").length);
  console.log("[Phase 1] Initial images on page:", initialImgCount);

  // 4. Inject prompt
  const testPrompt = "Create an image: a glowing crystal dragon flying over snow mountains, digital manhwa art";
  await page.evaluate((text, sel) => {
    const ta = document.querySelector(sel) as HTMLTextAreaElement | null;
    if (ta) {
      ta.focus();
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      if (nativeSetter) {
        nativeSetter.call(ta, text);
      } else {
        ta.value = text;
      }
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      ta.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, testPrompt, inputSelector);

  await new Promise((r) => setTimeout(r, 400));

  // 5. Submit
  const submitted = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button, [role='button']"));
    for (const b of buttons) {
      const txt = ((b as HTMLElement).innerText || b.textContent || "").trim().toLowerCase();
      const aria = (b.getAttribute("aria-label") || "").trim().toLowerCase();
      const isSubmit = (b as HTMLButtonElement).type === "submit";
      const isDisabled = (b as HTMLButtonElement).disabled || b.getAttribute("aria-disabled") === "true";
      if (!isDisabled && (isSubmit || txt === "ask" || aria.includes("ask") || txt === "send" || aria.includes("send"))) {
        (b as HTMLElement).click();
        return true;
      }
    }
    return false;
  }).catch(() => false);

  if (!submitted) {
    console.log("[Phase 1] Pressing Enter to submit");
    await page.keyboard.press("Enter");
  } else {
    console.log("[Phase 1] Clicked submit button");
  }

  // 6. Wait for image to appear in DOM
  console.log("[Phase 1] Waiting for image generation to complete...");
  const pollStart = Date.now();
  let imageFound = false;

  while (Date.now() - pollStart < 70000) {
    await new Promise((r) => setTimeout(r, 2000));

    // Handle Challenge / Captcha
    try {
      const challengeState = await (duckAiProvider as any).getAnomalyChallengeState(page);
      if (challengeState && challengeState.hasChallenge) {
        console.log("[Phase 1] Captcha detected, solving...");
        await (duckAiProvider as any).autoSolveDuckAiAnomalyChallenge(page, slot.id, "[Phase 1]");
      }
    } catch (_) {}

    const imgStats = await page.evaluate(() => {
      const allImgs = Array.from(document.querySelectorAll("img")) as HTMLImageElement[];
      const contentImgs = allImgs.filter((img) => {
        const src = img.src || "";
        if (!src || src.includes("avatar") || src.includes("icon") || src.includes("logo")) return false;
        return img.naturalWidth > 150 && img.naturalHeight > 150;
      });

      return {
        total: allImgs.length,
        contentCount: contentImgs.length,
        images: contentImgs.map((img) => ({
          srcPreview: img.src.slice(0, 100),
          isDataUrl: img.src.startsWith("data:"),
          isBlob: img.src.startsWith("blob:"),
          isHttp: img.src.startsWith("http"),
          width: img.naturalWidth,
          height: img.naturalHeight,
          className: img.className,
          id: img.id,
          alt: img.alt,
          parentTag: img.parentElement?.tagName,
          parentClass: img.parentElement?.className,
        })),
      };
    });

    if (imgStats.contentCount > 0) {
      console.log(`[Phase 1] Image detected! Content images count: ${imgStats.contentCount}`);
      console.log("[Phase 1] Image details:", JSON.stringify(imgStats.images, null, 2));
      imageFound = true;
      break;
    } else {
      console.log(`[Phase 1] Waiting... (${Math.round((Date.now() - pollStart) / 1000)}s)`);
    }
  }

  if (!imageFound) {
    throw new Error("[Phase 1] Image did not appear within 70s");
  }

  // 7. Hover over the image element to trigger any controls/toolbars
  console.log("[Phase 1] Hovering mouse over image element...");
  const targetImgHandle = await page.$("img:not([src*='avatar']):not([src*='icon']):not([src*='logo'])");
  if (targetImgHandle) {
    const box = await targetImgHandle.boundingBox();
    if (box) {
      console.log(`[Phase 1] Image bounding box: x=${box.x}, y=${box.y}, w=${box.width}, h=${box.height}`);
      // Move mouse to center of image
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await new Promise((r) => setTimeout(r, 800));
      // Move slightly to fire mouseenter/mousemove
      await page.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2 + 10);
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  // Also trigger hover in DOM
  await page.evaluate(() => {
    const img = document.querySelector("img:not([src*='avatar']):not([src*='icon']):not([src*='logo'])");
    if (img) {
      img.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      img.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      img.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
      if (img.parentElement) {
        img.parentElement.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
        img.parentElement.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      }
    }
  });

  await new Promise((r) => setTimeout(r, 1000));

  // 8. Extract container HTML and search for download controls
  console.log("[Phase 1] Inspecting DOM structure of image container and controls...");
  const domAnalysis = await page.evaluate(() => {
    const img = document.querySelector("img:not([src*='avatar']):not([src*='icon']):not([src*='logo'])") as HTMLImageElement | null;
    if (!img) return { error: "Image not found" };

    // Find the enclosing message or card container
    let container: HTMLElement | null = img;
    for (let i = 0; i < 6; i++) {
      if (container.parentElement && container.parentElement.tagName !== "BODY" && container.parentElement.tagName !== "MAIN") {
        container = container.parentElement;
      }
    }

    // Inspect all buttons, links, icons in container or on the whole page
    const buttonsInContainer = Array.from(container.querySelectorAll("button, a, [role='button'], svg, [data-testid]")).map((el) => {
      return {
        tag: el.tagName,
        ariaLabel: el.getAttribute("aria-label"),
        title: el.getAttribute("title"),
        dataTestId: el.getAttribute("data-testid"),
        className: el.className ? String(el.className) : "",
        id: el.id,
        href: (el as HTMLAnchorElement).href || null,
        download: (el as HTMLAnchorElement).download || null,
        innerText: (el as HTMLElement).innerText?.trim() || "",
      };
    });

    // Also look anywhere on the page for buttons with download / save keywords
    const allPageDownloadButtons = Array.from(document.querySelectorAll("button, a, [role='button'], [data-testid]"))
      .filter((el) => {
        const aria = (el.getAttribute("aria-label") || "").toLowerCase();
        const title = (el.getAttribute("title") || "").toLowerCase();
        const txt = (el.textContent || "").toLowerCase();
        const testId = (el.getAttribute("data-testid") || "").toLowerCase();
        const href = ((el as HTMLAnchorElement).href || "").toLowerCase();
        return (
          aria.includes("download") ||
          aria.includes("save") ||
          title.includes("download") ||
          title.includes("save") ||
          txt.includes("download") ||
          txt.includes("save") ||
          testId.includes("download") ||
          testId.includes("save") ||
          (el as HTMLAnchorElement).hasAttribute("download")
        );
      })
      .map((el) => ({
        tag: el.tagName,
        ariaLabel: el.getAttribute("aria-label"),
        title: el.getAttribute("title"),
        dataTestId: el.getAttribute("data-testid"),
        className: el.className ? String(el.className) : "",
        id: el.id,
        href: (el as HTMLAnchorElement).href || null,
        downloadAttr: el.getAttribute("download"),
        outerHTML: el.outerHTML.slice(0, 300),
      }));

    return {
      imageSrc: img.src,
      imageNaturalWidth: img.naturalWidth,
      imageNaturalHeight: img.naturalHeight,
      imageCurrentWidth: img.clientWidth,
      imageCurrentHeight: img.clientHeight,
      imageOuterHtml: img.outerHTML.slice(0, 400),
      parentOuterHtml: img.parentElement ? img.parentElement.outerHTML.slice(0, 600) : null,
      containerOuterHtml: container.outerHTML.slice(0, 2500),
      buttonsInContainer,
      allPageDownloadButtons,
    };
  });

  const reportPath = path.resolve(process.cwd(), "docs/duckai_dom_study_result.json");
  fs.writeFileSync(reportPath, JSON.stringify(domAnalysis, null, 2), "utf-8");
  console.log(`[Phase 1] DOM Analysis saved to ${reportPath}`);

  console.log("--------------------------------------------------");
  console.log("DOM ANALYSIS SUMMARY:");
  console.log("Image src starts with:", (domAnalysis as any).imageSrc?.slice(0, 80));
  console.log("Image Natural Dimensions:", `${(domAnalysis as any).imageNaturalWidth}x${(domAnalysis as any).imageNaturalHeight}`);
  console.log("Buttons in container:", (domAnalysis as any).buttonsInContainer?.length);
  console.log("Download buttons found on page:", JSON.stringify((domAnalysis as any).allPageDownloadButtons, null, 2));
  console.log("Buttons in image container details:", JSON.stringify((domAnalysis as any).buttonsInContainer, null, 2));
  console.log("--------------------------------------------------");

  // Take an inspection screenshot of the hovered state
  const inspectScreenshotPath = path.resolve(process.cwd(), "public/manga_storage/duck_ai_images/inspect_hover_state.jpg");
  await page.screenshot({ path: inspectScreenshotPath, type: "jpeg", quality: 90 });
  console.log(`[Phase 1] Screenshot saved to ${inspectScreenshotPath}`);

  console.log("[Phase 1] Completed inspection.");
}

runDomInspection().catch((e) => {
  console.error("[Phase 1] Fatal Error:", e);
  process.exit(1);
});
