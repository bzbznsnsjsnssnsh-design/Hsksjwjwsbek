import { Page } from "puppeteer";
import fs from "fs";
import path from "path";
import sharp from "sharp";

export interface CapturedImage {
  buffer: Buffer;
  source: "SSE" | "DOM" | "NETWORK";
  timestamp: number;
  detectedAt: number; // ms since start
  filePath?: string;
  fileName?: string;
  width?: number;
  height?: number;
}

export class InstantImageExtractor {
  private page: Page;
  private slotId: string;
  private imagesDir: string;
  private isRunning = false;
  private onImageCallback: ((img: CapturedImage) => void) | null = null;
  private capturedHashes: Set<string> = new Set();
  private lastCapturedImage: CapturedImage | null = null;
  private startTime = 0;

  constructor(page: Page, slotId: string, imagesDir: string) {
    this.page = page;
    this.slotId = slotId;
    this.imagesDir = imagesDir;
  }

  start(onImage?: (img: CapturedImage) => void): void {
    if (this.isRunning) return;
    this.isRunning = true;
    if (onImage) {
      this.onImageCallback = onImage;
    }
    this.startTime = Date.now();
    console.log(`[InstantImage:${this.slotId}] STARTED - watching chat for image appearance`);

    // 1. Inject MutationObserver into the page
    this.injectMutationObserver().catch((e) =>
      console.warn(`[InstantImage:${this.slotId}] Observer inject error:`, e?.message)
    );

    // 2. Poll fallback loop every 500ms
    this.pollLoop();
  }

  stop(): void {
    this.isRunning = false;
    console.log(`[InstantImage:${this.slotId}] STOPPED`);
  }

  getLastCapturedImage(): CapturedImage | null {
    return this.lastCapturedImage;
  }

  clearLastCapturedImage(): void {
    this.lastCapturedImage = null;
  }

  private async injectMutationObserver(): Promise<void> {
    if (this.page.isClosed()) return;
    await this.page
      .evaluate(() => {
        const w = window as any;
        if (w.__instantImageAttached) return;
        w.__instantImageAttached = true;
        w.__instantImage = {
          captured: [] as any[],
          seenSrcs: new Set<string>(),
        };

        const captureFromImg = (img: HTMLImageElement) => {
          if (!img.complete || img.naturalWidth < 200) return;
          const src = img.currentSrc || img.src;
          if (!src) return;
          if (w.__instantImage.seenSrcs.has(src)) return;
          w.__instantImage.seenSrcs.add(src);
          w.__instantImage.captured.push({
            src,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            timestamp: Date.now(),
          });
        };

        const observer = new MutationObserver((mutations) => {
          for (const m of mutations) {
            for (const node of Array.from(m.addedNodes)) {
              if (node instanceof HTMLImageElement) {
                captureFromImg(node);
              }
              if (node instanceof HTMLElement) {
                node.querySelectorAll?.("img").forEach((img) => {
                  if (img instanceof HTMLImageElement) captureFromImg(img);
                });
              }
            }
          }
        });

        observer.observe(document.body || document.documentElement, {
          childList: true,
          subtree: true,
        });
        w.__instantImage.observer = observer;

        // Also check any already existing content images
        document.querySelectorAll("img").forEach((img) => {
          if (img instanceof HTMLImageElement) captureFromImg(img);
        });
      })
      .catch(() => {});
  }

  private async pollLoop(): Promise<void> {
    while (this.isRunning) {
      await new Promise((r) => setTimeout(r, 500));
      if (!this.isRunning) return;
      if (this.page.isClosed()) {
        this.stop();
        return;
      }

      try {
        const captured: any[] = await this.page
          .evaluate(() => {
            const w = window as any;
            if (!w.__instantImage) return [];
            const out = (w.__instantImage.captured || []).slice();
            w.__instantImage.captured = [];
            return out;
          })
          .catch(() => []);

        for (const img of captured) {
          await this.handleImage(img.src, img.naturalWidth, img.naturalHeight);
        }
      } catch (_) {}
    }
  }

  private async handleImage(src: string, w: number, h: number): Promise<void> {
    // Prevent duplicate processing
    const hash = `${src.slice(0, 50)}_${w}x${h}`;
    if (this.capturedHashes.has(hash)) return;
    this.capturedHashes.add(hash);

    try {
      let buffer: Buffer;
      if (src.startsWith("data:image/")) {
        const b64 = src.replace(/^data:image\/\w+;base64,/, "");
        buffer = Buffer.from(b64, "base64");
      } else {
        const fetched = await this.page.evaluate(async (url: string) => {
          const r = await fetch(url);
          const buf = await r.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let bin = "";
          const CHUNK = 0x8000;
          for (let i = 0; i < bytes.length; i += CHUNK) {
            bin += String.fromCharCode.apply(
              null,
              bytes.subarray(i, Math.min(i + CHUNK, bytes.length)) as any
            );
          }
          return btoa(bin);
        }, src);
        if (!fetched) return;
        buffer = Buffer.from(fetched, "base64");
      }

      // Strict integrity verification
      const meta = await sharp(buffer).metadata();
      if (!meta.width || !meta.height || meta.width < 500 || meta.height < 500) {
        return;
      }
      if (buffer.length < 50_000) return;

      // Save instantly to disk
      if (!fs.existsSync(this.imagesDir)) {
        fs.mkdirSync(this.imagesDir, { recursive: true });
      }

      const filename = `instant_${this.slotId}_${Date.now()}.${meta.format === "png" ? "png" : "jpg"}`;
      const filepath = path.join(this.imagesDir, filename);
      fs.writeFileSync(filepath, buffer);

      const elapsed = Date.now() - this.startTime;
      console.log(
        `[InstantImage:${this.slotId}] ✓ IMAGE CAPTURED INSTANTLY! ${filename} (${meta.width}x${meta.height}, ${buffer.length}B) in ${elapsed}ms`
      );

      const capturedObj: CapturedImage = {
        buffer,
        source: "DOM",
        timestamp: Date.now(),
        detectedAt: elapsed,
        filePath: filepath,
        fileName: filename,
        width: meta.width,
        height: meta.height,
      };

      this.lastCapturedImage = capturedObj;

      if (this.onImageCallback) {
        this.onImageCallback(capturedObj);
      }
    } catch (e: any) {
      console.warn(`[InstantImage:${this.slotId}] handleImage error:`, e?.message);
    }
  }
}
