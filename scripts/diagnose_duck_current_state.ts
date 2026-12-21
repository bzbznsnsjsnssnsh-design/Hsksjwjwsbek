import fs from "fs";
import path from "path";
import { duckAiProvider } from "../server/duckAiProvider.ts";

async function main() {
  const slot = duckAiProvider.getSlots()[0];
  const page = await duckAiProvider.ensureSlotPage(slot);
  
  console.log("Current Page URL:", page.url());
  console.log("Page Title:", await page.title());
  
  // Screenshot current state
  const ssPath = path.resolve(process.cwd(), "public/current_duck_screen.jpg");
  await page.screenshot({ path: ssPath, type: "jpeg", quality: 85 });
  console.log("Saved screenshot to:", ssPath);

  // Get body innerText
  const bodyText = await page.evaluate(() => document.body ? document.body.innerText : "");
  console.log("Page Body Text Sample:\n", bodyText.slice(0, 1000));

  // Get any inputs or textareas
  const inputs = await page.evaluate(() => {
    return Array.from(document.querySelectorAll("input, textarea, [contenteditable]")).map(el => ({
      tag: el.tagName,
      type: (el as HTMLInputElement).type,
      placeholder: (el as HTMLInputElement).placeholder,
      ariaLabel: el.getAttribute("aria-label"),
      value: (el as HTMLInputElement).value?.slice(0, 50),
      outerHTML: el.outerHTML.slice(0, 200)
    }));
  });
  console.log("Inputs on page:", JSON.stringify(inputs, null, 2));

  // Get any images
  const imgs = await page.evaluate(() => {
    return Array.from(document.querySelectorAll("img")).map(img => ({
      src: img.src?.slice(0, 100),
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      className: img.className,
      outerHTML: img.outerHTML.slice(0, 200)
    }));
  });
  console.log("Images on page:", JSON.stringify(imgs, null, 2));

  // Get any buttons
  const buttons = await page.evaluate(() => {
    return Array.from(document.querySelectorAll("button, [role='button']")).map(b => ({
      text: (b as HTMLElement).innerText?.trim()?.slice(0, 50),
      ariaLabel: b.getAttribute("aria-label"),
      disabled: (b as HTMLButtonElement).disabled,
      outerHTML: b.outerHTML.slice(0, 150)
    }));
  });
  console.log("Buttons sample:", JSON.stringify(buttons.slice(0, 15), null, 2));
}

main().catch(err => {
  console.error("Diagnosis error:", err);
  process.exit(1);
});
