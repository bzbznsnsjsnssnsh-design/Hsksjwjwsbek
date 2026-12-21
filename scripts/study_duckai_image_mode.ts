import puppeteer from "puppeteer";
import fs from "fs";
import path from "path";

async function main() {
  console.log("================================================================================");
  console.log("🚀 [Phase 1: True Image Mode DOM Exploration] Starting...");
  console.log("================================================================================");

  const browser = await puppeteer.launch({
    headless: "new",
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--window-size=1280,900",
    ],
    defaultViewport: { width: 1280, height: 900 }
  });

  const page = await browser.newPage();

  page.on("response", (res) => {
    const u = res.url();
    if (res.status() >= 400 || u.includes("chat") || u.includes("image")) {
      console.log(`[HTTP ${res.status()}] ${u.slice(0, 100)}`);
    }
  });

  console.log("[Phase 1] Navigating to https://duck.ai/chat ...");
  await page.goto("https://duck.ai/chat", { waitUntil: "networkidle2", timeout: 35000 });

  // 1. Dismiss any terms
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll("button, a"));
    for (const b of btns) {
      const t = (b.textContent || "").toLowerCase();
      if (t.includes("agree") || t.includes("get started")) (b as HTMLElement).click();
    }
  });
  await new Promise(r => setTimeout(r, 600));

  // 2. Click "New Image" in the sidebar
  const clickedNewImg = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll("button, [role='button'], a"));
    const target = btns.find(b => {
      const t = (b.textContent || "").toLowerCase();
      return t.includes("new image") || t.includes("create & edit images");
    });
    if (target) {
      (target as HTMLElement).click();
      return { found: true, text: target.textContent?.trim() };
    }
    return { found: false };
  });
  console.log("[Phase 1] Clicked New Image button:", clickedNewImg);
  await new Promise(r => setTimeout(r, 1000));

  // 3. Verify 'Create Image' mode is active
  const isImageMode = await page.evaluate(() => {
    const text = document.body ? document.body.innerText : "";
    return text.includes("Create Image") || text.includes("Image prompts must comply");
  });
  console.log("[Phase 1] Verified 'Create Image' mode active:", isImageMode);

  // 4. Focus textarea and type prompt
  const testPrompt = "A majestic crystal dragon flying over snowy mountains, vibrant anime style, detailed manhwa art";
  console.log("[Phase 1] Typing prompt:", testPrompt);

  const ta = await page.$("textarea");
  if (!ta) throw new Error("Textarea not found");
  await ta.click();
  await ta.type(testPrompt, { delay: 10 });
  await new Promise(r => setTimeout(r, 500));

  // 5. Click the Create / Submit button or press Enter
  const submitted = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll("button, [role='button']"));
    const createBtn = btns.find(b => {
      const t = (b.textContent || "").trim().toLowerCase();
      const aria = (b.getAttribute("aria-label") || "").trim().toLowerCase();
      return t === "create" || aria.includes("create") || (b as HTMLButtonElement).type === "submit";
    });
    if (createBtn && !(createBtn as HTMLButtonElement).disabled) {
      (createBtn as HTMLElement).click();
      return { clicked: true, text: createBtn.textContent?.trim() };
    }
    return { clicked: false };
  });

  if (!submitted.clicked) {
    console.log("[Phase 1] Submitting via Enter key...");
    await page.keyboard.press("Enter");
  } else {
    console.log("[Phase 1] Clicked Create button:", submitted);
  }

  // 6. Monitor for the generated image
  console.log("[Phase 1] Monitoring for generated image (up to 75s)...");
  const pollStart = Date.now();
  let foundImage = false;

  while (Date.now() - pollStart < 75000) {
    await new Promise(r => setTimeout(r, 2000));

    const check = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll("img")) as HTMLImageElement[];
      const candidates = imgs.filter(img => {
        const s = img.src || "";
        if (!s || s.includes("avatar") || s.includes("icon") || s.includes("logo") || s.includes("favicon")) return false;
        return img.complete && (img.naturalWidth > 120 || img.clientWidth > 120);
      });

      if (candidates.length > 0) {
        const target = candidates[candidates.length - 1];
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
      return {
        found: false,
        bodyTail: (document.body ? document.body.innerText || "" : "").slice(-250).replace(/\s+/g, " ")
      };
    });

    if (check.found) {
      console.log(`[Phase 1] ✓ Image appeared after ${Math.round((Date.now() - pollStart) / 1000)}s!`);
      console.log("[Phase 1] Image Details:", JSON.stringify(check, null, 2));
      foundImage = true;
      break;
    } else {
      const elapsed = Math.round((Date.now() - pollStart) / 1000);
      if (elapsed % 6 === 0) {
        console.log(`[Phase 1] Waiting... (${elapsed}s) tail="${(check as any).bodyTail}"`);
      }
    }
  }

  if (!foundImage) {
    const timeoutPath = path.resolve(process.cwd(), "public/diagnostic_screens/image_mode_timeout.jpg");
    await page.screenshot({ path: timeoutPath, type: "jpeg" });
    console.error("[Phase 1] Timeout. Saved screenshot to:", timeoutPath);
    await browser.close();
    throw new Error("Duck.ai did not render image within 75s in Image Mode");
  }

  // 7. Step 3: Hover mouse over the image
  console.log("\n[Phase 1: Step 3] Hovering mouse over image element...");
  const imgHandle = await page.$(
    "main img:not([src*='avatar']):not([src*='icon']):not([src*='logo']):not([src*='favicon']), img:not([src*='avatar']):not([src*='icon']):not([src*='logo']):not([src*='favicon'])"
  );

  if (imgHandle) {
    const box = await imgHandle.boundingBox();
    if (box) {
      console.log(`[Phase 1] Image bounding box: x=${box.x}, y=${box.y}, w=${box.width}, h=${box.height}`);
      await imgHandle.hover().catch(() => {});
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await new Promise(r => setTimeout(r, 600));
      await page.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2 + 10);
      await new Promise(r => setTimeout(r, 600));
    }
  }

  // Also dispatch DOM mouse events
  await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll("img")).filter(i => {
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

  await new Promise(r => setTimeout(r, 1000));

  // Screenshot right after hover
  const hoverShotPath = path.resolve(process.cwd(), "public/manga_storage/duck_ai_images/inspect_hover_state.jpg");
  await page.screenshot({ path: hoverShotPath, type: "jpeg", quality: 95 });
  console.log(`[Phase 1] Hover screenshot saved to: ${hoverShotPath}`);

  // 8. Step 4 & 5: Extract full HTML of container & analyze controls
  console.log("\n[Phase 1: Step 4 & 5] Extracting full HTML of container & inspecting all controls...");

  const domAnalysis = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll("img")).filter(i => {
      const s = (i as HTMLImageElement).src || "";
      return !s.includes("avatar") && !s.includes("icon") && !s.includes("logo") && (i as HTMLImageElement).naturalWidth > 120;
    }) as HTMLImageElement[];

    const img = imgs[imgs.length - 1];
    if (!img) return { error: "Image not found" };

    // Find the enclosing card / message container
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

    const interactiveInContainer = Array.from(
      container.querySelectorAll("button, a, [role='button'], svg, [aria-label], [title], [data-testid]")
    ).map(el => ({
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

    const allDownloadButtons = Array.from(
      document.querySelectorAll("button, a, [role='button'], [data-testid], [aria-label], [title]")
    )
      .filter(el => {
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
      .map(el => ({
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
      containerOuterHtml: container.outerHTML,
      parentsHierarchy: parents,
      interactiveInContainer,
      allDownloadButtons,
    };
  });

  const reportPath = path.resolve(process.cwd(), "docs/duckai_phase1_inspection_report.json");
  fs.writeFileSync(reportPath, JSON.stringify(domAnalysis, null, 2), "utf8");

  const containerHtmlPath = path.resolve(process.cwd(), "docs/duckai_image_container.html");
  if ((domAnalysis as any).containerOuterHtml) {
    fs.writeFileSync(containerHtmlPath, (domAnalysis as any).containerOuterHtml, "utf8");
  }

  console.log("\n================================================================================");
  console.log("📊 [PHASE 1: LIVE DOM STUDY DISCOVERY]");
  console.log("================================================================================");
  console.log("1. Image Source:");
  console.log(`   - Type: ${(domAnalysis as any).image?.srcType}`);
  console.log(`   - Length: ${(domAnalysis as any).image?.srcLength}`);
  console.log(`   - Sample: ${(domAnalysis as any).image?.srcSample}...`);
  console.log(`   - Natural Dimensions: ${(domAnalysis as any).image?.naturalWidth} x ${(domAnalysis as any).image?.naturalHeight}`);
  console.log(`   - Rendered Dimensions: ${(domAnalysis as any).image?.clientWidth} x ${(domAnalysis as any).image?.clientHeight}`);

  console.log("\n2. Download Buttons on Page:");
  console.log(JSON.stringify((domAnalysis as any).allDownloadButtons, null, 2));

  console.log("\n3. Controls inside Image Container:");
  console.log(JSON.stringify((domAnalysis as any).interactiveInContainer, null, 2));

  console.log(`\nFiles Written:`);
  console.log(`- JSON Report: ${reportPath}`);
  console.log(`- Container HTML: ${containerHtmlPath}`);
  console.log(`- Hover Screenshot: ${hoverShotPath}`);
  console.log("================================================================================");

  await browser.close();
  process.exit(0);
}

main().catch(err => {
  console.error("[Phase 1 Error]", err);
  process.exit(1);
});
