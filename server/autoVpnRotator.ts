export class AutoVpnRotator {
  private isRunning = false;
  private interval: NodeJS.Timeout | null = null;
  private readonly ROTATION_MS = 60000;
  private slotsProvider: () => any[];
  private rotationCallback: (slot: any) => Promise<void>;

  constructor(slotsProvider: () => any[], rotationCallback: (slot: any) => Promise<void>) {
    this.slotsProvider = slotsProvider;
    this.rotationCallback = rotationCallback;
  }

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    console.log(`[AutoVpnRotator] STARTED — auto-rotation every 60s (fixed, no manual override)`);
    this.interval = setInterval(() => this.tick(), this.ROTATION_MS);
    if ((this.interval as any)?.unref) {
      (this.interval as any).unref();
    }
  }

  stop(): void {
    this.isRunning = false;
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    console.log(`[AutoVpnRotator] STOPPED`);
  }

  private async tick(): Promise<void> {
    if (!this.isRunning) return;
    for (const slot of this.slotsProvider()) {
      if (slot.isBusy || slot.taskId || slot.activeTaskId || slot.status === "GENERATING" || slot.status === "RUNNING") {
        console.log(`[AutoVpnRotator:${slot.id}] Skipped (busy: ${slot.taskId || slot.activeTaskId || slot.status})`);
        continue;
      }
      try {
        await this.rotationCallback(slot);
      } catch (e: any) {
        console.warn(`[AutoVpnRotator:${slot.id}] error:`, e?.message);
      }
    }
  }
}
