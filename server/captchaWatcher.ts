import { Page } from "puppeteer";
import { geminiCaptchaService } from "./geminiCaptchaService.ts";

export class CaptchaWatcher {
  private page: Page;
  private slotId: string;
  private isRunning = false;
  private interval: NodeJS.Timeout | null = null;
  private currentTask: Promise<void> | null = null;
  private consecutiveFailures = 0;
  private MAX_FAILURES = 5;

  constructor(page: Page, slotId: string) {
    this.page = page;
    this.slotId = slotId;
  }

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    console.log(`[CaptchaWatcher:${this.slotId}] STARTED - monitoring every 2s`);
    this.interval = setInterval(() => this.tick(), 2000);
  }

  stop(): void {
    this.isRunning = false;
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    console.log(`[CaptchaWatcher:${this.slotId}] STOPPED`);
  }

  private async tick(): Promise<void> {
    if (!this.isRunning) return;
    if (this.currentTask) return;
    if (this.page.isClosed()) {
      this.stop();
      return;
    }
    this.currentTask = this.detectAndSolve()
      .catch((e) => {
        console.warn(`[CaptchaWatcher:${this.slotId}] tick error:`, e?.message);
      })
      .finally(() => {
        this.currentTask = null;
      });
  }

  private async detectAndSolve(): Promise<void> {
    const state = await this.page
      .evaluate(() => {
        const modal = document.querySelector('[data-testid^="anomaly-modal"], div[role="dialog"]');
        const tiles = modal ? modal.querySelectorAll('[data-testid^="anomaly-modal-tile-"]') : [];
        const title = modal?.querySelector("h2, h1, p")?.textContent || "";
        return {
          hasChallenge: Boolean(modal && tiles.length > 0),
          tileCount: tiles.length,
          title: title.trim().slice(0, 100),
        };
      })
      .catch(() => ({ hasChallenge: false, tileCount: 0, title: "" }));

    if (!state.hasChallenge) {
      this.consecutiveFailures = 0;
      return;
    }

    console.log(`[CaptchaWatcher:${this.slotId}] CAPTCHA detected! (${state.tileCount} tiles)`);

    const screenshot = await this.page.screenshot({ type: "png" });
    const b64 = Buffer.from(screenshot as any).toString("base64");
    const solveRes = await geminiCaptchaService.solveCaptchaWithGemini({
      task: state.title.toLowerCase().includes("duck") ? "duck" : "unknown",
      image_data: [b64],
      grid: state.tileCount === 16 ? "4x4" : "3x3",
    });

    if (!solveRes.success || !Array.isArray(solveRes.data)) {
      this.consecutiveFailures++;
      console.warn(`[CaptchaWatcher:${this.slotId}] Gemini failed (${this.consecutiveFailures}/${this.MAX_FAILURES})`);
      if (this.consecutiveFailures >= this.MAX_FAILURES) this.stop();
      return;
    }

    const tiles = await this.page.$$('[data-testid^="anomaly-modal-tile-"]');
    for (let i = 0; i < solveRes.data.length && i < tiles.length; i++) {
      if (solveRes.data[i]) {
        const box = await tiles[i].boundingBox();
        if (box) {
          await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
          await new Promise((r) => setTimeout(r, 150));
        }
      }
    }

    await new Promise((r) => setTimeout(r, 500));
    const submitBtn = await this.page.$('button[type="button"]');
    if (submitBtn) {
      const box = await submitBtn.boundingBox();
      if (box) {
        await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        console.log(`[CaptchaWatcher:${this.slotId}] Submit clicked`);
      }
    }

    await new Promise((r) => setTimeout(r, 1500));
    const postState = await this.page
      .evaluate(() => {
        const modal = document.querySelector('[data-testid^="anomaly-modal"], div[role="dialog"]');
        return { hasChallenge: Boolean(modal) };
      })
      .catch(() => ({ hasChallenge: false }));

    if (postState.hasChallenge) {
      this.consecutiveFailures++;
      console.warn(`[CaptchaWatcher:${this.slotId}] Still visible (${this.consecutiveFailures}/${this.MAX_FAILURES})`);
    } else {
      this.consecutiveFailures = 0;
      console.log(`[CaptchaWatcher:${this.slotId}] ✓ CAPTCHA solved. Continuing.`);
    }
  }
}
