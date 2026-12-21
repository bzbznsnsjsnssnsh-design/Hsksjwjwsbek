import puppeteer, { Page } from "puppeteer";
import fs from "fs";
import path from "path";

async function main() {
  console.log("================================================================================");
  console.log("[Phase 1 Study] Starting dedicated Duck.ai DOM Exploration...");
  console.log("================================================================================");

  const browser = await puppeteer.launch({
    headless: "new",
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--window-size=1280,900",
    ],
    defaultViewport: {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
    },
  });

  const page = await browser.newPage();

  page.on("console", (msg) => {
    const text = msg.text();
    if (text.includes("error") || text.includes("image") || text.includes("duck")) {
      console.log(`[Browser Console] ${text}`);
    }
  });

  page.on("response", (res) => {
    const u = res.url();
    if (res.status() >= 400 || u.includes("image") || u.includes("chat")) {
      console.log(`[Network Response] ${res.status()} ${u.slice(0, 100)}`);
    }
  });

  console.log("[Phase 1 Study] Navigating to https://duck.ai/chat ...");
  await page.goto("https://duck.ai/chat", { waitUntil: "networkidle2", timeout: 35000 });
  console.log("[Phase 1 Study] Page title:", await page.title());

  // 1. Check for any terms modal or 'Create & Edit Images' button
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button, [role='button'], a"));
    for (const b of buttons) {
      const txt = (b.textContent || "").trim().toLowerCase();
      if (txt.includes("agree") || txt.includes("get started")) {
        (b as HTMLElement).click();
      }
    }
  });

  await new Promise((r) => setTimeout(r, 800));

  // 2. Click "Create & Edit Images" button if present
  const clickedCreate = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button, [role='button']"));
    for (const b of buttons) {
      const txt = (b.textContent || "").trim().toLowerCase();
      if (txt.includes("create & edit images") || txt.includes("create images")) {
        (b as HTMLElement).click();
        return true;
      }
    }
    return false;
  });
  console.log("[Phase 1 Study] Clicked 'Create & Edit Images':", clickedCreate);

  await new Promise((r) => setTimeout(r, 600));

  // 3. Find input textarea
  const inputSelector = "textarea[aria-label*='Ask' i], textarea[placeholder*='Ask' i], form textarea, textarea";
  await page.waitForSelector(inputSelector, { timeout: 15000 });
  console.log("[Phase 1 Study] Found input textarea");

  // 4. Inject prompt
  const testPrompt = "Create an image: a glowing crystal dragon flying over snow mountains, digital manhwa art";
  console.log("[Phase 1 Study] Injecting prompt:", testPrompt);

  await page.evaluate((text, sel) => {
    const ta = document.querySelector(sel) as HTMLTextAreaElement;
    if (ta) {
      ta.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      if (setter) setter.call(ta, text);
      else ta.value = text;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      ta.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, testPrompt, inputSelector);

  await new Promise((r) => setTimeout(r, 500));

  // 5. Click Ask button or press Enter
  const submitted = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button, [role='button']"));
    for (const b of buttons) {
      const txt = (b.textContent || "").trim().toLowerCase();
      const aria = (b.getAttribute("aria-label") || "").trim().toLowerCase();
      const isSubmit = (b as HTMLButtonElement).type === "submit";
      const isDisabled = (b as HTMLButtonElement).disabled || b.getAttribute("aria-disabled") === "true";
      if (!isDisabled && (isSubmit || txt === "ask" || aria.includes("ask") || txt === "send" || aria.includes("send"))) {
        (b as HTMLElement).click();
        return true;
      }
    }
    return false;
  });

  if (!submitted) {
    console.log("[Phase 1 Study] Submitting via Enter key...");
    await page.keyboard.press("Enter");
  } else {
    console.log("[Phase 1 Study] Submitted via Ask button click");
  }

  // 6. Wait for image to appear in DOM
  console.log("[Phase 1 Study] Waiting for image generation to appear in DOM (up to 70s)...");
  const startTime = Date.now();
  let imageSelector: string | null = null;

  while (Date.now() - startTime < 70000) {
    await new Promise((r) => setTimeout(r, 2000));

    const check = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll("img")) as HTMLImageElement[];
      const candidates = imgs.filter((img) => {
        const src = img.src || "";
        if (!src || src.includes("avatar") || src.includes("icon") || src.includes("logo") || src.includes("favicon")) {
          return false;
        }
        return img.naturalWidth > 100 || img.clientWidth > 100;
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
      return { found: false };
    });

    if (check.found) {
      console.log(`[Phase 1 Study] ✓ Image found after ${Math.round((Date.now() - startTime) / 1000)}s!`);
      console.log("[Phase 1 Study] Image details:", JSON.stringify(check, null, 2));
      imageSelector = "img:not([src*='avatar']):not([src*='icon']):not([src*='logo']):not([src*='favicon'])";
      break;
    } else {
      console.log(`[Phase 1 Study] Still waiting... (${Math.round((Date.now() - startTime) / 1000)}s)`);
    }
  }

  if (!imageSelector) {
    const debugScreenshot = path.resolve(process.cwd(), "public/diagnostic_screens/duck_study_timeout.jpg");
    await page.screenshot({ path: debugScreenshot, type: "jpeg" });
    console.error("[Phase 1 Study] Saved timeout screenshot to:", debugScreenshot);
    const bodySnippet = await page.evaluate(() => document.body.innerText.slice(0, 1000));
    console.error("[Phase 1 Study] Body text at timeout:\n", bodySnippet);
    await browser.close();
    throw new Error("Duck.ai did not render image within 70s");
  }

  // 7. Hover over the image
  console.log("[Phase 1 Study] Step 3: Hovering over the image...");
  const imgHandle = await page.$(imageSelector);
  if (imgHandle) {
    const box = await imgHandle.boundingBox();
    if (box) {
      console.log(`[Phase 1 Study] Moving mouse to image bounding box: x=${box.x}, y=${box.y}, w=${box.width}, h=${box.height}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await new Promise((r) => setTimeout(r, 600));
      await page.mouse.move(box.x + box.width / 2 + 5, box.y + box.height / 2 + 5);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  // Also dispatch DOM mouse events directly
  await page.evaluate((sel) => {
    const img = document.querySelector(sel);
    if (img) {
      img.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      img.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      img.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
      if (img.parentElement) {
        img.parentElement.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
        img.parentElement.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      }
    }
  }, imageSelector);

  await new Promise((r) => setTimeout(r, 1000));

  // Screenshot right after hover
  const hoverScreenshotPath = path.resolve(process.cwd(), "public/diagnostic_screens/duck_after_hover.jpg");
  await page.screenshot({ path: hoverScreenshotPath, type: "jpeg", quality: 90 });
  console.log(`[Phase 1 Study] Saved hover screenshot to: ${hoverScreenshotPath}`);

  // 8. Step 4 & 5: Extract full HTML of container and search for download controls & image src
  console.log("[Phase 1 Study] Step 4 & 5: Extracting Container HTML and analyzing controls...");

  const domInspection = await page.evaluate((sel) => {
    const img = document.querySelector(sel) as HTMLImageElement | null;
    if (!img) return { error: "Image element not found" };

    // Climb up parents to find the image card / message container
    let container: HTMLElement = img;
    let parents: Array<{ tag: string; className: string; role: string | null; id: string }> = [];
    let p: HTMLElement | null = img.parentElement;
    while (p && p.tagName !== "BODY" && p.tagName !== "MAIN") {
      parents.push({
        tag: p.tagName,
        className: String(p.className),
        role: p.getAttribute("role"),
        id: p.id,
      });
      container = p;
      p = p.parentElement;
    }

    // Direct immediate parent
    const immediateParentHtml = img.parentElement ? img.parentElement.outerHTML : "";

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
      outerHTML: el.outerHTML.slice(0, 300),
    }));

    // Find ANY download / save buttons across the entire page
    const allDownloadButtonsOnPage = Array.from(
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
        srcSample: img.src.slice(0, 120),
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        clientWidth: img.clientWidth,
        clientHeight: img.clientHeight,
        className: String(img.className),
        id: img.id,
        outerHTML: img.outerHTML,
      },
      immediateParentHtml: immediateParentHtml.slice(0, 2000),
      containerOuterHtml: container.outerHTML,
      parentsHierarchy: parents,
      interactiveInsideContainer,
      allDownloadButtonsOnPage,
    };
  }, imageSelector);

  // Write findings to disk
  const outputPath = path.resolve(process.cwd(), "docs/duckai_phase1_inspection_report.json");
  fs.writeFileSync(outputPath, JSON.stringify(domInspection, null, 2), "utf8");

  const containerHtmlPath = path.resolve(process.cwd(), "docs/duckai_image_container.html");
  if ((domInspection as any).containerOuterHtml) {
    fs.writeFileSync(containerHtmlPath, (domInspection as any).containerOuterHtml, "utf8");
  }

  console.log("================================================================================");
  console.log("🔍 PHASE 1 DOM INSPECTION RESULTS:");
  console.log("================================================================================");
  console.log("1. Image details:");
  console.log(`   - Src Type: ${domInspection.image.srcType}`);
  console.log(`   - Src Sample: ${domInspection.image.srcSample}...`);
  console.log(`   - Dimensions: ${domInspection.image.naturalWidth} x ${domInspection.image.naturalHeight}`);
  console.log(`   - Rendered Dimensions: ${domInspection.image.clientWidth} x ${domInspection.image.clientHeight}`);

  console.log("\n2. Download button candidates on entire page:");
  console.log(JSON.stringify(domInspection.allDownloadButtonsOnPage, null, 2));

  console.log("\n3. Interactive controls inside image container:");
  console.log(JSON.stringify(domInspection.interactiveInsideContainer, null, 2));

  console.log(`\nSaved Full JSON Report to: ${outputPath}`);
  console.log(`Saved Container HTML to: ${containerHtmlPath}`);
  console.log("================================================================================");

  await browser.close();
  process.exit(0);
}

main().catch((err) => {
  console.error("[Phase 1 Error]", err);
  process.exit(1);
});
