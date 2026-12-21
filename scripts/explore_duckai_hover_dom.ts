import fs from "fs";
import path from "path";
import { duckAiProvider } from "../server/duckAiProvider.ts";
import { vpnService } from "../server/vpnService.ts";

async function main() {
  console.log("================================================================================");
  console.log("🔍 [Phase 1: Duck.ai DOM Exploration] Starting...");
  console.log("================================================================================");

  // 1. Check VPN status and ensure clean connection
  const vpnStatus = vpnService.getStatus();
  console.log(`[Phase 1:VPN] Initial status: ${vpnStatus.status}, Server: ${vpnStatus.current_server || "Default"}, IP: ${vpnStatus.current_ip || "Direct"}`);

  // Rotate VPN to ensure fresh IP and prevent 418 ERR_BN_LIMIT
  console.log("[Phase 1:VPN] Rotating VPN server for fresh IP session...");
  const rotRes = await vpnService.rotateVpnServer("Phase 1 DOM Study");
  console.log(`[Phase 1:VPN] Rotation Result: success=${rotRes.success}, from="${rotRes.fromServer}", to="${rotRes.toServer}", newIp=${rotRes.newIp}`);

  // 2. Launch browser & get slot 1
  const slot = duckAiProvider.getSlots()[0];
  const page = await duckAiProvider.ensureSlotPage(slot);
  console.log(`[Phase 1] Using slot: ${slot.name} (${slot.id})`);
  console.log(`[Phase 1] Current page URL: ${page.url()}`);

  // Attach response listener for 418/429
  page.on("response", async (res) => {
    const status = res.status();
    const url = res.url();
    if (status === 418 || status === 429) {
      console.warn(`[Phase 1:Network] Rate limit response detected (${status}) on ${url}`);
      try {
        await vpnService.rotateVpnServer(`Duck.ai HTTP ${status} in Phase 1 study`);
      } catch (err: any) {
        console.warn("[Phase 1:VPN] Rotation notice:", err?.message);
      }
    }
  });

  // 3. Dismiss any onboarding / terms modal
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

  // 4. Click "Create & Edit Images"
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

  // 5. Wait for input textarea
  const inputSelector = "textarea[aria-label*='Ask' i], textarea[placeholder*='Ask' i], form textarea, textarea, [role='textbox']";
  await page.waitForSelector(inputSelector, { timeout: 15000 });
  console.log("[Phase 1] Found input textarea");

  // Record initial image count
  const initialImgs = await page.evaluate(() => {
    return Array.from(document.querySelectorAll("img")).map((i) => (i as HTMLImageElement).src || "");
  });

  // 6. Inject prompt using React Native Setter
  const testPrompt = "Create an image: futuristic cyber warrior with glowing purple katana in high-tech laboratory, manhwa illustration";
  console.log("[Phase 1] Injecting prompt:", testPrompt);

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

  // 7. Submit prompt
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
    console.log("[Phase 1] Submitting via Enter key press...");
    await page.keyboard.press("Enter");
  } else {
    console.log("[Phase 1] Submit button clicked successfully!");
  }

  // 8. Monitor for image appearance
  console.log("[Phase 1] Monitoring for generated image response (up to 75s)...");
  const pollStart = Date.now();
  let foundImage = false;
  let targetImgSelector = "";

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

    const imgCheck: any = await page.evaluate((initSrcs: string[]) => {
      const initSet = new Set(initSrcs);
      const allImgs = Array.from(document.querySelectorAll("img")) as HTMLImageElement[];
      const candidates = allImgs.filter((img) => {
        const src = img.src || "";
        if (!src || src.includes("avatar") || src.includes("icon") || src.includes("logo") || src.includes("favicon")) {
          return false;
        }
        return img.complete && (img.naturalWidth > 150 || img.clientWidth > 150);
      });

      const target = candidates.find((img) => !initSet.has(img.src)) || candidates[candidates.length - 1];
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
          outerHTML: target.outerHTML.slice(0, 300),
        };
      }
      return { found: false };
    }, initialImgs).catch(() => ({ found: false }));

    if (imgCheck && imgCheck.found) {
      console.log(`[Phase 1] ✓ Generated image appeared after ${Math.round((Date.now() - pollStart) / 1000)}s!`);
      console.log("[Phase 1] Image Info:", JSON.stringify(imgCheck, null, 2));
      foundImage = true;
      break;
    } else {
      if (Math.round((Date.now() - pollStart) / 1000) % 6 === 0) {
        console.log(`[Phase 1] Waiting for image... (${Math.round((Date.now() - pollStart) / 1000)}s)`);
      }
    }
  }

  if (!foundImage) {
    const errScreenshot = path.resolve(process.cwd(), "public/diagnostic_screens/explore_timeout.jpg");
    await page.screenshot({ path: errScreenshot, type: "jpeg" });
    console.error("[Phase 1] Timeout waiting for image. Screenshot saved to:", errScreenshot);
    throw new Error("Generated image did not appear within 75s");
  }

  // 9. Hover over the image element
  console.log("\n[Phase 1: Step 3] Hovering mouse over image element...");
  const imgElementHandle = await page.$("main img:not([src*='avatar']):not([src*='icon']):not([src*='logo']):not([src*='favicon']), img:not([src*='avatar']):not([src*='icon']):not([src*='logo']):not([src*='favicon'])");

  if (imgElementHandle) {
    const box = await imgElementHandle.boundingBox();
    if (box) {
      console.log(`[Phase 1] Image bounding box: x=${box.x}, y=${box.y}, w=${box.width}, h=${box.height}`);
      // Move mouse onto image
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await new Promise((r) => setTimeout(r, 600));
      // Jiggle mouse slightly
      await page.mouse.move(box.x + box.width / 2 + 15, box.y + box.height / 2 + 15);
      await new Promise((r) => setTimeout(r, 600));
    }
  }

  // Also dispatch DOM mouse events
  await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll("img")).filter((i) => {
      const src = (i as HTMLImageElement).src || "";
      return !src.includes("avatar") && !src.includes("icon") && !src.includes("logo");
    });
    const img = imgs[imgs.length - 1];
    if (img) {
      img.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      img.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      img.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
      let p = img.parentElement;
      for (let i = 0; i < 3 && p; i++) {
        p.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
        p.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        p = p.parentElement;
      }
    }
  });

  await new Promise((r) => setTimeout(r, 1000));

  // Take screenshot of hover state
  const hoverScreenshotPath = path.resolve(process.cwd(), "public/diagnostic_screens/duck_hover_controls.jpg");
  await page.screenshot({ path: hoverScreenshotPath, type: "jpeg", quality: 95 });
  console.log(`[Phase 1] Hover screenshot saved to: ${hoverScreenshotPath}`);

  // 10. Extract Container HTML and look for Download button & Image details
  console.log("\n[Phase 1: Step 4 & 5] Extracting container HTML and analyzing controls...");

  const domAnalysis = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll("img")).filter((i) => {
      const src = (i as HTMLImageElement).src || "";
      return !src.includes("avatar") && !src.includes("icon") && !src.includes("logo") && (i as HTMLImageElement).naturalWidth > 100;
    }) as HTMLImageElement[];

    const img = imgs[imgs.length - 1];
    if (!img) return { error: "Image element not found" };

    // Climb up to find message / card container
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

    // Direct parent HTML
    const directParentOuterHtml = img.parentElement ? img.parentElement.outerHTML : "";

    // Find all buttons, links, svgs inside container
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
      outerHTML: el.outerHTML.slice(0, 400),
    }));

    // Find ALL download or save buttons/links anywhere on the page
    const allPageDownloadButtons = Array.from(
      document.querySelectorAll("button, a, [role='button'], [data-testid], [aria-label]")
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
      directParentOuterHtml: directParentOuterHtml.slice(0, 2000),
      containerOuterHtml: container.outerHTML,
      parentsHierarchy: parents,
      interactiveInsideContainer,
      allPageDownloadButtons,
    };
  });

  // Save full reports
  const jsonReportPath = path.resolve(process.cwd(), "docs/duckai_phase1_inspection_report.json");
  fs.writeFileSync(jsonReportPath, JSON.stringify(domAnalysis, null, 2), "utf8");

  const htmlReportPath = path.resolve(process.cwd(), "docs/duckai_image_container.html");
  if ((domAnalysis as any).containerOuterHtml) {
    fs.writeFileSync(htmlReportPath, (domAnalysis as any).containerOuterHtml, "utf8");
  }

  console.log("\n================================================================================");
  console.log("📊 [Phase 1: RESULTS SUMMARY]");
  console.log("================================================================================");
  console.log(`1. Image src:`);
  console.log(`   - Type: ${(domAnalysis as any).image?.srcType}`);
  console.log(`   - Length: ${(domAnalysis as any).image?.srcLength} characters`);
  console.log(`   - Sample: ${(domAnalysis as any).image?.srcSample}...`);
  console.log(`   - Natural Dimensions: ${(domAnalysis as any).image?.naturalWidth} x ${(domAnalysis as any).image?.naturalHeight}`);
  console.log(`   - Rendered Dimensions: ${(domAnalysis as any).image?.clientWidth} x ${(domAnalysis as any).image?.clientHeight}`);

  console.log(`\n2. Download Buttons on Page:`);
  console.log(JSON.stringify((domAnalysis as any).allPageDownloadButtons, null, 2));

  console.log(`\n3. Interactive elements in Image Container:`);
  console.log(JSON.stringify((domAnalysis as any).interactiveInsideContainer, null, 2));

  console.log(`\nFiles Written:`);
  console.log(`- JSON Report: ${jsonReportPath}`);
  console.log(`- Container HTML: ${htmlReportPath}`);
  console.log(`- Hover Screenshot: ${hoverScreenshotPath}`);
  console.log("================================================================================");

  process.exit(0);
}

main().catch((err) => {
  console.error("[Phase 1 Error]", err);
  process.exit(1);
});
