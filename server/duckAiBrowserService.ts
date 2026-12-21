import { Page } from "puppeteer";
import { DUCK_AI_URL } from "../src/types/novelToManga.ts";
import {
  duckAiProvider,
  type DuckPageId,
  type DuckPageSlotDto,
  type DuckAiStatus,
  type InternalDuckPageSlot,
  type GenerateDuckAiImageOptions,
  type GenerateDuckAiImageResult,
  type DuckAiImageExtractionAuditEntry,
} from "./duckAiProvider.ts";

export { DUCK_AI_URL };
export type {
  DuckPageId,
  DuckPageSlotDto,
  DuckAiStatus,
  InternalDuckPageSlot,
  GenerateDuckAiImageOptions,
  GenerateDuckAiImageResult,
  DuckAiImageExtractionAuditEntry,
};

/**
 * DuckAiBrowserService:
 * Unified facade synchronized with duckAiProvider for seamless 5-slot pool,
 * active slot state, and real Puppeteer Chromium session management.
 */
export class DuckAiBrowserService {
  private static instance: DuckAiBrowserService | null = null;
  public static readonly SITE_URL = DUCK_AI_URL;

  public static getInstance(): DuckAiBrowserService {
    if (!DuckAiBrowserService.instance) {
      DuckAiBrowserService.instance = new DuckAiBrowserService();
    }
    return DuckAiBrowserService.instance;
  }

  private constructor() {}

  public getSiteUrl(): string {
    return duckAiProvider.getSiteUrl();
  }

  public isDuckAiUrl(url: string): boolean {
    return duckAiProvider.isDuckAiUrl(url);
  }

  public getPagesStatus(): DuckPageSlotDto[] {
    return duckAiProvider.getPagesStatus();
  }

  public getActiveSlot(): InternalDuckPageSlot {
    return duckAiProvider.getActiveSlot();
  }

  public setActiveSlot(pageId: DuckPageId): void {
    duckAiProvider.setActiveSlot(pageId);
  }

  public async selectPage(pageId: DuckPageId): Promise<DuckAiStatus> {
    return duckAiProvider.selectPage(pageId);
  }

  public async ensurePageReady(
    slot: InternalDuckPageSlot,
    forceNavigate: boolean = false
  ): Promise<DuckAiStatus> {
    return duckAiProvider.ensurePageReady(slot, forceNavigate);
  }

  public async checkStatus(targetPage?: Page): Promise<DuckAiStatus> {
    return duckAiProvider.checkStatus(targetPage);
  }

  public async navigateToDuckAi(force: boolean = false): Promise<DuckAiStatus> {
    return duckAiProvider.navigateToDuckAi(force);
  }

  public async resetPageConversation(
    pageId?: DuckPageId
  ): Promise<{ success: boolean; message: string }> {
    return duckAiProvider.resetPageConversation(pageId);
  }

  public async reactivateSlot(pageId: DuckPageId): Promise<DuckPageSlotDto> {
    return duckAiProvider.reactivateSlot(pageId);
  }

  public async autoEnsureAllSlotsActive(): Promise<DuckPageSlotDto[]> {
    return duckAiProvider.autoEnsureAllSlotsActive();
  }

  public async startFreshConversation(
    pageId: DuckPageId,
    sceneId?: string
  ): Promise<{ success: boolean; conversationClean: boolean; message: string }> {
    const slot = duckAiProvider.getSlots().find((s) => s.id === pageId);
    if (!slot) return { success: false, conversationClean: false, message: `الجلسة غير موجودة: ${pageId}` };
    return duckAiProvider.startFreshConversation(slot, sceneId);
  }

  public async attachReferenceImageAtlas(
    page: Page,
    atlasPath: string
  ): Promise<{ success: boolean; attached: boolean; status: "ATTACHED" | "ATTACHED_TO_CHAT" | "FAILED" | "NOT_ATTACHED"; fileName?: string; error?: string }> {
    return duckAiProvider.attachReferenceImageAtlas(page, atlasPath);
  }

  public async generateImage(
    params: GenerateDuckAiImageOptions
  ): Promise<GenerateDuckAiImageResult> {
    return duckAiProvider.generateImage(params);
  }

  public async getAnomalyChallengeState(slotId: DuckPageId) {
    return duckAiProvider.getAnomalyChallengeState(slotId);
  }

  public async clickAnomalyTile(slotId: DuckPageId, tileIndex: number) {
    return duckAiProvider.clickAnomalyTile(slotId, tileIndex);
  }

  public async submitAnomalyChallenge(slotId: DuckPageId) {
    return duckAiProvider.submitAnomalyChallenge(slotId);
  }

  public async autoSolveDuckAiAnomalyChallenge(page: Page, slotId?: DuckPageId) {
    return duckAiProvider.autoSolveDuckAiAnomalyChallenge(page, slotId);
  }

  public async dismissDuckAiConsent(page: Page): Promise<boolean> {
    return duckAiProvider.dismissDuckAiConsent(page);
  }

  public async extractOriginalGeneratedImage(
    page: Page,
    slotName: string,
    initialImages: string[],
    timeoutMs: number = 65000,
    targetSlotId?: DuckPageId,
    generationId?: string
  ): Promise<Buffer> {
    return duckAiProvider.extractOriginalGeneratedImage(page, slotName, initialImages, timeoutMs, targetSlotId, generationId);
  }

  public getImageExtractionAuditLogs(): DuckAiImageExtractionAuditEntry[] {
    return duckAiProvider.getImageExtractionAuditLogs();
  }
}

export const duckAiBrowserService = DuckAiBrowserService.getInstance();
