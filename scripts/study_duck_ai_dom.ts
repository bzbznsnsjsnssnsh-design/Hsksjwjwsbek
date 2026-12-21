import fs from "fs";
import path from "path";
import { duckAiProvider } from "../server/duckAiProvider.ts";
import { vpnService } from "../server/vpnService.ts";

async function runDomStudy() {
  console.log("================================================================================");
  console.log("🔬 [PHASE 1: DUCK.AI DOM STUDY & DOWNLOAD BUTTON DISCOVERY]");
  console.log("================================================================================");

  // 1. Connect VPN to France/Netherlands to guarantee no 418/02f8 anti-bot limit
  console.log("[Phase 1] Step 1: Connecting Planet VPN to France Free Pool...");
  try {
    const vpnRes = await vpnService.connect("fr_free_pool");
    console.log(`[Phase 1] VPN Connection status: ${vpnRes.status}, server: ${vpnRes.current_server}`);
  } catch (vpnErr: any) {
    console.warn("[Phase 1] VPN connect notice:", vpnErr?.message || vpnErr);
  }

  // 2. Open slot duck_page_1
  console.log("[Phase 1] Step 2: Navigating slot duck_page_1 to https://duck.ai/chat...");
  const slot = duckAiProvider.getSlots()[0];
  const page = await duckAiProvider.ensureSlotPage(slot);
  await page.setViewport({ width: 1280, height: 900 });
  await page.bringToFront().catch(() => {});

  console.log("[Phase 1] Current Page URL:", page.url());
  console.log("[Phase 1] Current Page Title:", await page.title());

  // 3. Dismiss any onboarding / terms modal
  console.log("[Phase 1] Step 3: Dismissing terms / onboarding modals if present...");
  const dismissed = await page.evaluate(() => {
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
  console.log("[Phase 1] Modal dismissed:", dismissed);
  await new Promise((r) => setTimeout(r, 600));

  // 4. Ensure Image Generation mode is active
  console.log("[Phase 1] Step 4: Ensuring 'New Image' mode is armed in Duck.ai UI...");
  const modeStatus = await page.evaluate(() => {
    // Check if Create Image chip is already present
    const chips = Array.from(document.querySelectorAll("button, span, div")).filter((el) => {
      const t = el.textContent?.trim().toLowerCase() || "";
      return t.includes("create image") && !t.includes("new image");
    });
    if (chips.length > 0) return { alreadyActive: true };

    // Find and click "New Image" in the sidebar
    const allButtons = Array.from(document.querySelectorAll("button, [role='button'], a"));
    const newImageBtn = allButtons.find((b) => {
      const t = ((b as HTMLElement).innerText || b.textContent || "").toLowerCase();
      return t.includes("new image");
    });
    if (newImageBtn) {
      (newImageBtn as HTMLElement).click();
      return { clickedNewImage: true };
    }
    return { clickedNewImage: false };
  });
  console.log("[Phase 1] Image Mode setup result:", modeStatus);

  if (!modeStatus.alreadyActive && !modeStatus.clickedNewImage) {
    // Try keyboard shortcut Ctrl+Shift+I
    console.log("[Phase 1] Trying keyboard shortcut Ctrl+Shift+I for New Image mode...");
    await page.keyboard.down("Control");
    await page.keyboard.down("Shift");
    await page.keyboard.press("KeyI");
    await page.keyboard.up("Shift");
    await page.keyboard.up("Control");
  }

  await new Promise((r) => setTimeout(r, 800));

  // 5. Locate textarea
  const inputSelector = "textarea[aria-label*='Ask' i], textarea[placeholder*='Ask' i], form textarea, textarea";
  await page.waitForSelector(inputSelector, { timeout: 15000 });
  console.log("[Phase 1] Step 5: Found prompt textarea.");

  // Clear and inject prompt
  const testPrompt = "A striking cinematic manga panel of a silver-haired cyber samurai in the neon rain of Tokyo, highly detailed manhwa aesthetic";
  console.log(`[Phase 1] Step 6: Injecting prompt: "${testPrompt.slice(0, 45)}..."`);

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

  await new Promise((r) => setTimeout(r, 500));

  // 6. Submit prompt
  console.log("[Phase 1] Step 7: Submitting prompt via submit button or Enter key...");
  const submitted = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button, [role='button']"));
    const askBtn = buttons.find((b) => {
      const isSubmit = (b as HTMLButtonElement).type === "submit";
      const aria = (b.getAttribute("aria-label") || "").trim().toLowerCase();
      const txt = ((b as HTMLElement).innerText || b.textContent || "").trim().toLowerCase();
      const notDisabled = !(b as HTMLButtonElement).disabled && b.getAttribute("aria-disabled") !== "true";
      return notDisabled && (isSubmit || aria.includes("ask") || txt === "ask" || txt === "send");
    });
    if (askBtn) {
      (askBtn as HTMLElement).click();
      return true;
    }
    return false;
  });

  if (!submitted) {
    console.log("[Phase 1] Clicking Enter key to submit...");
    await page.keyboard.press("Enter");
  } else {
    console.log("[Phase 1] Submit button clicked!");
  }

  // 7. Poll for generated image
  console.log("[Phase 1] Step 8: Polling for generated image to appear in DOM (timeout 75s)...");
  let pollStart = Date.now();
  let foundImage = false;
  let targetImgSelector = "";

  while (Date.now() - pollStart < 75000) {
    await new Promise((r) => setTimeout(r, 1500));

    // Handle Challenge / Captcha if encountered
    try {
      const challengeState = await (duckAiProvider as any).getAnomalyChallengeState(page);
      if (challengeState && challengeState.hasChallenge) {
        console.log("[Phase 1] Challenge detected! Solving automatically...");
        const solveRes = await (duckAiProvider as any).autoSolveDuckAiAnomalyChallenge(page, slot.id, "[Phase 1]");
        if (solveRes && solveRes.solved) {
          console.log("[Phase 1] Challenge solved! Resetting timeout window to allow image generation.");
          pollStart = Date.now();
          await new Promise((r) => setTimeout(r, 1500));
          // Also ensure prompt was submitted if retained
          await page.evaluate(() => {
            const submitBtn = Array.from(document.querySelectorAll("button, [role='button']")).find((b) => {
              const txt = (b.textContent || "").trim().toLowerCase();
              const aria = (b.getAttribute("aria-label") || "").toLowerCase();
              const isSub = (b as HTMLButtonElement).type === "submit";
              return isSub || txt === "create" || txt === "send" || txt === "ask" || aria.includes("submit") || aria.includes("send");
            });
            if (submitBtn && !(submitBtn as HTMLButtonElement).disabled && submitBtn.getAttribute("aria-disabled") !== "true") {
              (submitBtn as HTMLElement).click();
            }
          }).catch(() => {});
        }
      }
    } catch (_) {}

    // Check if an image has loaded
    const checkResult = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll("img")) as HTMLImageElement[];
      const candidates = imgs.filter((img) => {
        const src = img.src || "";
        if (!src || src.includes("avatar") || src.includes("icon") || src.includes("logo")) return false;
        return img.complete && img.naturalWidth > 150 && img.naturalHeight > 150;
      });
      if (candidates.length > 0) {
        const last = candidates[candidates.length - 1];
        return {
          found: true,
          src: last.src,
          naturalWidth: last.naturalWidth,
          naturalHeight: last.naturalHeight,
          clientWidth: last.clientWidth,
          clientHeight: last.clientHeight,
        };
      }
      return { found: false };
    });

    if (checkResult.found) {
      console.log(`[Phase 1] ✓ Image detected! Natural size: ${checkResult.naturalWidth}x${checkResult.naturalHeight}, client size: ${checkResult.clientWidth}x${checkResult.clientHeight}`);
      foundImage = true;
      break;
    }

    if (Math.round((Date.now() - pollStart) / 1000) % 6 === 0) {
      console.log(`[Phase 1:Wait ${Math.round((Date.now() - pollStart) / 1000)}s] Waiting for image generation to complete...`);
    }
  }

  if (!foundImage) {
    // Capture diagnostic screenshot before erroring
    await page.screenshot({ path: "public/manga_storage/duck_ai_images/phase1_timeout_diagnostic.jpg" });
    throw new Error("No generated image found within 75s.");
  }

  // 8. Hover mouse over the image to reveal controls
  console.log("[Phase 1] Step 9: Hovering mouse over image element to trigger overlay controls...");
  const imgElementHandle = await page.evaluateHandle(() => {
    const imgs = Array.from(document.querySelectorAll("img")) as HTMLImageElement[];
    const candidates = imgs.filter((img) => {
      const src = img.src || "";
      if (!src || src.includes("avatar") || src.includes("icon") || src.includes("logo")) return false;
      return img.complete && img.naturalWidth > 150;
    });
    return candidates[candidates.length - 1] || null;
  });

  const imgEl = imgElementHandle.asElement();
  if (imgEl) {
    const box = await imgEl.boundingBox();
    if (box) {
      console.log(`[Phase 1] Moving mouse to image center: (${box.x + box.width / 2}, ${box.y + box.height / 2})`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await imgEl.hover().catch(() => {});
      await new Promise((r) => setTimeout(r, 800));
      // Jiggle mouse slightly inside the image to trigger mousemove listeners
      await page.mouse.move(box.x + box.width / 2 + 15, box.y + box.height / 2 + 15);
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  // Trigger DOM events manually as well
  await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll("img")).filter((img) => {
      const s = (img as HTMLImageElement).src || "";
      return !s.includes("avatar") && !s.includes("icon") && (img as HTMLImageElement).naturalWidth > 150;
    });
    const target = imgs[imgs.length - 1];
    if (target) {
      target.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      target.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
      let p = target.parentElement;
      for (let i = 0; i < 5 && p; i++) {
        p.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
        p.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        p = p.parentElement;
      }
    }
  });

  await new Promise((r) => setTimeout(r, 1200));

  // Save hover screenshot to inspect visually
  const hoverShotPath = "public/manga_storage/duck_ai_images/phase1_hover_state.jpg";
  await page.screenshot({ path: hoverShotPath, quality: 95, type: "jpeg" });
  console.log(`[Phase 1] Hover state screenshot captured at ${hoverShotPath}`);

  // 9. Inspect DOM: Extract Container HTML, all interactive controls, and image src
  console.log("[Phase 1] Step 10: Extracting DOM details, container HTML, and interactive controls...");
  const domInspection = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll("img")).filter((img) => {
      const s = (img as HTMLImageElement).src || "";
      return !s.includes("avatar") && !s.includes("icon") && (img as HTMLImageElement).naturalWidth > 150;
    }) as HTMLImageElement[];
    const targetImg = imgs[imgs.length - 1];
    if (!targetImg) return { error: "No target image found" };

    // Traverse upwards to find the container card / message bubble
    let container: HTMLElement = targetImg;
    let cur: HTMLElement | null = targetImg.parentElement;
    while (cur && cur.tagName !== "BODY" && cur.tagName !== "MAIN") {
      container = cur;
      // If we reach a message-level element or article or div with role="region", stop
      if (
        cur.getAttribute("role") === "article" ||
        cur.className.includes("message") ||
        cur.className.includes("chat-message") ||
        cur.className.includes("conversation")
      ) {
        break;
      }
      cur = cur.parentElement;
    }

    // Interactive elements inside the container
    const interactiveInContainer = Array.from(
      container.querySelectorAll("button, a, [role='button'], svg, [aria-label], [title], [data-testid]")
    ).map((el) => {
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return {
        tagName: el.tagName,
        ariaLabel: el.getAttribute("aria-label"),
        title: el.getAttribute("title"),
        dataTestId: el.getAttribute("data-testid"),
        role: el.getAttribute("role"),
        className: String(el.className),
        id: el.id,
        href: (el as HTMLAnchorElement).href || null,
        download: el.getAttribute("download"),
        textContent: el.textContent?.trim().slice(0, 100) || "",
        isVisible: style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0" && rect.width > 0,
        rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
        outerHTML: el.outerHTML.slice(0, 350),
      };
    });

    // All buttons with download or save anywhere on the page
    const allDownloadButtons = Array.from(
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
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          tagName: el.tagName,
          ariaLabel: el.getAttribute("aria-label"),
          title: el.getAttribute("title"),
          dataTestId: el.getAttribute("data-testid"),
          className: String(el.className),
          id: el.id,
          href: (el as HTMLAnchorElement).href || null,
          download: el.getAttribute("download"),
          rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
          outerHTML: el.outerHTML,
        };
      });

    // Also collect all buttons in the message area
    const allMessageButtons = Array.from(
      document.querySelectorAll("main button, main [role='button'], [role='article'] button, [role='article'] a")
    ).map((b) => ({
      tagName: b.tagName,
      ariaLabel: b.getAttribute("aria-label"),
      title: b.getAttribute("title"),
      text: b.textContent?.trim(),
      className: String(b.className),
      rect: b.getBoundingClientRect(),
      outerHTML: b.outerHTML.slice(0, 300),
    }));

    return {
      image: {
        src: targetImg.src,
        srcType: targetImg.src.startsWith("data:")
          ? "data_url"
          : targetImg.src.startsWith("blob:")
          ? "blob_url"
          : targetImg.src.startsWith("http")
          ? "http_url"
          : "other",
        srcLength: targetImg.src.length,
        naturalWidth: targetImg.naturalWidth,
        naturalHeight: targetImg.naturalHeight,
        clientWidth: targetImg.clientWidth,
        clientHeight: targetImg.clientHeight,
        className: targetImg.className,
        attributes: Array.from(targetImg.attributes).map((a) => ({ name: a.name, value: a.value.slice(0, 100) })),
        outerHTML: targetImg.outerHTML.slice(0, 500),
      },
      containerTag: container.tagName,
      containerClass: container.className,
      containerOuterHTML: container.outerHTML,
      interactiveInContainer,
      allDownloadButtons,
      allMessageButtons,
    };
  });

  // Save reports
  const outDir = path.resolve(process.cwd(), "docs");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  fs.writeFileSync(path.join(outDir, "duckai_phase1_inspection_report.json"), JSON.stringify(domInspection, null, 2), "utf8");
  if (domInspection.containerOuterHTML) {
    fs.writeFileSync(path.join(outDir, "duckai_image_container.html"), domInspection.containerOuterHTML, "utf8");
  }

  console.log("================================================================================");
  console.log("🎯 [PHASE 1 FINDINGS SUMMARY]");
  console.log("================================================================================");
  console.log("1. Image Element Details:");
  console.log(`   - Src Type: ${domInspection.image?.srcType}`);
  console.log(`   - Src Length: ${domInspection.image?.srcLength} characters`);
  console.log(`   - Src Sample: ${domInspection.image?.src?.slice(0, 120)}...`);
  console.log(`   - Natural Dimensions: ${domInspection.image?.naturalWidth} x ${domInspection.image?.naturalHeight}`);
  console.log(`   - Rendered Dimensions: ${domInspection.image?.clientWidth} x ${domInspection.image?.clientHeight}`);
  console.log(`   - Tag & Attributes:`, domInspection.image?.attributes);

  console.log("\n2. Download Buttons Found on Page:");
  console.log(JSON.stringify(domInspection.allDownloadButtons, null, 2));

  console.log("\n3. Interactive Elements in Image Container:");
  console.log(JSON.stringify(domInspection.interactiveInContainer, null, 2));

  console.log("\n4. Message Action Buttons in Main Area:");
  console.log(JSON.stringify(domInspection.allMessageButtons, null, 2));
  console.log("================================================================================");
  console.log("Phase 1 report saved to docs/duckai_phase1_inspection_report.json");
  console.log("Phase 1 HTML saved to docs/duckai_image_container.html");
}

runDomStudy().then(() => {
  console.log("[Phase 1] DOM Study completed successfully.");
  process.exit(0);
}).catch((err) => {
  console.error("[Phase 1] Fatal Error in DOM Study:", err);
  process.exit(1);
});
