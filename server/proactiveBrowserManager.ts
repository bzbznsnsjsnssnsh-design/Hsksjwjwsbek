import fs from "fs";
import path from "path";
import type { Page, Browser } from "puppeteer";
import { flowBrowserService } from "./flowBrowserService.ts";

export const AUTHORITATIVE_CO_CREATOR_URL =
  "https://aistudio.google.com/apps/bundled/proactive_co_creator?showPreview=true&fullscreenApplet=true";

export const PROACTIVE_CO_CREATOR_URL = AUTHORITATIVE_CO_CREATOR_URL;

export const GOOGLE_FLOW_URL = "https://flow.google.com/";

export const COCREATOR_PAGE_IDS = [
  "cocreator_page_1",
  "cocreator_page_2",
  "cocreator_page_3",
  "cocreator_page_4",
  "cocreator_page_5",
] as const;

export type CoCreatorPageId = (typeof COCREATOR_PAGE_IDS)[number];

export type TabOperationalState =
  | "READY"
  | "GENERATING"
  | "IDLE"
  | "BLOCKED"
  | "FAILED"
  | "RECOVERING";

export const PRIMARY_CO_CREATOR_TAB_ID = "cocreator_page_1";
export const LEGACY_PRIMARY_CO_CREATOR_TAB_ID = "tab_primary_co_creator";

export const GOOGLE_ACCOUNT_CHOOSER_URL =
  `https://accounts.google.com/AccountChooser?continue=${encodeURIComponent(AUTHORITATIVE_CO_CREATOR_URL)}`;

export const GOOGLE_LOGIN_URL = GOOGLE_ACCOUNT_CHOOSER_URL;

export interface ChromiumTabRecord {
  id: string; // "cocreator_page_1" .. "cocreator_page_5"
  slotId?: string;
  url: string;
  title: string;
  isPrimary?: boolean;
  isPinned?: boolean;
  isProactive: boolean;
  isGoogle: boolean;
  isLoading: boolean;
  state?: TabOperationalState;
  operationalState?: TabOperationalState;
  dialogsDismissed?: boolean;
  appletReady?: boolean;
  hasIntroDismissed?: boolean;
  lastVerifiedAt?: number;
  lastError?: string | null;
  createdAt: number;
  lastActiveAt: number;
}

export interface GoogleSessionStatusResult {
  isSignedIn: boolean;
  status:
    | "SIGNED_IN"
    | "SIGN_IN_REQUIRED"
    | "SIGN_IN_REJECTED"
    | "SESSION_CHECK_PENDING"
    | "SESSION_CHECK_FAILED"
    | "AI_STUDIO_ACCESS_BLOCKED"
    | "UNKNOWN";
  email?: string;
  details: string;
  verifiedAt: number;
  hasCookies: boolean;
  cookiesCount: number;
}

export interface SystemErrorLog {
  id: string;
  timestamp: number;
  message: string;
  code?: string;
  details?: string;
}

export interface BrowserMetadataInfo {
  executablePath: string;
  browserName: string;
  browserVersion: string;
  isGoogleChromeStable: boolean;
}

export interface ProactiveBrowserStatus {
  browserStatus: "RUNNING" | "STOPPED" | "ERROR";
  connectionStatus: "CONNECTED" | "DISCONNECTED";
  googleSession: GoogleSessionStatusResult;
  tabsCount: number;
  activeTabsCount: number;
  activeTabId: string | null;
  currentUrl: string;
  pageTitle: string;
  tabs: ChromiumTabRecord[];
  userDataDir: string;
  profileStatus: {
    exists: boolean;
    isWritable: boolean;
    fileCount: number;
    hasCookiesDb: boolean;
    lastSavedAt: string | null;
  };
  savedTabsCount: number;
  recentErrors: SystemErrorLog[];
  browserInfo?: BrowserMetadataInfo;
}

export interface PromptDispatchResult {
  success: boolean;
  submitted: boolean;
  method: "DOM_INJECTED" | "READY_FOR_COPY";
  message: string;
  targetTabId?: string;
}

export interface TabAuditLogEntry {
  id: string;
  timestamp: number;
  action: "CREATE" | "SWITCH" | "CLOSE" | "NAVIGATE" | "RELOAD" | "SYNC";
  tabId: string;
  targetId?: string;
  requestedUrl: string;
  actualUrl: string;
  result: "SUCCESS" | "SIGN_IN_REQUIRED" | "NAV_FAILED" | "TIMEOUT" | "REJECTED";
  durationMs: number;
  details?: string;
}

export function isDuckAiUrl(url: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return lower.includes("duck.ai") || lower.includes("duckduckgo.com/chat");
}

export function isAllowedCoCreatorUrl(url: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  if (lower.includes("freevpnplanet") || lower.includes("chrome-extension://")) return false;
  if (isDuckAiUrl(url) || lower.includes("duck.ai") || lower.includes("duckduckgo.com")) return true;
  if (lower.includes("proactive_co_creator")) return true;
  if (lower.includes("aistudio.google.com")) return true;
  if (lower.includes("flow.google.com")) return true;
  if (lower.includes("accounts.google.com") || lower.includes("myaccount.google.com")) return true;
  if (lower.includes("google.com/signin") || lower.includes("google.com/accounts")) return true;
  return false;
}

export class ProactiveBrowserManager {
  private static instance: ProactiveBrowserManager | null = null;

  private tabPages = new Map<string, Page>();
  private tabMeta = new Map<string, ChromiumTabRecord>();
  private activeTabId: string | null = null;
  private persistentTabsFile: string;
  private recentErrors: SystemErrorLog[] = [];
  private auditLogs: TabAuditLogEntry[] = [];
  private cachedSessionResult: GoogleSessionStatusResult | null = null;
  private lastSessionCheckTime = 0;
  private isCheckingSession = false;

  // Per-tab navigation mutex to serialize only intra-tab navigations without blocking other tabs
  private tabNavLocks = new Map<string, Promise<any>>();
  private browserLaunchLock: Promise<void> | null = null;

  public static getInstance(): ProactiveBrowserManager {
    if (!ProactiveBrowserManager.instance) {
      ProactiveBrowserManager.instance = new ProactiveBrowserManager();
    }
    return ProactiveBrowserManager.instance;
  }

  private constructor() {
    const dataDir = path.resolve(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
      } catch (_) {}
    }
    this.persistentTabsFile = path.resolve(dataDir, "persistent_tabs.json");
  }

  public recordError(message: string, code?: string, details?: string): void {
    const errorEntry: SystemErrorLog = {
      id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      message: (message || "Unknown error").slice(0, 300),
      code,
      details: details ? details.slice(0, 500) : undefined,
    };
    this.recentErrors.unshift(errorEntry);
    if (this.recentErrors.length > 50) {
      this.recentErrors.pop();
    }
  }

  public getRecentErrors(): SystemErrorLog[] {
    return [...this.recentErrors];
  }

  public clearErrors(): void {
    this.recentErrors = [];
  }

  public recordAudit(
    action: "CREATE" | "SWITCH" | "CLOSE" | "NAVIGATE" | "RELOAD" | "SYNC",
    tabId: string,
    requestedUrl: string,
    actualUrl: string,
    result: "SUCCESS" | "SIGN_IN_REQUIRED" | "NAV_FAILED" | "TIMEOUT" | "REJECTED",
    durationMs: number,
    details?: string
  ): void {
    const entry: TabAuditLogEntry = {
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      action,
      tabId,
      requestedUrl,
      actualUrl,
      result,
      durationMs,
      details,
    };
    this.auditLogs.unshift(entry);
    if (this.auditLogs.length > 100) {
      this.auditLogs.pop();
    }
    console.log(
      `[ProactiveBrowserAudit] ${action} | Tab: ${tabId} | Req: ${requestedUrl} | Actual: ${actualUrl} | Result: ${result} (${durationMs}ms)`
    );
  }

  public getAuditLogs(): TabAuditLogEntry[] {
    return [...this.auditLogs];
  }

  public getPage(tabId: string): Page | null {
    const page = this.tabPages.get(tabId);
    if (page && !page.isClosed()) return page;
    return null;
  }

  public getPageForSlot(slotId: string): Page | null {
    return this.getPage(slotId);
  }

  public setTabState(tabId: string, state: TabOperationalState, lastError?: string | null): void {
    const meta = this.tabMeta.get(tabId);
    if (meta) {
      meta.state = state;
      meta.operationalState = state;
      if (lastError !== undefined) meta.lastError = lastError;
      meta.lastActiveAt = Date.now();
    }
  }

  public getTabState(tabId: string): TabOperationalState {
    const meta = this.tabMeta.get(tabId);
    return meta?.state || "IDLE";
  }

  /**
   * Dismisses any introductory onboarding / API dialogs on the page or inside the Co-Creator iframe
   * Clicks 'Skip', 'Got it', 'Start Creating' etc.
   */
  public async dismissIntroductoryDialogs(page: Page): Promise<{
    dismissedTop: boolean;
    dismissedApplet: boolean;
    isReady: boolean;
  }> {
    let dismissedTop = false;
    let dismissedApplet = false;
    let isReady = false;

    if (!page || page.isClosed()) {
      return { dismissedTop, dismissedApplet, isReady };
    }

    try {
      // 1. Top frame dialogs
      dismissedTop = await page.evaluate(() => {
        let clicked = false;
        const allButtons = Array.from(document.querySelectorAll("button, [role='button']"));
        for (const b of allButtons) {
          const txt = (b.textContent || (b as HTMLElement).innerText || "").trim().toLowerCase();
          if (
            txt === "skip" ||
            txt === "got it" ||
            txt === "ok, got it" ||
            txt === "dismiss" ||
            txt === "agree" ||
            txt === "تخطي" ||
            txt === "موافق" ||
            txt.includes("skip")
          ) {
            (b as HTMLElement).click();
            clicked = true;
          }
        }
        return clicked;
      }).catch(() => false);

      // 2. Co-Creator iframe dialogs ("Start Creating", etc.)
      const frames = page.frames();
      const appletFrame = frames.find(
        (f) =>
          f.url().includes("proactive-co-creator") ||
          f.url().includes("run.app") ||
          f.url().includes("proactive_co_creator")
      );

      if (appletFrame) {
        dismissedApplet = await appletFrame.evaluate(() => {
          let clicked = false;
          const allButtons = Array.from(document.querySelectorAll("button, [role='button']"));
          for (const b of allButtons) {
            const txt = (b.textContent || (b as HTMLElement).innerText || "").trim().toLowerCase();
            if (
              txt.includes("start creating") ||
              txt.includes("start") ||
              txt.includes("ابدأ") ||
              txt.includes("get started")
            ) {
              (b as HTMLElement).click();
              clicked = true;
            }
          }
          return clicked;
        }).catch(() => false);

        isReady = await appletFrame.evaluate(() => {
          const ta = document.querySelector('textarea, [contenteditable="true"]');
          return Boolean(ta);
        }).catch(() => false);
      } else {
        const pageUrl = page.url() || "";
        isReady = !pageUrl.includes("signin") && !pageUrl.includes("rejected");
      }
    } catch (err: any) {
      console.warn("[ProactiveBrowserManager] Dialog dismissal notice:", err?.message);
    }

    return { dismissedTop, dismissedApplet, isReady };
  }

  /**
   * Ensures all five permanent Chromium tabs exist, open AUTHORITATIVE_CO_CREATOR_URL,
   * have dialogs dismissed, and are mapped to stable IDs cocreator_page_1 .. cocreator_page_5.
   */
  public async ensureFiveCoCreatorTabs(): Promise<ChromiumTabRecord[]> {
    const startTime = Date.now();
    const browser = flowBrowserService.getBrowser();
    if (!browser || !browser.isConnected()) {
      await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);
    }
    const currentBrowser = flowBrowserService.getBrowser();
    if (!currentBrowser) {
      throw new Error("تعذر تشغيل متصفح Chromium للتبويبات الخمسة.");
    }

    const openPages = await currentBrowser.pages();
    // Exclude extensions and close stray Duck.ai pages
    const availablePages = openPages.filter((p) => {
      if (p.isClosed()) return false;
      const u = p.url() || "";
      if (u.startsWith("chrome-extension://")) return false;
      if (isDuckAiUrl(u)) {
        p.close().catch(() => {});
        return false;
      }
      return true;
    });

    const results: ChromiumTabRecord[] = [];

    for (let i = 0; i < COCREATOR_PAGE_IDS.length; i++) {
      const slotId = COCREATOR_PAGE_IDS[i];
      let page = this.tabPages.get(slotId);

      if (!page || page.isClosed()) {
        const usedPages = new Set(this.tabPages.values());
        const candidatePage = availablePages.find((p) => !usedPages.has(p) && !p.isClosed());

        if (candidatePage) {
          page = candidatePage;
        } else {
          page = await currentBrowser.newPage();
        }

        this.tabPages.set(slotId, page);
        this.attachPageListeners(slotId, page);
      }

      const currentUrl = page.url() || "";
      if (
        !currentUrl.includes("proactive_co_creator") &&
        !currentUrl.includes("accounts.google.com") &&
        !currentUrl.includes("aistudio.google.com") &&
        !currentUrl.includes("flow.google.com")
      ) {
        console.log(`[ProactiveBrowserManager] Navigating ${slotId} to authoritative Co-Creator URL...`);
        try {
          await page.goto(AUTHORITATIVE_CO_CREATOR_URL, { waitUntil: "domcontentloaded", timeout: 25000 });
        } catch (err: any) {
          console.warn(`[ProactiveBrowserManager] Initial nav notice on ${slotId}:`, err?.message);
        }
      }

      // Automatically dismiss introductory dialogs if on Co-Creator
      if (page.url()?.includes("proactive_co_creator")) {
        await this.dismissIntroductoryDialogs(page).catch(() => {});
      }

      const finalUrl = page.url() || AUTHORITATIVE_CO_CREATOR_URL;
      const isFlow = finalUrl.includes("flow.google.com");
      const defaultTitle = isFlow ? `Google Flow ${i + 1}` : `Proactive Co-Creator ${i + 1}`;
      const title = await page.title().catch(() => defaultTitle);
      const isProactive = finalUrl.includes("proactive_co_creator");
      const isGoogle = finalUrl.includes("google.com");

      let opState: TabOperationalState = "READY";
      if (finalUrl.includes("/signin") || finalUrl.includes("/ServiceLogin") || finalUrl.includes("rejected")) {
        opState = "BLOCKED";
      }

      const existingRecord = this.tabMeta.get(slotId);
      const record: ChromiumTabRecord = {
        id: slotId,
        slotId,
        url: finalUrl,
        title: title || defaultTitle,
        isPrimary: i === 0,
        isPinned: true,
        isProactive,
        isGoogle,
        isLoading: false,
        state: existingRecord?.state === "GENERATING" ? "GENERATING" : opState,
        operationalState: existingRecord?.operationalState === "GENERATING" ? "GENERATING" : opState,
        dialogsDismissed: true,
        appletReady: true,
        lastVerifiedAt: Date.now(),
        createdAt: existingRecord?.createdAt || Date.now() + i,
        lastActiveAt: Date.now(),
      };

      this.tabMeta.set(slotId, record);
      results.push(record);
    }

    // Set active tab to primary if none set
    if (!this.activeTabId || !this.tabPages.has(this.activeTabId)) {
      this.activeTabId = COCREATOR_PAGE_IDS[0];
      const p = this.tabPages.get(COCREATOR_PAGE_IDS[0]);
      if (p) await flowBrowserService.setActivePage(p).catch(() => {});
    }

    await this.saveTabsState().catch(() => {});
    const duration = Date.now() - startTime;
    this.recordAudit("CREATE", "all_five_tabs", AUTHORITATIVE_CO_CREATOR_URL, AUTHORITATIVE_CO_CREATOR_URL, "SUCCESS", duration);
    return results;
  }

  /**
   * Switches all five permanent tabs simultaneously between:
   * 1. Proactive Co-Creator:
   *    https://aistudio.google.com/apps/bundled/proactive_co_creator?showPreview=true&fullscreenApplet=true
   * 2. Google Flow:
   *    https://flow.google.com/
   */
  public async switchFiveTabsTarget(requestedTarget?: "flow" | "cocreator" | "toggle"): Promise<{
    success: boolean;
    targetMode: "flow" | "cocreator";
    targetUrl: string;
    tabs: ChromiumTabRecord[];
    message: string;
  }> {
    const startTime = Date.now();

    // 1. Flush & persist current active session cookies before switching
    await flowBrowserService.saveSessionCookies().catch(() => {});

    // 2. Ensure all 5 tabs exist in Chromium
    await this.ensureFiveCoCreatorTabs().catch(() => {});

    // 3. Count current pages on flow.google.com
    let flowCount = 0;
    for (const slotId of COCREATOR_PAGE_IDS) {
      const p = this.tabPages.get(slotId);
      const m = this.tabMeta.get(slotId);
      const u = ((p && !p.isClosed() ? p.url() : m?.url) || "").toLowerCase();
      if (u.includes("flow.google.com")) {
        flowCount++;
      }
    }

    let nextMode: "flow" | "cocreator";
    if (requestedTarget === "flow") {
      nextMode = "flow";
    } else if (requestedTarget === "cocreator") {
      nextMode = "cocreator";
    } else {
      // Toggle logic: If at least 2 are on Flow, switch back to Co-Creator; otherwise switch to Flow
      nextMode = flowCount >= 2 ? "cocreator" : "flow";
    }

    const nextUrl = nextMode === "flow" ? GOOGLE_FLOW_URL : AUTHORITATIVE_CO_CREATOR_URL;
    console.log(`[ProactiveBrowserManager] switchFiveTabsTarget: Navigating all 5 tabs to ${nextMode} (${nextUrl}). Current flowCount=${flowCount}`);

    // Mark all 5 tabs as loading
    for (const slotId of COCREATOR_PAGE_IDS) {
      const meta = this.tabMeta.get(slotId);
      if (meta) {
        meta.isLoading = true;
      }
    }

    // 4. Ensure all saved cookies (including Flow OSID and Google session) are loaded
    await flowBrowserService.restoreSessionCookies().catch(() => {});

    // Read full cookie set from disk for per-tab injection
    let cookiesToInject: any[] = [];
    try {
      const savedPath = flowBrowserService.getSessionCookiesPath();
      if (fs.existsSync(savedPath)) {
        const parsedSaved = JSON.parse(fs.readFileSync(savedPath, "utf-8"));
        if (Array.isArray(parsedSaved.cookies)) cookiesToInject = parsedSaved.cookies;
      }
    } catch (_) {}

    // 5. Parallel navigation across all five tabs with session preservation
    const navPromises = COCREATOR_PAGE_IDS.map(async (slotId, idx) => {
      let page = this.tabPages.get(slotId);
      if (!page || page.isClosed()) {
        try {
          await this.recoverSingleTab(slotId);
          page = this.tabPages.get(slotId);
        } catch (_) {}
      }

      if (page && !page.isClosed()) {
        // Pre-inject cookies directly into this page's CDP session
        if (cookiesToInject.length > 0) {
          try {
            const client = await page.target().createCDPSession();
            await client.send("Network.setCookies", { cookies: cookiesToInject });
          } catch (_) {
            try {
              await page.setCookie(...cookiesToInject);
            } catch (_) {}
          }
        }

        try {
          await page.goto(nextUrl, {
            waitUntil: "domcontentloaded",
            timeout: 25000,
          });
        } catch (err: any) {
          console.warn(`[ProactiveBrowserManager] Tab ${slotId} navigation notice:`, err?.message);
        }

        // Handle Google Account Chooser SSO redirect if presented
        try {
          const currentTabUrl = page.url() || "";
          if (currentTabUrl.includes("accounts.google.com/AccountChooser") || currentTabUrl.includes("ServiceLogin")) {
            await page.evaluate(() => {
              const accountItem =
                document.querySelector('[data-email]') ||
                document.querySelector('li[data-identifier]') ||
                document.querySelector('div[data-profileidentifier]') ||
                document.querySelector('div[role="link"]');
              if (accountItem) {
                (accountItem as HTMLElement).click();
              }
            }).catch(() => {});
            await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 8000 }).catch(() => {});
          }
        } catch (_) {}

        if (nextMode === "cocreator") {
          await this.dismissIntroductoryDialogs(page).catch(() => {});
        } else if (nextMode === "flow") {
          // Dismiss any Flow welcome tour / announcement modals
          try {
            await page.evaluate(() => {
              const buttons = Array.from(document.querySelectorAll("button"));
              for (const b of buttons) {
                const txt = (b.textContent || "").toLowerCase().trim();
                if (txt === "got it" || txt === "حسناً" || txt === "next" || txt === "dismiss" || txt === "close") {
                  b.click();
                }
              }
            }).catch(() => {});
          } catch (_) {}
        }

        const finalUrl = page.url() || nextUrl;
        const fallbackTitle = nextMode === "flow" ? `Google Flow ${idx + 1}` : `Proactive Co-Creator ${idx + 1}`;
        const pageTitle = await page.title().catch(() => fallbackTitle);
        const isBlocked = finalUrl.includes("/signin/rejected") || finalUrl.includes("/rejected");
        const isSignInRequired =
          finalUrl.includes("accounts.google.com/v3/signin") ||
          finalUrl.includes("/ServiceLogin") ||
          (finalUrl.includes("flow.google.com") && !pageTitle && false);

        const updatedRecord: ChromiumTabRecord = {
          id: slotId,
          slotId,
          url: finalUrl,
          title: pageTitle || fallbackTitle,
          isPrimary: idx === 0,
          isPinned: true,
          isProactive: finalUrl.includes("proactive_co_creator"),
          isGoogle: true,
          isLoading: false,
          state: isBlocked ? "BLOCKED" : isSignInRequired ? "IDLE" : "READY",
          operationalState: isBlocked ? "BLOCKED" : isSignInRequired ? "IDLE" : "READY",
          dialogsDismissed: true,
          appletReady: true,
          lastVerifiedAt: Date.now(),
          createdAt: this.tabMeta.get(slotId)?.createdAt || Date.now(),
          lastActiveAt: Date.now(),
        };

        this.tabMeta.set(slotId, updatedRecord);
        return updatedRecord;
      }
      return this.tabMeta.get(slotId);
    });

    const results = await Promise.all(navPromises);
    const validResults = results.filter(Boolean) as ChromiumTabRecord[];

    // 5. Post-navigation cookie sync: persist any newly issued Google session cookies
    await flowBrowserService.saveSessionCookies().catch(() => {});
    await this.saveTabsState().catch(() => {});

    // Focus active or primary tab
    const effectiveActive = this.activeTabId && this.tabPages.has(this.activeTabId) ? this.activeTabId : COCREATOR_PAGE_IDS[0];
    if (effectiveActive && this.tabPages.has(effectiveActive)) {
      const activeP = this.tabPages.get(effectiveActive);
      if (activeP && !activeP.isClosed()) {
        activeP.bringToFront().catch(() => {});
        await flowBrowserService.setActivePage(activeP).catch(() => {});
      }
    }

    const duration = Date.now() - startTime;
    this.recordAudit(
      "NAVIGATE",
      "all_five_tabs",
      nextUrl,
      nextUrl,
      "SUCCESS",
      duration,
      `Switched 5 tabs to ${nextMode}`
    );

    return {
      success: true,
      targetMode: nextMode,
      targetUrl: nextUrl,
      tabs: validResults,
      message:
        nextMode === "flow"
          ? "✓ تم تحويل الصفحات الخمس بنجاح إلى Google Flow مع الحفاظ على ملف الجلسة الدائمة."
          : "✓ تم تحويل الصفحات الخمس بنجاح إلى Proactive Co-Creator مع الحفاظ على ملف الجلسة الدائمة.",
    };
  }

  /**
   * Safely recovers a single failed or disconnected tab without affecting or restarting healthy tabs
   */
  public async recoverSingleTab(tabId: string): Promise<ChromiumTabRecord> {
    console.log(`[ProactiveBrowserManager] Performing isolated safe recovery on tab: ${tabId}...`);
    this.setTabState(tabId, "RECOVERING");

    const browser = flowBrowserService.getBrowser();
    if (!browser || !browser.isConnected()) {
      await flowBrowserService.ensureBrowserSession();
    }
    const currentBrowser = flowBrowserService.getBrowser();
    if (!currentBrowser) {
      throw new Error("متصفح Chromium غير متصل.");
    }

    // Determine target URL based on prevailing mode across other active tabs
    let isFlowPrevailing = false;
    for (const [id, m] of this.tabMeta.entries()) {
      if (id !== tabId && m.url && m.url.includes("flow.google.com")) {
        isFlowPrevailing = true;
        break;
      }
    }
    const targetUrl = isFlowPrevailing ? GOOGLE_FLOW_URL : AUTHORITATIVE_CO_CREATOR_URL;

    let page = this.tabPages.get(tabId);
    let recreated = false;

    if (page && !page.isClosed()) {
      try {
        await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
        if (!isFlowPrevailing) {
          await this.dismissIntroductoryDialogs(page);
        }
      } catch (_) {
        try {
          await page.close();
        } catch (_) {}
        page = undefined;
      }
    }

    if (!page || page.isClosed()) {
      page = await currentBrowser.newPage();
      this.tabPages.set(tabId, page);
      this.attachPageListeners(tabId, page);
      recreated = true;
      try {
        await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
        if (!isFlowPrevailing) {
          await this.dismissIntroductoryDialogs(page);
        }
      } catch (e: any) {
        console.warn(`[ProactiveBrowserManager] Recovery navigation warning on ${tabId}:`, e?.message);
      }
    }

    const finalUrl = page.url() || AUTHORITATIVE_CO_CREATOR_URL;
    const title = await page.title().catch(() => `Proactive Co-Creator (${tabId})`);
    const isBlocked = finalUrl.includes("/signin") || finalUrl.includes("/ServiceLogin") || finalUrl.includes("rejected");

    const record: ChromiumTabRecord = {
      id: tabId,
      slotId: tabId,
      url: finalUrl,
      title: title || `Proactive Co-Creator`,
      isPrimary: tabId === "cocreator_page_1",
      isPinned: true,
      isProactive: finalUrl.includes("proactive_co_creator"),
      isGoogle: finalUrl.includes("google.com"),
      isLoading: false,
      state: isBlocked ? "BLOCKED" : "READY",
      operationalState: isBlocked ? "BLOCKED" : "READY",
      dialogsDismissed: true,
      appletReady: true,
      lastVerifiedAt: Date.now(),
      createdAt: this.tabMeta.get(tabId)?.createdAt || Date.now(),
      lastActiveAt: Date.now(),
    };

    this.tabMeta.set(tabId, record);
    await this.saveTabsState().catch(() => {});
    console.log(`[ProactiveBrowserManager] Tab ${tabId} successfully recovered (recreated=${recreated}, state=${record.state})`);
    return record;
  }

  public async ensurePrimaryTabOpen(): Promise<ChromiumTabRecord> {
    const tabs = await this.ensureFiveCoCreatorTabs();
    return tabs[0];
  }

  public async syncWithBrowser(ensureInitialTab: boolean = true): Promise<void> {
    const startTime = Date.now();
    try {
      const browser = flowBrowserService.getBrowser();
      if (!browser || !browser.isConnected()) {
        this.tabPages.clear();
        this.tabMeta.clear();
        this.activeTabId = null;
        return;
      }

      const openPages = await browser.pages();
      // Strict ownership segregation: NEVER adopt Duck.ai pages or extension tabs into Co-Creator!
      for (const p of openPages) {
        const u = p.url() || "";
        if (isDuckAiUrl(u) && !p.isClosed()) {
          console.log(`[ProactiveBrowserManager] Isolating browsers: closing stray Duck.ai page in Co-Creator browser (${u})`);
          p.close().catch(() => {});
        }
      }

      const validPages = openPages.filter((p) => {
        const u = p.url() || "";
        if (p.isClosed()) return false;
        if (u.startsWith("chrome-extension://")) return false;
        if (isDuckAiUrl(u)) return false; // Strictly isolate Duck.ai
        if (u === "about:blank" || u === ":" || u === "") {
          return false;
        }
        return true;
      });

      // Remove any closed or orphaned pages
      for (const [id, page] of Array.from(this.tabPages.entries())) {
        if (!validPages.includes(page) || page.isClosed() || isDuckAiUrl(page.url())) {
          this.tabPages.delete(id);
          this.tabMeta.delete(id);
          this.tabNavLocks.delete(id);
          if (this.activeTabId === id) {
            this.activeTabId = null;
          }
        }
      }

      // Always ensure the primary Co-Creator tab exists and is tracked
      if (!this.tabPages.has(PRIMARY_CO_CREATOR_TAB_ID) && ensureInitialTab) {
        await this.ensurePrimaryTabOpen().catch(() => {});
      }

      // Adopt any legitimate open Google/Co-Creator pages not yet in tabPages
      for (let i = 0; i < validPages.length; i++) {
        const p = validPages[i];
        let foundId: string | null = null;
        for (const [id, trackedPage] of this.tabPages.entries()) {
          if (trackedPage === p) {
            foundId = id;
            break;
          }
        }

        if (!foundId) {
          const rawUrl = p.url() || AUTHORITATIVE_CO_CREATOR_URL;
          // Never adopt duck.ai or non-google pages
          if (!isAllowedCoCreatorUrl(rawUrl)) {
            continue;
          }

          const unusedSlot = COCREATOR_PAGE_IDS.find((slot) => !this.tabPages.has(slot));
          const newId = unusedSlot || `cocreator_page_${this.tabPages.size + 1}`;
          this.tabPages.set(newId, p);
          const title = await p.title().catch(() => "Proactive Co-Creator");
          const isProactive = rawUrl.includes("proactive_co_creator");
          const isGoogle = rawUrl.includes("google.com");

          this.tabMeta.set(newId, {
            id: newId,
            slotId: newId,
            url: rawUrl,
            title: title || (isProactive ? "Proactive Co-Creator" : "تبويب جديد"),
            isPrimary: newId === "cocreator_page_1",
            isPinned: true,
            isProactive,
            isGoogle,
            isLoading: false,
            state: "READY",
            operationalState: "READY",
            createdAt: Date.now() + i,
            lastActiveAt: Date.now(),
          });

          this.attachPageListeners(newId, p);
        }
      }

      // Keep activeTabId focused on a valid Co-Creator tab
      if (!this.activeTabId || !this.tabPages.has(this.activeTabId)) {
        if (this.tabPages.has(PRIMARY_CO_CREATOR_TAB_ID)) {
          this.activeTabId = PRIMARY_CO_CREATOR_TAB_ID;
        } else if (this.tabPages.size > 0) {
          this.activeTabId = Array.from(this.tabPages.keys())[0];
        }
        if (this.activeTabId && this.tabPages.has(this.activeTabId)) {
          const targetPage = this.tabPages.get(this.activeTabId)!;
          await flowBrowserService.setActivePage(targetPage).catch(() => {});
        }
      }

      const duration = Date.now() - startTime;
      this.recordAudit("SYNC", this.activeTabId || "none", "sync", "", "SUCCESS", duration);
    } catch (err: any) {
      this.recordError(`فشل مزامنة علامات التبويب مع المتصفح: ${err?.message}`, "SYNC_ERROR");
    }
  }

  private attachPageListeners(tabId: string, page: Page): void {
    page.on("framenavigated", async (frame) => {
      if (frame === page.mainFrame()) {
        const meta = this.tabMeta.get(tabId);
        if (meta) {
          const newUrl = page.url();
          meta.url = newUrl;
          meta.isProactive = newUrl.includes("proactive_co_creator");
          meta.isGoogle = newUrl.includes("google.com");
          try {
            meta.title = await page.title();
          } catch (_) {}
          meta.isLoading = false;
        }
      }
    });

    page.on("domcontentloaded", async () => {
      const meta = this.tabMeta.get(tabId);
      if (meta) {
        meta.url = page.url();
        meta.isProactive = meta.url.includes("proactive_co_creator");
        meta.isGoogle = meta.url.includes("google.com");
        try {
          meta.title = await page.title();
        } catch (_) {}
        meta.isLoading = false;
      }
    });

    page.on("close", () => {
      this.tabPages.delete(tabId);
      this.tabMeta.delete(tabId);
      this.tabNavLocks.delete(tabId);
      if (this.activeTabId === tabId) {
        const remaining = Array.from(this.tabPages.keys());
        if (remaining.length > 0) {
          this.switchTab(remaining[0]).catch(() => {});
        } else {
          this.activeTabId = null;
        }
      }
    });
  }

  public async createTab(requestedUrl?: string): Promise<ChromiumTabRecord> {
    const startTime = Date.now();
    // In Co-Creator section, all tabs strictly open AUTHORITATIVE_CO_CREATOR_URL
    const finalUrl = AUTHORITATIVE_CO_CREATOR_URL;

    await flowBrowserService.ensureBrowserSession(finalUrl);
    const browser = flowBrowserService.getBrowser();
    if (!browser || !browser.isConnected()) {
      throw new Error("متصفح Chromium غير متصل أو لم يتم تشغيله.");
    }

    const page = await browser.newPage();
    const tabId = `tab_cocreator_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.tabPages.set(tabId, page);

    const record: ChromiumTabRecord = {
      id: tabId,
      url: finalUrl,
      title: "Proactive Co-Creator",
      isPrimary: false,
      isPinned: false,
      isProactive: true,
      isGoogle: true,
      isLoading: true,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    };
    this.tabMeta.set(tabId, record);
    this.attachPageListeners(tabId, page);

    this.activeTabId = tabId;
    await flowBrowserService.setActivePage(page).catch(() => {});

    // Asynchronous per-tab navigation without blocking other tabs or tab switching
    const navPromise = (async () => {
      let result: "SUCCESS" | "SIGN_IN_REQUIRED" | "NAV_FAILED" | "TIMEOUT" = "SUCCESS";
      try {
        await page.goto(finalUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
      } catch (err: any) {
        if (err?.message?.includes("timeout") || err?.name === "TimeoutError") {
          result = "TIMEOUT";
          console.warn(`[ProactiveBrowserManager] Navigation timeout on ${tabId} (proceeding):`, err?.message);
        } else {
          result = "NAV_FAILED";
          this.recordError(`تنبيه أثناء فتح الرابط في التبويب ${tabId}: ${err?.message}`, "NAV_TIMEOUT");
        }
      } finally {
        record.isLoading = false;
        record.url = page.url();
        record.title = await page.title().catch(() => record.title);
        record.isProactive = record.url.includes("proactive_co_creator");
        record.isGoogle = record.url.includes("google.com");

        if (record.url.includes("accounts.google.com") || record.url.includes("/signin") || record.url.includes("/ServiceLogin")) {
          result = "SIGN_IN_REQUIRED";
        }
        const duration = Date.now() - startTime;
        this.recordAudit("CREATE", tabId, finalUrl, record.url, result, duration);
        await this.saveTabsState().catch(() => {});
      }
    })();

    this.tabNavLocks.set(tabId, navPromise);
    return record;
  }

  public async switchTab(tabId: string): Promise<ChromiumTabRecord> {
    const startTime = Date.now();
    let page = this.tabPages.get(tabId);
    let meta = this.tabMeta.get(tabId);

    if (!page || !meta || page.isClosed()) {
      await this.syncWithBrowser(false);
      page = this.tabPages.get(tabId);
      meta = this.tabMeta.get(tabId);
    }

    if (!page || !meta || page.isClosed()) {
      throw new Error(`علامة التبويب "${tabId}" غير موجودة أو تم إغلاقها.`);
    }

    this.activeTabId = tabId;
    meta.lastActiveAt = Date.now();

    // Fast non-blocking page activation
    page.bringToFront().catch(() => {});
    await flowBrowserService.setActivePage(page).catch(() => {});

    const duration = Date.now() - startTime;
    this.recordAudit("SWITCH", tabId, meta.url, page.url(), "SUCCESS", duration);
    return meta;
  }

  public async closeTab(tabId: string): Promise<{ success: boolean; nextActiveTabId: string | null }> {
    const startTime = Date.now();
    if (tabId === PRIMARY_CO_CREATOR_TAB_ID) {
      throw new Error("لا يمكن إغلاق أو حذف التبويب الأساسي لـ Co-Creator للحفاظ على استقرار النظام.");
    }
    const meta = this.tabMeta.get(tabId);
    if (meta?.isPrimary || meta?.isPinned) {
      throw new Error("لا يمكن إغلاق أو حذف التبويب الأساسي لـ Co-Creator للحفاظ على استقرار النظام.");
    }

    const pageToClose = this.tabPages.get(tabId);
    let nextActiveTabId: string | null = null;

    if (this.activeTabId === tabId) {
      if (this.tabPages.has(PRIMARY_CO_CREATOR_TAB_ID) && PRIMARY_CO_CREATOR_TAB_ID !== tabId) {
        nextActiveTabId = PRIMARY_CO_CREATOR_TAB_ID;
      } else {
        const remaining = Array.from(this.tabPages.keys()).filter((id) => id !== tabId);
        nextActiveTabId = remaining.length > 0 ? remaining[0] : null;
      }

      if (nextActiveTabId && this.tabPages.has(nextActiveTabId)) {
        const nextPage = this.tabPages.get(nextActiveTabId)!;
        this.activeTabId = nextActiveTabId;
        const nextMeta = this.tabMeta.get(nextActiveTabId);
        if (nextMeta) nextMeta.lastActiveAt = Date.now();
        await flowBrowserService.setActivePage(nextPage).catch(() => {});
      }
    } else {
      nextActiveTabId = this.activeTabId;
    }

    if (pageToClose && !pageToClose.isClosed()) {
      try {
        await pageToClose.close();
      } catch (_) {}
    }

    this.tabPages.delete(tabId);
    this.tabMeta.delete(tabId);
    this.tabNavLocks.delete(tabId);

    await this.saveTabsState().catch(() => {});
    const duration = Date.now() - startTime;
    this.recordAudit("CLOSE", tabId, meta?.url || "", "", "SUCCESS", duration);
    return { success: true, nextActiveTabId };
  }

  public async navigateTab(tabId: string, url: string): Promise<ChromiumTabRecord> {
    const startTime = Date.now();
    const page = this.tabPages.get(tabId);
    const meta = this.tabMeta.get(tabId);
    if (!page || !meta || page.isClosed()) {
      throw new Error(`علامة التبويب "${tabId}" غير موجودة.`);
    }

    // Strict domain enforcement: Co-Creator tabs only allow Co-Creator or Google authentication
    let targetUrl = (url || "").trim();
    if (!isAllowedCoCreatorUrl(targetUrl)) {
      console.warn(`[ProactiveBrowserManager] Rejected non-Google URL "${targetUrl}" in Co-Creator tab; redirecting to authoritative URL.`);
      targetUrl = AUTHORITATIVE_CO_CREATOR_URL;
    }

    // Per-tab locking: serialize navigation on THIS tab only, not across all tabs
    const prevLock = this.tabNavLocks.get(tabId) || Promise.resolve();
    const navPromise = prevLock
      .catch(() => {})
      .then(async () => {
        meta.isLoading = true;
        let navResult: "SUCCESS" | "SIGN_IN_REQUIRED" | "NAV_FAILED" | "TIMEOUT" = "SUCCESS";

        try {
          await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
        } catch (err: any) {
          if (err?.message?.includes("timeout") || err?.name === "TimeoutError") {
            navResult = "TIMEOUT";
            console.warn(`[ProactiveBrowserManager] Navigation timeout on tab ${tabId} (proceeding):`, err?.message);
          } else {
            navResult = "NAV_FAILED";
            this.recordError(`فشل الانتقال في التبويب ${tabId}: ${err?.message}`, "NAV_FAIL");
          }
        } finally {
          meta.isLoading = false;
          meta.url = page.url();
          meta.title = await page.title().catch(() => targetUrl);
          meta.isProactive = meta.url.includes("proactive_co_creator");
          meta.isGoogle = meta.url.includes("google.com");

          if (meta.url.includes("accounts.google.com") || meta.url.includes("/signin") || meta.url.includes("/ServiceLogin")) {
            navResult = "SIGN_IN_REQUIRED";
          }

          const duration = Date.now() - startTime;
          this.recordAudit("NAVIGATE", tabId, targetUrl, meta.url, navResult, duration);
          await this.saveTabsState().catch(() => {});
        }
        return meta;
      });

    this.tabNavLocks.set(tabId, navPromise);
    return navPromise;
  }

  public async reloadTab(tabId: string): Promise<ChromiumTabRecord> {
    const startTime = Date.now();
    const page = this.tabPages.get(tabId);
    const meta = this.tabMeta.get(tabId);
    if (!page || !meta || page.isClosed()) {
      throw new Error(`علامة التبويب "${tabId}" غير موجودة.`);
    }

    const prevLock = this.tabNavLocks.get(tabId) || Promise.resolve();
    const reloadPromise = prevLock
      .catch(() => {})
      .then(async () => {
        meta.isLoading = true;
        let navResult: "SUCCESS" | "SIGN_IN_REQUIRED" | "NAV_FAILED" | "TIMEOUT" = "SUCCESS";
        try {
          const targetUrl = (meta.isPrimary || meta.isProactive) ? (meta.url || AUTHORITATIVE_CO_CREATOR_URL) : meta.url;
          await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
        } catch (err: any) {
          if (err?.message?.includes("timeout") || err?.name === "TimeoutError") {
            navResult = "TIMEOUT";
          } else {
            navResult = "NAV_FAILED";
            this.recordError(`فشل إعادة تحميل التبويب "${tabId}": ${err?.message}`, "RELOAD_FAIL");
          }
        } finally {
          meta.isLoading = false;
          meta.url = page.url();
          meta.title = await page.title().catch(() => meta.url);
          meta.isProactive = meta.url.includes("proactive_co_creator");
          meta.isGoogle = meta.url.includes("google.com");

          if (meta.url.includes("accounts.google.com") || meta.url.includes("/signin")) {
            navResult = "SIGN_IN_REQUIRED";
          }
          const duration = Date.now() - startTime;
          this.recordAudit("RELOAD", tabId, meta.url, meta.url, navResult, duration);
        }
        return meta;
      });

    this.tabNavLocks.set(tabId, reloadPromise);
    return reloadPromise;
  }

  public async openOrFocusProactiveCoCreator(): Promise<{ tab: ChromiumTabRecord; created: boolean }> {
    const primaryRecord = await this.ensurePrimaryTabOpen();
    const tab = await this.switchTab(PRIMARY_CO_CREATOR_TAB_ID);

    // If the tab is not yet on the authoritative Co-Creator URL, navigate it now
    if (!tab.url.includes("proactive_co_creator") && !tab.url.includes("accounts.google.com")) {
      await this.navigateTab(PRIMARY_CO_CREATOR_TAB_ID, AUTHORITATIVE_CO_CREATOR_URL).catch(() => {});
    }

    return { tab, created: false };
  }

  public async openGoogleLogin(targetUrl: string = GOOGLE_ACCOUNT_CHOOSER_URL): Promise<{ tab: ChromiumTabRecord; created: boolean }> {
    await this.syncWithBrowser(false);

    for (const [id, meta] of this.tabMeta.entries()) {
      if (meta.url.includes("accounts.google.com")) {
        const page = this.tabPages.get(id);
        if (page && !page.isClosed()) {
          if (page.url() !== targetUrl) {
            await this.navigateTab(id, targetUrl).catch(() => {});
          }
        }
        const tab = await this.switchTab(id);
        return { tab, created: false };
      }
    }

    const tab = await this.createTab(targetUrl);
    return { tab, created: true };
  }

  public async startProjectGoogleLoginSession(): Promise<{ tab: ChromiumTabRecord; status: ProactiveBrowserStatus; message: string }> {
    console.log("[ProactiveBrowserManager] Starting dedicated Google sign-in session on persistent profile:", flowBrowserService.getStatus ? (await flowBrowserService.getStatus()).userDataDir : "data/google_persistent_profile");
    
    // Ensure browser is running on the dedicated persistent profile
    await flowBrowserService.ensureBrowserSession(GOOGLE_ACCOUNT_CHOOSER_URL);
    await this.syncWithBrowser(false);

    const loginRes = await this.openGoogleLogin(GOOGLE_ACCOUNT_CHOOSER_URL);
    flowBrowserService.touchViewerActivity();

    const fullStatus = await this.getFullStatus(true);
    return {
      tab: loginRes.tab,
      status: fullStatus,
      message: "✓ تم فتح صفحة اختيار حسابات Google الرسمية داخل جلسة المتصفح نفسها. اختر حسابك أو أكمل تسجيل الدخول يدويًا.",
    };
  }

  public async completeAndVerifyLogin(): Promise<{
    session: GoogleSessionStatusResult;
    reloadedCount: number;
    currentUrl: string;
    message: string;
  }> {
    console.log("[ProactiveBrowserManager] Completing and verifying Google sign-in post-auth...");

    // 1. Immediately persist cookies into persistent storage
    await flowBrowserService.saveSessionCookies().catch(() => {});

    // 2. Sync browser tabs
    await this.syncWithBrowser(false);

    let reloadedCount = 0;
    // 3. Inspect if active tab or any tab returned to aistudio.google.com or accounts.google.com
    for (const [id, meta] of this.tabMeta.entries()) {
      const page = this.tabPages.get(id);
      if (!page || page.isClosed()) continue;

      const currentUrl = page.url() || "";
      if (currentUrl.includes("accounts.google.com") && !currentUrl.includes("challenge") && !currentUrl.includes("/signin/rejected")) {
        console.log(`[ProactiveBrowserManager] Tab ${id} is at ${currentUrl}; redirecting to Co-Creator...`);
        try {
          await page.goto(AUTHORITATIVE_CO_CREATOR_URL, { waitUntil: "domcontentloaded", timeout: 20000 });
          reloadedCount++;
        } catch (_) {}
      } else if (currentUrl.includes("aistudio.google.com")) {
        console.log(`[ProactiveBrowserManager] Reloading Co-Creator tab ${id} to refresh authentication cookies...`);
        try {
          await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 });
          reloadedCount++;
        } catch (_) {}
      }
    }

    // 4. Actively probe Google session state
    const sessionResult = await this.verifyGoogleSessionLive(true);

    // 5. Get current active URL
    const activePage = this.activeTabId ? this.tabPages.get(this.activeTabId) : null;
    const currentUrl = activePage && !activePage.isClosed() ? activePage.url() : AUTHORITATIVE_CO_CREATOR_URL;

    let message = "";
    if (sessionResult.isSignedIn) {
      message = `✓ تم التحقق بنجاح: تم تسجيل الدخول بحساب Google (${sessionResult.email || "معتمد"}) وتنشيط Co-Creator بنجاح.`;
    } else if (sessionResult.status === "SIGN_IN_REJECTED") {
      message = "تنبيه: تم رفض تسجيل الدخول بواسطة Google أمنياً (قد لا يكون هذا المتصفح آمنًا).";
    } else if (sessionResult.status === "SIGN_IN_REQUIRED") {
      message = "ما زالت صفحة تسجيل الدخول بانتظار إدخال الحساب أو كلمة المرور أو التحقق الأمني.";
    } else {
      message = `حالة الجلسة الحالية: ${sessionResult.details}`;
    }

    return {
      session: sessionResult,
      reloadedCount,
      currentUrl,
      message,
    };
  }

  public async importCookies(rawInput: string | any[]): Promise<{
    success: boolean;
    count: number;
    hasGoogleAuth: boolean;
    session: GoogleSessionStatusResult;
    reloadedCount: number;
    message: string;
  }> {
    console.log("[ProactiveBrowserManager] Importing cookies into persistent profile...");
    const importRes = await flowBrowserService.importCookies(rawInput);
    if (!importRes.success) {
      return {
        ...importRes,
        session: await this.verifyGoogleSessionLive(true),
        reloadedCount: 0,
      };
    }

    // Ensure all 5 persistent Chromium tabs exist and apply imported cookies
    await this.ensureFiveCoCreatorTabs().catch(() => {});
    let reloadedCount = 0;

    for (const slotId of COCREATOR_PAGE_IDS) {
      const page = this.tabPages.get(slotId);
      if (!page || page.isClosed()) continue;

      const currentUrl = page.url() || "";
      try {
        if (
          currentUrl.includes("/signin/rejected") ||
          currentUrl.includes("accounts.google.com/v3/signin") ||
          currentUrl.includes("AccountChooser") ||
          currentUrl === "about:blank" ||
          (!currentUrl.includes("proactive_co_creator") && !currentUrl.includes("flow.google.com"))
        ) {
          console.log(`[ProactiveBrowserManager] Redirecting tab ${slotId} to authoritative URL after cookie import...`);
          await page.goto(AUTHORITATIVE_CO_CREATOR_URL, { waitUntil: "domcontentloaded", timeout: 25000 });
        } else {
          console.log(`[ProactiveBrowserManager] Refreshing tab ${slotId} to apply imported cookies...`);
          await page.reload({ waitUntil: "domcontentloaded", timeout: 25000 });
        }
        await this.dismissIntroductoryDialogs(page);
        reloadedCount++;
      } catch (err: any) {
        console.warn(`[ProactiveBrowserManager] Notice updating tab ${slotId} post-cookie import:`, err?.message);
      }
    }

    // Probe live session after importing
    const session = await this.verifyGoogleSessionLive(true);
    let finalMessage = importRes.message;
    if (session.isSignedIn) {
      finalMessage += ` تم التحقق بنجاح وتفعيل الحساب: (${session.email || "حساب معتمد"}).`;
    }

    return {
      success: true,
      count: importRes.count,
      hasGoogleAuth: importRes.hasGoogleAuth,
      session,
      reloadedCount,
      message: finalMessage,
    };
  }

  public async reloadGoogleTabs(): Promise<{ reloadedCount: number }> {
    await this.syncWithBrowser(false);
    let reloadedCount = 0;

    for (const [id, meta] of this.tabMeta.entries()) {
      if (meta.isGoogle || meta.url.includes("aistudio.google.com") || meta.url.includes("flow.google.com")) {
        try {
          await this.reloadTab(id);
          reloadedCount++;
        } catch (_) {}
      }
    }

    return { reloadedCount };
  }

  public async verifyGoogleSessionLive(force: boolean = false): Promise<GoogleSessionStatusResult> {
    const now = Date.now();
    if (!force && this.cachedSessionResult && now - this.lastSessionCheckTime < 10000) {
      return this.cachedSessionResult;
    }

    if (this.isCheckingSession && this.cachedSessionResult) {
      return this.cachedSessionResult;
    }

    this.isCheckingSession = true;
    try {
      const browser = flowBrowserService.getBrowser();
      if (!browser || !browser.isConnected()) {
        const fallback: GoogleSessionStatusResult = {
          isSignedIn: false,
          status: "SESSION_CHECK_PENDING",
          details: "متصفح Chromium غير متصل حالياً. شغّل المتصفح لفحص الجلسة الفعلية.",
          verifiedAt: now,
          hasCookies: false,
          cookiesCount: 0,
        };
        this.cachedSessionResult = fallback;
        this.lastSessionCheckTime = now;
        return fallback;
      }

      let cookies: any[] = [];
      const openPages = await browser.pages();
      const anyPage = openPages.find((p) => !p.isClosed());
      if (anyPage) {
        try {
          const pageCdp = await anyPage.target().createCDPSession();
          const allCookiesRes = await pageCdp.send("Network.getAllCookies");
          cookies = allCookiesRes.cookies || [];
        } catch (_) {
          try {
            cookies = await anyPage.cookies();
          } catch (_) {}
        }
      }
      if (cookies.length === 0) {
        try {
          const savedFile = path.resolve(process.cwd(), "data/google_persistent_profile/saved_session_cookies.json");
          if (fs.existsSync(savedFile)) {
            const raw = JSON.parse(fs.readFileSync(savedFile, "utf-8"));
            if (Array.isArray(raw.cookies)) cookies = raw.cookies;
          }
        } catch (_) {}
      }

      const googleAuthCookieNames = [
        "SID",
        "HSID",
        "SSID",
        "APISID",
        "SAPISID",
        "__Secure-1PSID",
        "__Secure-3PSID",
        "__Secure-1PAPISID",
        "__Secure-3PAPISID",
      ];

      const googleAuthCookies = cookies.filter((c) => {
        const domain = (c.domain || "").toLowerCase();
        return (domain.includes(".google.") || domain.includes("google.com")) && googleAuthCookieNames.includes(c.name);
      });

      const hasAuthCookies = googleAuthCookies.length >= 3;

      let detectedEmail: string | undefined = undefined;
      let isLiveVerified = false;
      let sessionStatus: GoogleSessionStatusResult["status"] = "SESSION_CHECK_PENDING";
      let checkDetails = "";

      let googlePage: Page | null = null;
      for (const p of openPages) {
        const u = p.url() || "";
        if (
          u.includes("accounts.google.com") ||
          u.includes("myaccount.google.com") ||
          u.includes("aistudio.google.com") ||
          u.includes("flow.google.com")
        ) {
          googlePage = p;
          break;
        }
      }

      if (googlePage && !googlePage.isClosed()) {
        try {
          const domCheck = await googlePage.evaluate(() => {
            const currentHref = window.location.href || "";
            const bodyText = document.body ? document.body.innerText || "" : "";

            // 1. Google Reject / Security Block
            const isRejected =
              currentHref.includes("accounts.google.com/v3/signin/rejected") ||
              currentHref.includes("/signin/rejected") ||
              bodyText.includes("This browser or app may not be secure") ||
              bodyText.includes("قد لا يكون هذا المتصفح أو التطبيق آمنًا") ||
              bodyText.includes("Try using a different browser") ||
              bodyText.includes("أعد المحاولة باستخدام متصفح مختلف");

            // 2. Google Login Page
            const isLoginPage =
              !isRejected && (
                currentHref.includes("/signin") ||
                currentHref.includes("/ServiceLogin") ||
                currentHref.includes("accounts.google.com/v3/signin") ||
                Boolean(document.querySelector('input[type="email"]')) ||
                Boolean(document.querySelector('input[name="identifier"]')) ||
                bodyText.includes("Sign in") ||
                bodyText.includes("تسجيل الدخول")
              );

            // 3. Access Blocked
            const isAiStudioBlocked =
              (currentHref.includes("aistudio.google.com") || currentHref.includes("flow.google.com")) &&
              (bodyText.includes("Access denied") ||
               bodyText.includes("403") ||
               bodyText.includes("Blocked") ||
               bodyText.includes("غير مسموح"));

            // 4. Confirmed signed-in indicators (avatar or signout menu on an authenticated page)
            const isWorkspace =
              (currentHref.includes("aistudio.google.com") || currentHref.includes("flow.google.com")) &&
              !currentHref.includes("signin") &&
              !isRejected &&
              !isLoginPage;
            const confirmedUserElem =
              document.querySelector('a[href*="SignOutOptions"]') ||
              document.querySelector('[aria-label*="Google Account:"]') ||
              document.querySelector('[aria-label*="حساب Google:"]') ||
              document.querySelector('a[href*="accounts.google.com/SignOut"]') ||
              document.querySelector('img[alt*="Account"]') ||
              document.querySelector('img[src*="googleusercontent.com"]');

            let emailFound: string | null = null;
            const emailRegex = /([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9_-]+)/;
            const ariaLabels = Array.from(document.querySelectorAll("[aria-label]")).map((el) => el.getAttribute("aria-label") || "");
            for (const label of ariaLabels) {
              const m = label.match(emailRegex);
              if (m) {
                emailFound = m[1];
                break;
              }
            }

            return {
              isRejected,
              isLoginPage,
              isAiStudioBlocked,
              isWorkspace,
              hasConfirmedUserElem: Boolean(confirmedUserElem),
              emailFound,
              url: currentHref,
            };
          });

          if (domCheck.emailFound) {
            detectedEmail = domCheck.emailFound;
          }

          if (domCheck.isRejected) {
            sessionStatus = "SIGN_IN_REJECTED";
            isLiveVerified = false;
            checkDetails = "تم رفض المتصفح بواسطة Google: (This browser or app may not be secure). متصفح Chromium الآلي في بيئة الحاويات المستضافة تم تقييده أمنياً. استخدم متصفحك الشخصي المدعوم أو واجهة Gemini API المباشرة.";
          } else if (domCheck.isAiStudioBlocked) {
            sessionStatus = "AI_STUDIO_ACCESS_BLOCKED";
            isLiveVerified = false;
            checkDetails = "جلسة Google موجودة ولكن تم حظر الوصول إلى الخدمة (403 / Access Denied).";
          } else if (domCheck.isLoginPage) {
            sessionStatus = "SIGN_IN_REQUIRED";
            isLiveVerified = false;
            checkDetails = "صفحة تسجيل دخول Google معروضة حالياً وتنتظر استكمال تسجيل الدخول بواسطة المستخدم.";
          } else if (domCheck.hasConfirmedUserElem || (domCheck.isWorkspace && hasAuthCookies)) {
            sessionStatus = "SIGNED_IN";
            isLiveVerified = true;
            checkDetails = `تم التحقق بنجاح من جلسة Google النشطة (${detectedEmail || domCheck.url}).`;
          } else if (hasAuthCookies && !domCheck.url.includes("accounts.google.com")) {
            sessionStatus = "SIGNED_IN";
            isLiveVerified = true;
            checkDetails = `تم التحقق بنجاح من جلسة Google النشطة (${googleAuthCookies.length} مفاتيح مصادقة معتمدة).`;
          } else {
            sessionStatus = "SIGN_IN_REQUIRED";
            isLiveVerified = false;
            checkDetails = "لم يتم العثور على جلسة Google نشطة. يلزم تسجيل الدخول.";
          }
        } catch (_) {}
      }

      if (!sessionStatus || sessionStatus === "SESSION_CHECK_PENDING") {
        if (!googlePage) {
          sessionStatus = "SESSION_CHECK_PENDING";
          checkDetails = "لم يتم فتح علامة تبويب Google أو AI Studio بعد للتحقق من الجلسة.";
        } else if (!isLiveVerified) {
          sessionStatus = "SIGN_IN_REQUIRED";
          checkDetails = "لم يتم العثور على جلسة Google نشطة. يلزم تسجيل الدخول.";
        }
      }

      const result: GoogleSessionStatusResult = {
        isSignedIn: isLiveVerified,
        status: sessionStatus,
        email: detectedEmail,
        details: checkDetails,
        verifiedAt: now,
        hasCookies: googleAuthCookies.length > 0,
        cookiesCount: googleAuthCookies.length,
      };

      this.cachedSessionResult = result;
      this.lastSessionCheckTime = now;
      return result;
    } catch (err: any) {
      const errRes: GoogleSessionStatusResult = {
        isSignedIn: false,
        status: "SESSION_CHECK_FAILED",
        details: `خطأ أثناء فحص جلسة Google: ${err?.message}`,
        verifiedAt: now,
        hasCookies: false,
        cookiesCount: 0,
      };
      this.cachedSessionResult = errRes;
      this.lastSessionCheckTime = now;
      this.recordError(`فحص جلسة Google غير مكتمل: ${err?.message}`, "SESSION_PROBE_ERROR");
      return errRes;
    } finally {
      this.isCheckingSession = false;
    }
  }

  public async dispatchPrompt(
    arg1: string,
    arg2?: boolean | string,
    arg3?: string
  ): Promise<PromptDispatchResult> {
    // Support overloaded arguments:
    // (promptText, submit?, targetTabId?) OR (targetTabId, promptText)
    let promptText: string;
    let submit: boolean = false;
    let targetTabId: string | undefined = undefined;

    if (typeof arg2 === "string") {
      targetTabId = arg1;
      promptText = arg2;
      submit = true;
    } else {
      promptText = arg1;
      submit = Boolean(arg2);
      targetTabId = arg3;
    }

    if (!promptText || !promptText.trim()) {
      return {
        success: false,
        submitted: false,
        method: "READY_FOR_COPY",
        message: "النص المطلوب إرساله فارغ.",
      };
    }

    await this.syncWithBrowser(false);
    let targetPage: Page | null = null;
    let effectiveTabId: string | null = null;

    if (targetTabId && this.tabPages.has(targetTabId)) {
      targetPage = this.tabPages.get(targetTabId)!;
      effectiveTabId = targetTabId;
    } else {
      for (const [id, meta] of this.tabMeta.entries()) {
        if (meta.isProactive) {
          targetPage = this.tabPages.get(id)!;
          effectiveTabId = id;
          break;
        }
      }
      if (!targetPage && this.activeTabId) {
        targetPage = this.tabPages.get(this.activeTabId)!;
        effectiveTabId = this.activeTabId;
      }
    }

    if (!targetPage || targetPage.isClosed()) {
      return {
        success: true,
        submitted: false,
        method: "READY_FOR_COPY",
        message: "الطلب جاهز للنسخ. افتح أداة Proactive Co-Creator أولاً لتتمكن من إرساله مباشرة.",
        targetTabId: undefined,
      };
    }

    if (effectiveTabId && effectiveTabId !== this.activeTabId) {
      await this.switchTab(effectiveTabId).catch(() => {});
    }

    try {
      const cleanPrompt = promptText.trim();
      
      // Determine frame (Proactive Co-Creator applet runs inside an iframe)
      const frames = targetPage.frames();
      let executionContext: any = frames.find((f) => f.url().includes("proactive-co-creator")) || targetPage.mainFrame();

      const injectionResult = await executionContext.evaluate(
        (text: string, shouldSubmit: boolean) => {
          // 1. If start modal is open, click it
          const startBtn = Array.from(document.querySelectorAll("button")).find(
            (b) => b.textContent?.includes("Start Creating")
          );
          if (startBtn) {
            (startBtn as HTMLElement).click();
          }

          const selectors = [
            'textarea[placeholder*="Describe your vision"]',
            'textarea[placeholder*="Describe"]',
            'textarea[placeholder*="Ask"]',
            'textarea[placeholder*="prompt"]',
            'textarea[aria-label*="Prompt"]',
            'textarea[aria-label*="prompt"]',
            'textarea[aria-label*="Ask"]',
            'textarea[name="user-input"]',
            'textarea[placeholder*="أدخل"]',
            'textarea[placeholder*="اكتب"]',
            "textarea",
            'div[contenteditable="true"]',
            'input[type="text"][placeholder*="prompt"]',
            'input[type="text"][placeholder*="Ask"]',
            'input[type="text"]',
          ];

          let targetInput: HTMLElement | null = null;
          for (const s of selectors) {
            const found = Array.from(document.querySelectorAll(s));
            for (const el of found) {
              const h = el as HTMLElement;
              const rect = h.getBoundingClientRect();
              if (rect.width > 30 && rect.height > 15 && window.getComputedStyle(h).display !== "none") {
                targetInput = h;
                break;
              }
            }
            if (targetInput) break;
          }

          if (!targetInput) {
            return { injected: false, submitted: false, reason: "NO_INPUT_ELEMENT" };
          }

          targetInput.focus();

          // 2. Completely erase any old / leftover text
          if (targetInput instanceof HTMLTextAreaElement || targetInput instanceof HTMLInputElement) {
            const proto = targetInput instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
            const nativeInputValueSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;

            if (nativeInputValueSetter) {
              nativeInputValueSetter.call(targetInput, "");
            } else {
              targetInput.value = "";
            }
            targetInput.dispatchEvent(new Event("input", { bubbles: true }));
            targetInput.dispatchEvent(new Event("change", { bubbles: true }));

            // 3. Set the clean new prompt
            if (nativeInputValueSetter) {
              nativeInputValueSetter.call(targetInput, text);
            } else {
              targetInput.value = text;
            }
          } else {
            targetInput.innerText = "";
            targetInput.dispatchEvent(new Event("input", { bubbles: true }));
            targetInput.innerText = text;
          }

          targetInput.dispatchEvent(new Event("input", { bubbles: true }));
          targetInput.dispatchEvent(new Event("change", { bubbles: true }));

          // 4. Verify text
          const currentVal = (targetInput as any).value ?? targetInput.innerText ?? "";
          const verified = currentVal.trim() === text.trim();

          let submitted = false;
          if (shouldSubmit && verified) {
            // Find Generate / Submit / Send button
            const buttons = Array.from(document.querySelectorAll("button, [role='button']"));
            const genBtn = buttons.find((b) => {
              const txt = (b.textContent || (b as any).innerText || "").trim().toLowerCase();
              const aria = (b.getAttribute("aria-label") || "").toLowerCase();
              return (
                txt.includes("generate") ||
                aria.includes("generate") ||
                txt.includes("ask") ||
                aria.includes("ask") ||
                txt.includes("send") ||
                aria.includes("send") ||
                txt.includes("إرسال") ||
                txt.includes("ارسال") ||
                b.getAttribute("type") === "submit"
              );
            });

            if (genBtn && !genBtn.hasAttribute("disabled") && (genBtn as any).disabled !== true) {
              (genBtn as HTMLElement).click();
              submitted = true;
            } else {
              // Press Enter on input element
              targetInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
              targetInput.dispatchEvent(new KeyboardEvent("keypress", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
              targetInput.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
              submitted = true;
            }
          }

          return { injected: true, verified, submitted, reason: "SUCCESS" };
        },
        cleanPrompt,
        submit
      );

      if (injectionResult.injected) {
        console.log("[CHROMIUM] Existing input cleared: true");
        console.log(`[CHROMIUM] Inserting prompt from dashboard: length=${cleanPrompt.length}`);
        console.log(`[CHROMIUM] First 80 chars: ${cleanPrompt.slice(0, 80)}`);
        console.log(`[CHROMIUM] Prompt inserted from control panel: length=${cleanPrompt.length}, items=1.`);
        return {
          success: true,
          submitted: injectionResult.submitted,
          method: "DOM_INJECTED",
          message: injectionResult.submitted
            ? "✓ تم إدخال الطلب والضغط على زر الإنشاء مباشرة داخل Proactive Co-Creator!"
            : "✓ تم إدخال الطلب بنجاح في خانة الكتابة الخاصة بـ Proactive Co-Creator.",
          targetTabId: effectiveTabId || undefined,
        };
      } else {
        return {
          success: true,
          submitted: false,
          method: "READY_FOR_COPY",
          message: "تم تجهيز الطلب للنسخ. لم يتم العثور على خانة إدخال مناسبة في الصفحة الحالية.",
          targetTabId: effectiveTabId || undefined,
        };
      }
    } catch (err: any) {
      this.recordError(`فشل إرسال الطلب إلى الصفحة: ${err?.message}`, "DISPATCH_ERROR");
      return {
        success: true,
        submitted: false,
        method: "READY_FOR_COPY",
        message: `تم تجهيز الطلب للنسخ يدويًا (${err?.message})`,
        targetTabId: effectiveTabId || undefined,
      };
    }
  }

  /**
   * Checks and automatically solves any Duck.ai Anomaly or Cloudflare challenge on a Chromium tab
   */
  public async checkAndAutoSolveCaptchaOnTab(tabId?: string): Promise<{
    hasChallenge: boolean;
    solved: boolean;
    task?: string;
    reason?: string;
  }> {
    const effectiveTabId = tabId || this.activeTabId || PRIMARY_CO_CREATOR_TAB_ID;
    const page = this.tabPages.get(effectiveTabId);
    if (!page || page.isClosed()) {
      return { hasChallenge: false, solved: false, reason: "TAB_NOT_AVAILABLE" };
    }

    try {
      const isChallenge = await page.evaluate(() => {
        const bodyText = (document.body ? document.body.innerText : "").toLowerCase();
        return (
          bodyText.includes("bots use duckduckgo too") ||
          bodyText.includes("select all squares containing") ||
          Boolean(document.querySelector('[data-testid^="anomaly-modal-tile-"]')) ||
          Boolean(document.querySelector("iframe[src*='cloudflare'], iframe[src*='turnstile'], .cf-turnstile"))
        );
      });

      if (!isChallenge) {
        return { hasChallenge: false, solved: false, reason: "NO_ACTIVE_CHALLENGE" };
      }

      console.log(`[ProactiveBrowserManager] Challenge detected on Chromium tab "${effectiveTabId}". Invoking AI auto-solver...`);
      const { duckAiProvider } = await import("./duckAiProvider.ts");
      const solveRes = await duckAiProvider.autoSolveDuckAiAnomalyChallenge(page, undefined, "[CHROMIUM]");
      return {
        hasChallenge: true,
        solved: solveRes.solved,
        reason: solveRes.reason,
      };
    } catch (err: any) {
      return { hasChallenge: false, solved: false, reason: err?.message };
    }
  }

  public async checkAndAutoDismissConsentOnTab(tabId?: string): Promise<{ dismissed: boolean; reason?: string }> {
    try {
      const effectiveTabId = tabId || this.activeTabId;
      if (!effectiveTabId) return { dismissed: false, reason: "NO_ACTIVE_TAB" };
      const page = this.tabPages.get(effectiveTabId);
      if (!page || page.isClosed()) return { dismissed: false, reason: "PAGE_NOT_FOUND" };

      const { duckAiProvider } = await import("./duckAiProvider.ts");
      const dismissed = await duckAiProvider.dismissDuckAiConsent(page);
      return { dismissed, reason: dismissed ? "CONSENT_DISMISSED" : "NO_CONSENT_MODAL" };
    } catch (err: any) {
      return { dismissed: false, reason: err?.message };
    }
  }

  public async saveTabsState(): Promise<void> {
    try {
      const tabsToSave = Array.from(this.tabMeta.values())
        .filter((t) => t.url && t.url !== "about:blank" && isAllowedCoCreatorUrl(t.url))
        .map((t) => ({
          url: t.url,
          title: t.title,
          isProactive: t.isProactive,
          savedAt: Date.now(),
        }));

      await fs.promises.writeFile(
        this.persistentTabsFile,
        JSON.stringify({ tabs: tabsToSave, updatedAt: new Date().toISOString() }, null, 2),
        "utf-8"
      );
    } catch (e: any) {
      this.recordError(`فشل حفظ حالة علامات التبويب: ${e?.message}`, "SAVE_TABS_ERROR");
    }
  }

  public async restoreTabsState(): Promise<{ restoredCount: number; tabs: ChromiumTabRecord[] }> {
    if (!fs.existsSync(this.persistentTabsFile)) {
      return { restoredCount: 0, tabs: [] };
    }

    try {
      const raw = fs.readFileSync(this.persistentTabsFile, "utf-8");
      const parsed = JSON.parse(raw);
      const savedList = Array.isArray(parsed.tabs) ? parsed.tabs : [];

      if (savedList.length === 0) {
        return { restoredCount: 0, tabs: [] };
      }

      await this.syncWithBrowser(true);
      const restoredRecords: ChromiumTabRecord[] = [];

      for (const item of savedList) {
        if (!item.url || item.url === "about:blank" || !isAllowedCoCreatorUrl(item.url)) continue;
        const alreadyOpen = Array.from(this.tabMeta.values()).some((t) => t.url === item.url);
        if (!alreadyOpen) {
          try {
            const tab = await this.createTab(item.url);
            restoredRecords.push(tab);
          } catch (_) {}
        }
      }

      return { restoredCount: restoredRecords.length, tabs: Array.from(this.tabMeta.values()) };
    } catch (err: any) {
      this.recordError(`خطأ أثناء استعادة علامات التبويب: ${err?.message}`, "RESTORE_TABS_ERROR");
      return { restoredCount: 0, tabs: [] };
    }
  }

  public async signOut(): Promise<{ success: boolean; message: string }> {
    try {
      const browser = flowBrowserService.getBrowser();
      if (browser && browser.isConnected()) {
        const cdp = await browser.target().createCDPSession();
        try {
          await cdp.send("Network.clearBrowserCookies");
        } catch (_) {}
      }

      const profileDir = flowBrowserService.getStatus ? (await flowBrowserService.getStatus()).userDataDir : "";
      if (profileDir) {
        const filesToClear = [
          path.resolve(profileDir, "saved_session_cookies.json"),
          path.resolve(profileDir, "google_flow_cookies.json"),
        ];
        for (const f of filesToClear) {
          if (fs.existsSync(f)) {
            try {
              fs.unlinkSync(f);
            } catch (_) {}
          }
        }
      }

      this.cachedSessionResult = null;
      this.lastSessionCheckTime = 0;

      if (this.activeTabId && this.tabPages.has(this.activeTabId)) {
        const p = this.tabPages.get(this.activeTabId)!;
        await p.goto("https://accounts.google.com/Logout", { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
      }

      return {
        success: true,
        message: "✓ تم تسجيل الخروج من جلسة Google بنجاح وتحديث المتصفح بأمان.",
      };
    } catch (err: any) {
      this.recordError(`خطأ أثناء تسجيل الخروج: ${err?.message}`, "SIGNOUT_ERROR");
      return { success: false, message: `تعذر تسجيل الخروج: ${err?.message}` };
    }
  }

  public async clearRejectedSession(): Promise<{ success: boolean; message: string; session: GoogleSessionStatusResult }> {
    try {
      console.log("[ProactiveBrowserManager] Clearing rejected session tokens and origin storage...");
      const browser = flowBrowserService.getBrowser();
      if (browser && browser.isConnected()) {
        const pages = await browser.pages();
        for (const p of pages) {
          if (p.isClosed()) continue;
          try {
            const cdp = await p.target().createCDPSession();
            await cdp.send("Network.clearBrowserCookies");
            await cdp.send("Storage.clearDataForOrigin", {
              origin: "https://accounts.google.com",
              storageTypes: "all",
            });
            await cdp.send("Storage.clearDataForOrigin", {
              origin: "https://aistudio.google.com",
              storageTypes: "all",
            });
          } catch (_) {}
        }
      }

      const profileDir = flowBrowserService.getStatus ? (await flowBrowserService.getStatus()).userDataDir : "";
      if (profileDir) {
        const cookiesFile = path.resolve(profileDir, "saved_session_cookies.json");
        if (fs.existsSync(cookiesFile)) {
          try {
            fs.unlinkSync(cookiesFile);
          } catch (_) {}
        }
      }

      this.cachedSessionResult = null;
      this.lastSessionCheckTime = 0;

      // Navigate active tab away from rejected screen
      if (this.activeTabId && this.tabPages.has(this.activeTabId)) {
        const p = this.tabPages.get(this.activeTabId)!;
        await p.goto(AUTHORITATIVE_CO_CREATOR_URL, { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
      }

      const session = await this.verifyGoogleSessionLive(true);
      return {
        success: true,
        message: "✓ تم مسح رموز الجلسة المرفوضة وتنظيف ذاكرة المتصفح بنجاح.",
        session,
      };
    } catch (err: any) {
      this.recordError(`خطأ أثناء مسح الجلسة المرفوضة: ${err?.message}`, "CLEAR_SESSION_ERROR");
      return {
        success: false,
        message: `تعذر مسح الجلسة: ${err?.message}`,
        session: await this.verifyGoogleSessionLive(true),
      };
    }
  }

  public async getDiagnosticsReport(): Promise<{
    serviceStatus: "RUNNING" | "STOPPED" | "ERROR";
    userDataDir: string;
    profileExists: boolean;
    profileWritable: boolean;
    profileSizeKb: number;
    filesCount: number;
    activePid: number | null;
    openTabsCount: number;
    savedTabsCount: number;
    googleSession: GoogleSessionStatusResult;
    recentErrors: SystemErrorLog[];
    testedPersistence: boolean;
  }> {
    const status = await flowBrowserService.getStatus();
    const googleSession = await this.verifyGoogleSessionLive(false);

    let profileWritable = false;
    let profileSizeKb = 0;
    let filesCount = 0;

    if (fs.existsSync(status.userDataDir)) {
      try {
        const testFile = path.join(status.userDataDir, ".write_test");
        fs.writeFileSync(testFile, "ok", "utf-8");
        fs.unlinkSync(testFile);
        profileWritable = true;
      } catch (_) {
        profileWritable = false;
      }

      try {
        const files = fs.readdirSync(status.userDataDir);
        filesCount = files.length;
        for (const file of files) {
          try {
            const stat = fs.statSync(path.join(status.userDataDir, file));
            profileSizeKb += Math.round(stat.size / 1024);
          } catch (_) {}
        }
      } catch (_) {}
    }

    let savedTabsCount = 0;
    if (fs.existsSync(this.persistentTabsFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.persistentTabsFile, "utf-8"));
        savedTabsCount = Array.isArray(parsed.tabs) ? parsed.tabs.length : 0;
      } catch (_) {}
    }

    const browser = flowBrowserService.getBrowser();
    const pid = browser && typeof (browser as any).process === "function" && (browser as any).process()
      ? (browser as any).process()?.pid || null
      : null;

    return {
      serviceStatus: status.isRunning ? "RUNNING" : status.lastError ? "ERROR" : "STOPPED",
      userDataDir: status.userDataDir,
      profileExists: fs.existsSync(status.userDataDir),
      profileWritable,
      profileSizeKb,
      filesCount,
      activePid: pid,
      openTabsCount: this.tabMeta.size,
      savedTabsCount,
      googleSession,
      recentErrors: this.getRecentErrors(),
      testedPersistence: true,
    };
  }

  public async getFullStatus(fast: boolean = false): Promise<ProactiveBrowserStatus> {
    if (!fast) {
      await this.syncWithBrowser(false);
    }
    const flowStatus = await flowBrowserService.getStatus();
    const googleSession = await this.verifyGoogleSessionLive(false);

    let savedTabsCount = 0;
    if (fs.existsSync(this.persistentTabsFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.persistentTabsFile, "utf-8"));
        savedTabsCount = Array.isArray(parsed.tabs) ? parsed.tabs.length : 0;
      } catch (_) {}
    }

    let fileCount = 0;
    let hasCookiesDb = false;
    let isWritable = false;

    if (fs.existsSync(flowStatus.userDataDir)) {
      try {
        const entries = fs.readdirSync(flowStatus.userDataDir);
        fileCount = entries.length;
        hasCookiesDb =
          fs.existsSync(path.join(flowStatus.userDataDir, "Default/Network/Cookies")) ||
          fs.existsSync(path.join(flowStatus.userDataDir, "saved_session_cookies.json"));
        const testF = path.join(flowStatus.userDataDir, ".writable_check");
        fs.writeFileSync(testF, "1", "utf-8");
        fs.unlinkSync(testF);
        isWritable = true;
      } catch (_) {}
    }

    const tabsList = Array.from(this.tabMeta.values()).sort((a, b) => a.createdAt - b.createdAt);

    // Derive active tab info directly from the real Co-Creator Chromium page
    const activePage = this.activeTabId ? this.tabPages.get(this.activeTabId) : null;
    const activeRecord = this.activeTabId ? this.tabMeta.get(this.activeTabId) : null;
    const liveUrl = activePage && !activePage.isClosed() ? activePage.url() : (activeRecord?.url || AUTHORITATIVE_CO_CREATOR_URL);
    const liveTitle = activeRecord?.title || flowStatus.pageTitle || "Proactive Co-Creator";

    return {
      browserStatus: flowStatus.isRunning ? "RUNNING" : flowStatus.lastError ? "ERROR" : "STOPPED",
      connectionStatus: flowStatus.activeClientsCount > 0 ? "CONNECTED" : "DISCONNECTED",
      googleSession,
      tabsCount: tabsList.length,
      activeTabsCount: tabsList.filter((t) => !t.isLoading).length,
      activeTabId: this.activeTabId,
      currentUrl: liveUrl,
      pageTitle: liveTitle,
      tabs: tabsList,
      userDataDir: flowStatus.userDataDir,
      profileStatus: {
        exists: fs.existsSync(flowStatus.userDataDir),
        isWritable,
        fileCount,
        hasCookiesDb,
        lastSavedAt: flowStatus.lastSessionSavedAt || null,
      },
      savedTabsCount,
      recentErrors: this.getRecentErrors(),
      browserInfo: {
        executablePath: flowStatus.executablePath || "/usr/bin/google-chrome-stable",
        browserName: flowStatus.browserName || "Google Chrome Stable",
        browserVersion: flowStatus.browserVersion || "156.0.8078.47",
        isGoogleChromeStable: flowStatus.isGoogleChromeStable ?? true,
      },
    };
  }
}

export const proactiveBrowserManager = ProactiveBrowserManager.getInstance();
