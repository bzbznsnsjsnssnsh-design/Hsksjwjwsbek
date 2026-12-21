import puppeteer from "puppeteer";
import fs from "fs";
import path from "path";

async function main() {
  console.log("================================================================================");
  console.log("🔍 [Phase 1: Deep Live DOM Exploration] Starting...");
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

  // Log all network requests for image assets or chat responses
  page.on("response", async (res) => {
    const u = res.url();
    const status = res.status();
    if (u.includes("chat") || u.includes("image") || res.headers()["content-type"]?.includes("image") || status >= 400) {
      console.log(`[NET ${status}] ${u.slice(0, 100)} (${res.headers()["content-type"] || "no-type"})`);
    }
  });

  page.on("console", (msg) => {
    const t = msg.text();
    if (t.includes("error") || t.includes("duck") || t.includes("image")) {
      console.log(`[PAGE LOG] ${t}`);
    }
  });

  console.log("[Phase 1] Navigating to https://duck.ai/chat ...");
  await page.goto("https://duck.ai/chat", { waitUntil: "networkidle2", timeout: 35000 });

  // 1. Dismiss any terms/onboarding
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll("button, a"));
    for (const b of btns) {
      const t = (b.textContent || "").toLowerCase();
      if (t.includes("agree") || t.includes("get started")) (b as HTMLElement).click();
    }
  });
  await new Promise(r => setTimeout(r, 600));

  // 2. Wait for textarea
  const ta = await page.waitForSelector("textarea", { timeout: 15000 });
  if (!ta) throw new Error("Textarea not found");

  // 3. Inject image generation prompt
  const testPrompt = "Create an image: a majestic crystal dragon flying over snowy mountains, anime style";
  console.log("[Phase 1] Typing prompt into textarea...");
  await ta.click();
  await ta.type(testPrompt, { delay: 10 });
  await new Promise(r => setTimeout(r, 500));

  // Screenshot pre-submit
  await page.screenshot({ path: "public/diagnostic_screens/pre_submit.jpg" });

  // 4. Click Submit button (type="submit")
  const clickRes = await page.evaluate(() => {
    const btn = document.querySelector("button[type='submit']") as HTMLButtonElement | null;
    if (btn && !btn.disabled) {
      btn.click();
      return { clicked: true, aria: btn.getAttribute("aria-label"), text: btn.innerText };
    }
    return { clicked: false };
  });

  if (!clickRes.clicked) {
    console.log("[Phase 1] Submit button not clicked, pressing Enter...");
    await page.keyboard.press("Enter");
  } else {
    console.log("[Phase 1] Clicked submit button:", clickRes);
  }

  // 5. Poll for image generation with periodic screenshots
  console.log("[Phase 1] Monitoring response and polling for generated image (up to 70s)...");
  const startTime = Date.now();
  let imageFound = false;

  for (let i = 1; i <= 35; i++) {
    await new Promise(r => setTimeout(r, 2000));
    const elapsed = Math.round((Date.now() - startTime) / 1000);

    const check = await page.evaluate(() => {
      const allImgs = Array.from(document.querySelectorAll("img")) as HTMLImageElement[];
      const contentImgs = allImgs.filter(img => {
        const s = img.src || "";
        if (!s || s.includes("avatar") || s.includes("icon") || s.includes("logo") || s.includes("favicon")) return false;
        return img.complete && (img.naturalWidth > 120 || img.clientWidth > 120);
      });

      return {
        count: contentImgs.length,
        imgs: contentImgs.map(img => ({
          src: img.src,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          clientWidth: img.clientWidth,
          clientHeight: img.clientHeight,
          className: img.className,
          id: img.id,
          outerHTML: img.outerHTML.slice(0, 300)
        })),
        textSample: (document.body ? document.body.innerText || "" : "").slice(-200).replace(/\s+/g, " ")
      };
    });

    if (check.count > 0) {
      console.log(`[Phase 1] ✓ GENERATED IMAGE FOUND at ${elapsed}s! (count=${check.count})`);
      console.log("[Phase 1] Image Details:", JSON.stringify(check.imgs, null, 2));
      imageFound = true;
      break;
    } else {
      if (i % 3 === 0) {
        console.log(`[Phase 1] ${elapsed}s: Still generating... tail="${check.textSample}"`);
        await page.screenshot({ path: `public/diagnostic_screens/poll_${elapsed}s.jpg` });
      }
    }
  }

  if (!imageFound) {
    await page.screenshot({ path: "public/diagnostic_screens/final_timeout.jpg" });
    console.error("[Phase 1] Timeout. Saved final_timeout.jpg");
    await browser.close();
    throw new Error("Duck.ai did not generate image within 70s");
  }

  // 6. Step 3: Hover over the image element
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

  // Dispatch DOM mouse events to trigger hover overlay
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

  // Take screenshot of hovered state
  const hoverShotPath = path.resolve(process.cwd(), "public/manga_storage/duck_ai_images/inspect_hover_state.jpg");
  await page.screenshot({ path: hoverShotPath, type: "jpeg", quality: 95 });
  console.log(`[Phase 1] Hover screenshot saved to: ${hoverShotPath}`);

  // 7. Step 4 & 5: Extract full HTML of container & locate download button + image src
  console.log("\n[Phase 1: Step 4 & 5] Extracting container HTML and analyzing download controls...");

  const domAnalysis = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll("img")).filter(i => {
      const s = (i as HTMLImageElement).src || "";
      return !s.includes("avatar") && !s.includes("icon") && !s.includes("logo") && (i as HTMLImageElement).naturalWidth > 120;
    }) as HTMLImageElement[];

    const img = imgs[imgs.length - 1];
    if (!img) return { error: "Image not found" };

    // Climb up to message card container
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
  console.log("📊 [PHASE 1 DOM STUDY RESULTS SUMMARY]");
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
