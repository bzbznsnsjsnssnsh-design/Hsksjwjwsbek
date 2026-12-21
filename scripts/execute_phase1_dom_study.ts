import fs from "fs";
import path from "path";
import { duckAiProvider } from "../server/duckAiProvider.ts";
import { vpnService } from "../server/vpnService.ts";

async function main() {
  console.log("================================================================================");
  console.log("🔬 [Phase 1: Duck.ai DOM & Download Button Investigation] Starting...");
  console.log("================================================================================");

  // 1. Ensure slot 1 is active on https://duck.ai/chat
  const slot = duckAiProvider.getSlots()[0];
  const page = await duckAiProvider.ensureSlotPage(slot);
  console.log(`[Phase 1] Using tab: ${slot.name} (${slot.id})`);
  console.log(`[Phase 1] Current page URL: ${page.url()}`);

  if (page.url() === "about:blank" || !page.url().includes("duck.ai")) {
    console.log("[Phase 1] Navigating to https://duck.ai/chat ...");
    await page.goto("https://duck.ai/chat", { waitUntil: "domcontentloaded", timeout: 25000 });
  }

  // 2. Dismiss any onboarding / welcome modal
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

  // 3. Click "Create & Edit Images" tool mode if present
  const clickedCreate = await page.evaluate(() => {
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
  console.log("[Phase 1] Clicked 'Create & Edit Images':", clickedCreate);

  await new Promise((r) => setTimeout(r, 500));

  // 4. Intelligent wait for input selector
  const inputSelector = "textarea[aria-label*='Ask' i], textarea[placeholder*='Ask' i], form textarea, textarea, [role='textbox']";
  await page.waitForSelector(inputSelector, { timeout: 15000 });
  console.log("[Phase 1] Found input textarea");

  // Snapshot initial image URLs
  const initialImageSrcs: string[] = await page.evaluate(() => {
    return Array.from(document.querySelectorAll("img")).map((i) => (i as HTMLImageElement).src || "");
  });

  // 5. Inject prompt using React Native Setter
  const testPrompt = "Create an image: a majestic crystal dragon flying over snowy mountains, anime style";
  console.log("[Phase 1] Injecting prompt:", testPrompt);

  const typed = await page.evaluate((text, sel) => {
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
      return true;
    }
    return false;
  }, testPrompt, inputSelector);
  console.log("[Phase 1] Text injected via React Native Setter:", typed);

  await new Promise((r) => setTimeout(r, 400));

  // 6. Click Submit button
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
    console.log("[Phase 1] Submitting via Enter key...");
    await page.keyboard.press("Enter");
  } else {
    console.log("[Phase 1] Submit button clicked successfully!");
  }

  // 7. Step 2 & 3: Wait for image to appear on screen
  console.log("[Phase 1] Monitoring for generated image response (up to 75s)...");
  const pollStart = Date.now();
  let imageFound = false;

  while (Date.now() - pollStart < 75000) {
    await new Promise((r) => setTimeout(r, 1500));

    // Handle Anomaly / Captcha challenge if any
    try {
      const challengeState = await (duckAiProvider as any).getAnomalyChallengeState(page);
      if (challengeState && challengeState.hasChallenge) {
        console.log("[Phase 1] Captcha / Anomaly challenge detected! Auto-solving...");
        await (duckAiProvider as any).autoSolveDuckAiAnomalyChallenge(page, slot.id, "[Phase 1]");
      }
    } catch (_) {}

    // Check for images rendered on page
    const imgStatus: any = await page.evaluate((initSrcs: string[]) => {
      const initSet = new Set(initSrcs || []);
      const allImgs = Array.from(
        document.querySelectorAll("main img, form ~ div img, div[class*='message'] img, div[class*='chat'] img, div[class*='result'] img, img")
      ) as HTMLImageElement[];

      const contentImgs = allImgs.filter((img) => {
        const src = img.src || "";
        if (!src || src.includes("avatar") || src.includes("icon") || src.includes("logo") || src.includes("favicon")) return false;
        return img.complete && (img.naturalWidth > 120 || img.clientWidth > 120);
      });

      const target = contentImgs.find((img) => !initSet.has(img.src)) || contentImgs[contentImgs.length - 1];
      if (target) {
        return {
          found: true,
          src: target.src,
          naturalWidth: target.naturalWidth,
          naturalHeight: target.naturalHeight,
          clientWidth: target.clientWidth,
          clientHeight: target.clientHeight,
          className: target.className,
          id: target.id,
          alt: target.alt,
        };
      }

      // Also check SSE stream
      const D = (window as any).__duckai;
      return {
        found: false,
        sseEvents: D?.rawEvents?.length || 0,
        hasLastImage: Boolean(D?.lastImage),
      };
    }, initialImageSrcs).catch(() => ({ found: false }));

    if (imgStatus && imgStatus.found) {
      console.log(`[Phase 1] ✓ Image appeared after ${Math.round((Date.now() - pollStart) / 1000)}s!`);
      console.log("[Phase 1] Image Details:", JSON.stringify(imgStatus, null, 2));
      imageFound = true;
      break;
    } else {
      const elapsed = Math.round((Date.now() - pollStart) / 1000);
      if (elapsed % 6 === 0) {
        console.log(`[Phase 1] Waiting for image... (${elapsed}s, sseEvents=${imgStatus?.sseEvents || 0})`);
      }
    }
  }

  if (!imageFound) {
    const timeoutScreen = path.resolve(process.cwd(), "public/manga_storage/duck_ai_images/phase1_timeout.jpg");
    await page.screenshot({ path: timeoutScreen, type: "jpeg" });
    console.error("[Phase 1] Timeout. Screenshot saved to:", timeoutScreen);
    throw new Error("Duck.ai image did not appear within 75s");
  }

  // 8. Step 3: Hover mouse over the image
  console.log("\n[Phase 1: Step 3] Hovering mouse over image element to trigger controls...");
  const targetImgHandle = await page.$(
    "main img:not([src*='avatar']):not([src*='icon']):not([src*='logo']):not([src*='favicon']), img:not([src*='avatar']):not([src*='icon']):not([src*='logo']):not([src*='favicon'])"
  );

  if (targetImgHandle) {
    const box = await targetImgHandle.boundingBox();
    if (box) {
      console.log(`[Phase 1] Image bounding box: x=${box.x}, y=${box.y}, w=${box.width}, h=${box.height}`);
      // Hover with puppeteer
      await targetImgHandle.hover().catch(() => {});
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await new Promise((r) => setTimeout(r, 600));
      await page.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2 + 10);
      await new Promise((r) => setTimeout(r, 600));
    }
  }

  // Also dispatch DOM mouseenter/mouseover events to ensure CSS/React hover state triggers
  await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll("img")).filter((i) => {
      const s = (i as HTMLImageElement).src || "";
      return !s.includes("avatar") && !s.includes("icon") && !s.includes("logo") && (i as HTMLImageElement).naturalWidth > 120;
    });
    const target = imgs[imgs.length - 1];
    if (target) {
      target.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      target.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
      let p = target.parentElement;
      for (let i = 0; i < 4 && p; i++) {
        p.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
        p.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        p = p.parentElement;
      }
    }
  });

  await new Promise((r) => setTimeout(r, 1000));

  // Screenshot right after hover
  const hoverScreenshotPath = path.resolve(process.cwd(), "public/manga_storage/duck_ai_images/inspect_hover_state.jpg");
  await page.screenshot({ path: hoverScreenshotPath, type: "jpeg", quality: 95 });
  console.log(`[Phase 1] Saved hover screenshot to: ${hoverScreenshotPath}`);

  // 9. Step 4 & 5: Extract full HTML of Container and locate download button + image src
  console.log("\n[Phase 1: Step 4 & 5] Extracting full HTML of container & inspecting all controls...");

  const domAnalysis = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll("img")).filter((i) => {
      const s = (i as HTMLImageElement).src || "";
      return !s.includes("avatar") && !s.includes("icon") && !s.includes("logo") && (i as HTMLImageElement).naturalWidth > 120;
    }) as HTMLImageElement[];

    const img = imgs[imgs.length - 1];
    if (!img) return { error: "Image not found" };

    // Find the enclosing card / message container (ascend 2-6 levels)
    let container: HTMLElement = img;
    let parents: any[] = [];
    let cur: HTMLElement | null = img.parentElement;
    while (cur && cur.tagName !== "BODY" && cur.tagName !== "MAIN") {
      parents.push({
        tag: cur.tagName,
        className: String(cur.className),
        role: cur.getAttribute("role"),
        id: cur.id,
      });
      container = cur;
      cur = cur.parentElement;
    }

    // Inspect all buttons, links, svgs inside container
    const interactiveInsideContainer = Array.from(
      container.querySelectorAll("button, a, [role='button'], svg, [aria-label], [title], [data-testid]")
    ).map((el) => ({
      tagName: el.tagName,
      ariaLabel: el.getAttribute("aria-label"),
      title: el.getAttribute("title"),
      dataTestId: el.getAttribute("data-testid"),
      role: el.getAttribute("role"),
      className: String(el.className),
      id: el.id,
      href: (el as HTMLAnchorElement).href || null,
      download: el.getAttribute("download"),
      textContent: el.textContent?.trim() || "",
      outerHTML: el.outerHTML.slice(0, 500),
    }));

    // Find ALL download or save buttons/links anywhere on the page
    const allPageDownloadButtons = Array.from(
      document.querySelectorAll("button, a, [role='button'], [data-testid], [aria-label], [title]")
    )
      .filter((el) => {
        const aria = (el.getAttribute("aria-label") || "").toLowerCase();
        const title = (el.getAttribute("title") || "").toLowerCase();
        const text = (el.textContent || "").toLowerCase();
        const testid = (el.getAttribute("data-testid") || "").toLowerCase();
        const dl = el.getAttribute("download");
        return (
          dl !== null ||
          aria.includes("download") ||
          aria.includes("save") ||
          title.includes("download") ||
          title.includes("save") ||
          text.includes("download") ||
          text.includes("save") ||
          testid.includes("download") ||
          testid.includes("save")
        );
      })
      .map((el) => ({
        tagName: el.tagName,
        ariaLabel: el.getAttribute("aria-label"),
        title: el.getAttribute("title"),
        dataTestId: el.getAttribute("data-testid"),
        className: String(el.className),
        id: el.id,
        href: (el as HTMLAnchorElement).href || null,
        download: el.getAttribute("download"),
        outerHTML: el.outerHTML,
      }));

    // Test exact CSS selectors for download button
    const testSelectors = [
      "button[aria-label*='download' i]",
      "button[aria-label*='save' i]",
      "button[title*='download' i]",
      "button[data-testid*='download' i]",
      "a[download]",
      "a[href*='download']",
      "div[class*='message'] button",
      "main button[aria-label]",
    ];

    const testedSelectors = testSelectors.map((sel) => {
      const match = document.querySelector(sel);
      return {
        selector: sel,
        matched: Boolean(match),
        outerHTML: match ? match.outerHTML.slice(0, 200) : null,
      };
    });

    return {
      image: {
        src: img.src,
        srcType: img.src.startsWith("data:")
          ? "data_url"
          : img.src.startsWith("blob:")
          ? "blob_url"
          : img.src.startsWith("http")
          ? "http_url"
          : "unknown",
        srcLength: img.src.length,
        srcSample: img.src.slice(0, 150),
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        clientWidth: img.clientWidth,
        clientHeight: img.clientHeight,
        className: String(img.className),
        id: img.id,
        alt: img.alt,
        outerHTML: img.outerHTML,
      },
      containerOuterHtml: container.outerHTML,
      parentsHierarchy: parents,
      interactiveInsideContainer,
      allPageDownloadButtons,
      testedSelectors,
    };
  });

  // Save results
  const reportPath = path.resolve(process.cwd(), "docs/duckai_phase1_inspection_report.json");
  fs.writeFileSync(reportPath, JSON.stringify(domAnalysis, null, 2), "utf8");

  const containerHtmlPath = path.resolve(process.cwd(), "docs/duckai_image_container.html");
  if ((domAnalysis as any).containerOuterHtml) {
    fs.writeFileSync(containerHtmlPath, (domAnalysis as any).containerOuterHtml, "utf8");
  }

  console.log("\n================================================================================");
  console.log("📊 [PHASE 1: DETAILED DOM STUDY RESULTS]");
  console.log("================================================================================");
  console.log(`1. Image src:`);
  console.log(`   - Type: ${(domAnalysis as any).image?.srcType}`);
  console.log(`   - Length: ${(domAnalysis as any).image?.srcLength}`);
  console.log(`   - Sample: ${(domAnalysis as any).image?.srcSample}...`);
  console.log(`   - Natural Dimensions: ${(domAnalysis as any).image?.naturalWidth} x ${(domAnalysis as any).image?.naturalHeight}`);
  console.log(`   - Rendered Dimensions: ${(domAnalysis as any).image?.clientWidth} x ${(domAnalysis as any).image?.clientHeight}`);

  console.log(`\n2. Download button candidates on entire page:`);
  console.log(JSON.stringify((domAnalysis as any).allPageDownloadButtons, null, 2));

  console.log(`\n3. Interactive controls inside image container:`);
  console.log(JSON.stringify((domAnalysis as any).interactiveInsideContainer, null, 2));

  console.log(`\n4. Tested candidate selectors:`);
  console.log(JSON.stringify((domAnalysis as any).testedSelectors, null, 2));

  console.log(`\nFiles Written:`);
  console.log(`- JSON Report: ${reportPath}`);
  console.log(`- Container HTML: ${containerHtmlPath}`);
  console.log(`- Hover Screenshot: ${hoverScreenshotPath}`);
  console.log("================================================================================");

  process.exit(0);
}

main().catch((err) => {
  console.error("[Phase 1 Error]", err);
  process.exit(1);
});
