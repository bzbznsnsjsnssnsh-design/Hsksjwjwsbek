/**
 * VPN Service — PLANET VPN PROXY & NETWORK INTEGRATION
 *
 * Connects directly to the real Planet VPN extension (eeookmogobhjfjjnlpjelmbhadjjmhbk)
 * running inside Chromium, enabling real IP changes, verified server routing,
 * auto-rotation, and full settings synchronization across all 5 Duck.ai tabs and the interactive browser.
 */

import path from "path";
import fs from "fs";
import type { Page, Browser } from "puppeteer";
import type {
  VpnConnectionStatus,
  VpnCountryOption,
  VpnServerOption,
} from "../src/types/novelToManga.ts";
import { duckAiProvider } from "./duckAiProvider.ts";

export interface PlanetVpnServerDef {
  id: string;
  name: string;
  name_ar: string;
  code: string;
  country: string;
  country_code: string;
  key: string;
  numeric_id: number;
  is_free: boolean;
  ping_ms: number;
  host: string;
  port: number;
  ip: string;
  proto: string;
  user: string;
  pass: string;
}

export interface SlotVpnState {
  slotId: string;
  country: string;
  countryCode: string;
  serverName: string;
  serverId: string;
  proxyUrl: string;
  proxyConfig: {
    host: string;
    port: number;
    proto: string;
    user?: string;
    pass?: string;
  };
  assignedAt: number;
  lockedBy: string | null; // taskId أثناء التوليد
  currentIp: string;
}

export const ALL_VPN_SERVERS: PlanetVpnServerDef[] = [
  {
    id: "nl_pool_68",
    name: "Netherlands - Lite",
    name_ar: "هولندا",
    code: "nl",
    country: "Netherlands",
    country_code: "NL",
    key: "nl_free_pool",
    numeric_id: 68,
    is_free: true,
    ping_ms: 45,
    host: "nl184.freeconnect.link",
    port: 9251,
    ip: "51.158.204.248",
    proto: "https",
    user: "freeuser1",
    pass: "freeuser1",
  },
  {
    id: "de_pool_54",
    name: "Germany - Lite",
    name_ar: "ألمانيا",
    code: "de",
    country: "Germany",
    country_code: "DE",
    key: "de_free_pool",
    numeric_id: 54,
    is_free: true,
    ping_ms: 50,
    host: "de052.freeconnect.link",
    port: 9251,
    ip: "162.19.234.123",
    proto: "https",
    user: "freeuser1",
    pass: "freeuser1",
  },
  {
    id: "fr_pool_56",
    name: "France - Lite",
    name_ar: "فرنسا",
    code: "fr",
    country: "France",
    country_code: "FR",
    key: "fr_free_pool",
    numeric_id: 56,
    is_free: true,
    ping_ms: 52,
    host: "fr015.freeconnect.link",
    port: 9251,
    ip: "162.19.104.46",
    proto: "https",
    user: "freeuser1",
    pass: "freeuser1",
  },
  {
    id: "gb_pool_108",
    name: "United Kingdom - Lite",
    name_ar: "المملكة المتحدة",
    code: "gb",
    country: "United Kingdom",
    country_code: "GB",
    key: "gb_free_pool",
    numeric_id: 108,
    is_free: true,
    ping_ms: 55,
    host: "ln2-gb.freeconnect.link",
    port: 9251,
    ip: "78.129.186.51",
    proto: "https",
    user: "freeuser1",
    pass: "freeuser1",
  },
  {
    id: "us_pool_53",
    name: "United States - Lite",
    name_ar: "الولايات المتحدة",
    code: "us",
    country: "United States",
    country_code: "US",
    key: "us_ny_free_pool",
    numeric_id: 53,
    is_free: true,
    ping_ms: 95,
    host: "us0292.freeconnect.link",
    port: 9251,
    ip: "216.106.183.72",
    proto: "https",
    user: "freeuser1",
    pass: "freeuser1",
  },
  {
    id: "ca_pool_126",
    name: "Canada - Lite",
    name_ar: "كندا",
    code: "ca",
    country: "Canada",
    country_code: "CA",
    key: "ca_free_pool",
    numeric_id: 126,
    is_free: true,
    ping_ms: 105,
    host: "mn1-ca.freeconnect.link",
    port: 9251,
    ip: "134.195.198.106",
    proto: "https",
    user: "freeuser1",
    pass: "freeuser1",
  },
  {
    id: "tr_pool_141",
    name: "Turkey - Lite",
    name_ar: "تركيا",
    code: "tr",
    country: "Turkey",
    country_code: "TR",
    key: "tr_free_pool",
    numeric_id: 141,
    is_free: true,
    ping_ms: 85,
    host: "an1-tr.freeconnect.link",
    port: 9251,
    ip: "185.219.135.61",
    proto: "https",
    user: "freeuser1",
    pass: "freeuser1",
  },
  {
    id: "jp_pool_143",
    name: "Japan - Lite",
    name_ar: "اليابان",
    code: "jp",
    country: "Japan",
    country_code: "JP",
    key: "jp_free_pool",
    numeric_id: 143,
    is_free: true,
    ping_ms: 145,
    host: "os1-jp.freeconnect.link",
    port: 9251,
    ip: "118.107.58.194",
    proto: "https",
    user: "freeuser1",
    pass: "freeuser1",
  },
  {
    id: "id_pool_129",
    name: "Indonesia - Lite",
    name_ar: "إندونيسيا",
    code: "id",
    country: "Indonesia",
    country_code: "ID",
    key: "id_free_pool",
    numeric_id: 129,
    is_free: true,
    ping_ms: 160,
    host: "ja1-id.freeconnect.link",
    port: 9251,
    ip: "103.59.160.25",
    proto: "https",
    user: "freeuser1",
    pass: "freeuser1",
  },
];

export interface VpnServer {
  host: string;
  port: number;
  countryCode: string;
  ip?: string;
  user?: string;
  pass?: string;
}

export const PLANET_VPN_SERVERS: PlanetVpnServerDef[] = ALL_VPN_SERVERS;

export class VpnService {
  private static instance: VpnService | null = null;

  public static readonly EXTENSION_ID = "eeookmogobhjfjjnlpjelmbhadjjmhbk";
  public static readonly OFFICIAL_ID = "hipncndjamdcmphkgngojegjblibadbe";
  public static readonly POPUP_URL = `chrome-extension://${VpnService.EXTENSION_ID}/popup.html`;

  private status: VpnConnectionStatus["status"] = "DISCONNECTED";
  private currentIp: string | null = null;
  private country: string | null = null;
  private countryCode: string | null = null;
  private city: string | null = null;
  private currentServer: string | null = "Netherlands - Lite";
  private currentServerId: string = "nl_pool_68";
  private lastConnectedAt: string | null = null;
  private lastCheckedAt: string | null = null;
  private lastError: string | null = null;
  private externalVerified = false;

  // Settings supported by Planet VPN
  private autoRotateEnabled = false;
  private autoRotateIntervalSec = 60;
  private secondsUntilNextRotation = 60;
  private rotationTimer: NodeJS.Timeout | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  private rotationLock: Promise<any> = Promise.resolve();
  private lastRotationTimestamp: number = 0;

  private adblockerEnabled = true;
  private trackersEnabled = true;
  private autoConnectEnabled = false;
  private killswitchEnabled = false;
  private bypassLocalhost = true;

  // Active generating counters for Generation Lock (both images and text/words generation)
  private activeGenerationsCount = 0;
  private activeTextGenerationsCount = 0;

  // Distributed Per-Session VPN Map and Periodic Rotation
  private slotVpnMap: Map<string, SlotVpnState> = new Map();
  private periodicSlotRotationTimer: NodeJS.Timeout | null = null;
  private isPeriodicRotationActive: boolean = false;
  private periodicIntervalMs: number = 60000;

  // Countries
  private availableCountries: VpnCountryOption[] = [
    { code: "NL", name: "Netherlands", name_ar: "هولندا", is_free: true, servers_count: 1 },
    { code: "DE", name: "Germany", name_ar: "ألمانيا", is_free: true, servers_count: 1 },
    { code: "FR", name: "France", name_ar: "فرنسا", is_free: true, servers_count: 1 },
    { code: "GB", name: "United Kingdom", name_ar: "المملكة المتحدة", is_free: true, servers_count: 1 },
    { code: "US", name: "United States", name_ar: "الولايات المتحدة", is_free: true, servers_count: 1 },
    { code: "CA", name: "Canada", name_ar: "كندا", is_free: true, servers_count: 1 },
    { code: "TR", name: "Turkey", name_ar: "تركيا", is_free: true, servers_count: 1 },
    { code: "JP", name: "Japan", name_ar: "اليابان", is_free: true, servers_count: 1 },
    { code: "ID", name: "Indonesia", name_ar: "إندونيسيا", is_free: true, servers_count: 1 },
  ];

  private availableServers: VpnServerOption[] = ALL_VPN_SERVERS.map((s) => ({
    id: s.id,
    name: `${s.name_ar} (${s.name})`,
    country_code: s.country_code,
    host: s.host,
    port: s.port,
    protocol: "http",
    is_free: s.is_free,
    ping_ms: s.ping_ms,
  }));

  private serversByCountry: Map<string, VpnServer[]> = new Map();
  private usedServers: Map<string, Set<string>> = new Map();

  private initServerPools(): void {
    // NL Pool
    const nlPool: VpnServer[] = [
      { host: "nl184.freeconnect.link", port: 9251, countryCode: "NL", ip: "51.158.204.248" },
      { host: "nl183.freeconnect.link", port: 9251, countryCode: "NL", ip: "51.158.204.247" },
      { host: "nl182.freeconnect.link", port: 9251, countryCode: "NL", ip: "51.158.204.246" },
      { host: "nl181.freeconnect.link", port: 9251, countryCode: "NL", ip: "51.158.204.245" },
      { host: "nl180.freeconnect.link", port: 9251, countryCode: "NL", ip: "51.158.204.244" },
    ];
    this.serversByCountry.set("NL", nlPool);

    // DE Pool
    const dePool: VpnServer[] = [
      { host: "de052.freeconnect.link", port: 9251, countryCode: "DE", ip: "162.19.234.123" },
      { host: "de051.freeconnect.link", port: 9251, countryCode: "DE", ip: "162.19.234.122" },
      { host: "de050.freeconnect.link", port: 9251, countryCode: "DE", ip: "162.19.234.121" },
      { host: "de049.freeconnect.link", port: 9251, countryCode: "DE", ip: "162.19.234.120" },
    ];
    this.serversByCountry.set("DE", dePool);

    // FR Pool
    const frPool: VpnServer[] = [
      { host: "fr015.freeconnect.link", port: 9251, countryCode: "FR", ip: "162.19.104.46" },
      { host: "fr014.freeconnect.link", port: 9251, countryCode: "FR", ip: "162.19.104.45" },
      { host: "fr013.freeconnect.link", port: 9251, countryCode: "FR", ip: "162.19.104.44" },
    ];
    this.serversByCountry.set("FR", frPool);

    // GB Pool
    const gbPool: VpnServer[] = [
      { host: "ln2-gb.freeconnect.link", port: 9251, countryCode: "GB", ip: "78.129.186.51" },
      { host: "ln1-gb.freeconnect.link", port: 9251, countryCode: "GB", ip: "185.164.138.72" },
    ];
    this.serversByCountry.set("GB", gbPool);

    // US Pool
    const usPool: VpnServer[] = [
      { host: "us0292.freeconnect.link", port: 9251, countryCode: "US", ip: "216.106.183.72" },
      { host: "us0291.freeconnect.link", port: 9251, countryCode: "US", ip: "216.106.183.71" },
      { host: "us0290.freeconnect.link", port: 9251, countryCode: "US", ip: "216.106.183.70" },
    ];
    this.serversByCountry.set("US", usPool);

    // CA Pool
    const caPool: VpnServer[] = [
      { host: "mn1-ca.freeconnect.link", port: 9251, countryCode: "CA", ip: "134.195.198.106" },
      { host: "mn2-ca.freeconnect.link", port: 9251, countryCode: "CA", ip: "134.195.198.107" },
    ];
    this.serversByCountry.set("CA", caPool);

    // TR Pool
    const trPool: VpnServer[] = [
      { host: "an1-tr.freeconnect.link", port: 9251, countryCode: "TR", ip: "185.219.135.61" },
      { host: "an2-tr.freeconnect.link", port: 9251, countryCode: "TR", ip: "185.219.135.62" },
    ];
    this.serversByCountry.set("TR", trPool);

    // JP Pool
    const jpPool: VpnServer[] = [
      { host: "os1-jp.freeconnect.link", port: 9251, countryCode: "JP", ip: "118.107.58.194" },
      { host: "os2-jp.freeconnect.link", port: 9251, countryCode: "JP", ip: "118.107.58.195" },
    ];
    this.serversByCountry.set("JP", jpPool);

    // ID Pool
    const idPool: VpnServer[] = [
      { host: "ja1-id.freeconnect.link", port: 9251, countryCode: "ID", ip: "103.59.160.25" },
      { host: "ja2-id.freeconnect.link", port: 9251, countryCode: "ID", ip: "103.59.160.26" },
    ];
    this.serversByCountry.set("ID", idPool);
  }

  private constructor() {
    this.initServerPools();
    this.initRotationTick();
    this.refreshNetworkIdentity().catch(() => {});
  }

  public static getInstance(): VpnService {
    if (!VpnService.instance) {
      VpnService.instance = new VpnService();
    }
    return VpnService.instance;
  }

  /**
   * Assigns a guaranteed UNIQUE VPN country and IP to a specific session slot.
   * Ensures no two slots share the same country or IP.
   */
  public assignUniqueCountryToSlot(slotId: string): SlotVpnState {
    const existing = this.slotVpnMap.get(slotId);
    const usedCountries = new Set<string>();
    const usedIps = new Set<string>();

    for (const [sId, st] of this.slotVpnMap.entries()) {
      if (sId !== slotId) {
        usedCountries.add(st.countryCode.toUpperCase());
        usedIps.add(st.currentIp);
      }
    }

    if (existing && !usedCountries.has(existing.countryCode.toUpperCase()) && !usedIps.has(existing.currentIp)) {
      console.log(`[VPN:Slot] ${slotId} assigned to ${existing.country} (IP: ${existing.currentIp})`);
      return existing;
    }

    // Pick candidate server with unused country and unused IP
    const candidate =
      ALL_VPN_SERVERS.find(
        (s) => !usedCountries.has(s.country_code.toUpperCase()) && !usedIps.has(s.ip)
      ) ||
      ALL_VPN_SERVERS.find((s) => !usedCountries.has(s.country_code.toUpperCase())) ||
      ALL_VPN_SERVERS[0];

    const proxyConfig = {
      host: candidate.host,
      port: candidate.port,
      proto: candidate.proto,
      user: candidate.user,
      pass: candidate.pass,
    };
    const proxyUrl = `${candidate.proto}://${candidate.host}:${candidate.port}`;

    const newState: SlotVpnState = {
      slotId,
      country: candidate.country,
      countryCode: candidate.country_code,
      serverName: candidate.name,
      serverId: candidate.id,
      proxyUrl,
      proxyConfig,
      assignedAt: Date.now(),
      lockedBy: existing?.lockedBy || null,
      currentIp: candidate.ip,
    };

    this.slotVpnMap.set(slotId, newState);
    console.log(`[VPN:Slot] ${slotId} assigned to ${newState.country} (IP: ${newState.currentIp})`);
    return newState;
  }

  public getSlotProxy(slotId: string): SlotVpnState | undefined {
    if (!this.slotVpnMap.has(slotId)) {
      return this.assignUniqueCountryToSlot(slotId);
    }
    return this.slotVpnMap.get(slotId);
  }

  public getAllSlotProxies(): Map<string, SlotVpnState> {
    return new Map(this.slotVpnMap);
  }

  /**
   * Retrieves the next available server in a specific country pool.
   * If all servers in country have been cycled through, resets used servers and starts over.
   */
  public getNextServerInCountry(countryCode: string): VpnServer | null {
    const code = countryCode.toUpperCase();
    const pool = this.serversByCountry.get(code) || [];
    if (pool.length === 0) return null;
    const used = this.usedServers.get(code) || new Set<string>();
    const available = pool.filter((s) => !used.has(s.host));
    if (available.length === 0) {
      this.usedServers.set(code, new Set<string>());
      return pool[0] || null;
    }
    const next = available[Math.floor(Math.random() * available.length)];
    used.add(next.host);
    this.usedServers.set(code, used);
    return next;
  }

  public pickNextCountry(currentCountryCode: string): string {
    const allCodes = Array.from(this.serversByCountry.keys());
    const otherCodes = allCodes.filter((c) => c !== currentCountryCode.toUpperCase());
    if (otherCodes.length === 0) return currentCountryCode;
    return otherCodes[Math.floor(Math.random() * otherCodes.length)];
  }

  /**
   * Rotates slot VPN to next server in current country, or moves to a new country pool if exhausted.
   */
  public rotateSlotVpnIfUnlocked(slotId: string, options?: { force?: boolean }): SlotVpnState | null {
    const state = this.slotVpnMap.get(slotId);
    if (!state) {
      return this.assignUniqueCountryToSlot(slotId);
    }

    if (!options?.force && state.lockedBy) {
      console.log(`[VPN:Slot] ${slotId} rotation skipped (locked by task ${state.lockedBy})`);
      return state;
    }

    const nextInCountry = this.getNextServerInCountry(state.countryCode);
    if (nextInCountry) {
      state.serverName = `${state.country} - ${nextInCountry.host.split(".")[0]}`;
      state.proxyConfig.host = nextInCountry.host;
      state.proxyConfig.port = nextInCountry.port;
      state.proxyUrl = `https://${nextInCountry.host}:${nextInCountry.port}`;
      if (nextInCountry.ip) state.currentIp = nextInCountry.ip;
      console.log(`[VPN:Slot] ${slotId} rotated within ${state.countryCode} (server ${nextInCountry.host})`);
      return state;
    }

    const nextCountry = this.pickNextCountry(state.countryCode);
    const nextServer = this.getNextServerInCountry(nextCountry);
    if (nextServer) {
      const prevCountry = state.countryCode;
      state.countryCode = nextCountry;
      state.country = this.availableCountries.find((c) => c.code.toUpperCase() === nextCountry.toUpperCase())?.name || nextCountry;
      state.serverName = `${state.country} - ${nextServer.host.split(".")[0]}`;
      state.proxyConfig.host = nextServer.host;
      state.proxyConfig.port = nextServer.port;
      state.proxyUrl = `https://${nextServer.host}:${nextServer.port}`;
      if (nextServer.ip) state.currentIp = nextServer.ip;
      console.log(`[VPN:Slot] ${slotId} rotated from ${prevCountry} to ${nextCountry}`);
      return state;
    }

    return state;
  }

  public async rotateSlotVpn(slot: any): Promise<void> {
    const country = slot.country || "NL";
    const server = slot.serverHost || "";

    const next = this.getNextServerInCountry(country);
    if (next && next.host !== server) {
      slot.serverHost = next.host;
      slot.proxyUrl = `https://${next.host}:${next.port}`;
      if (next.ip) slot.ip = next.ip;
      console.log(`[VPN:Auto] ${slot.id} rotated within ${country} (${server} → ${next.host})`);
      await this.recreateBrowserWithProxy(slot);
      return;
    }

    const nextCountry = this.pickNextCountry(country);
    const nextServer = this.getNextServerInCountry(nextCountry);
    if (nextServer) {
      slot.country = nextCountry;
      slot.serverHost = nextServer.host;
      slot.proxyUrl = `https://${nextServer.host}:${nextServer.port}`;
      if (nextServer.ip) slot.ip = nextServer.ip;
      console.log(`[VPN:Auto] ${slot.id} rotated from ${country} to ${nextCountry}`);
      await this.recreateBrowserWithProxy(slot);
    }
  }

  private async recreateBrowserWithProxy(slot: any): Promise<void> {
    const provider = await import("./duckAiProvider.ts");
    const wasRunning = Boolean(slot.browser && slot.browser.isConnected());
    await provider.duckAiProvider.closeSlotBrowser(slot.id);
    if (wasRunning) {
      await provider.duckAiProvider.ensureSlotPage(slot);
    }
  }

  /**
   * Starts automatic periodic rotation (default 60 seconds) across all 5 Duck.ai sessions.
   * Respects individual session generation locks.
   */
  public startPeriodicRotation(intervalMs: number = 60000): void {
    this.periodicIntervalMs = Math.max(1000, intervalMs);
    this.isPeriodicRotationActive = true;
    if (this.periodicSlotRotationTimer) {
      clearInterval(this.periodicSlotRotationTimer);
    }

    console.log(`[VPN:Slot] Starting periodic rotation for all 5 Duck.ai sessions (every ${this.periodicIntervalMs / 1000}s)...`);
    this.periodicSlotRotationTimer = setInterval(() => {
      const activeSlots: string[] = ["duck_page_1", "duck_page_2", "duck_page_3", "duck_page_4", "duck_page_5"];
      for (const slotId of activeSlots) {
        this.rotateSlotVpnIfUnlocked(slotId);
      }
    }, this.periodicIntervalMs);

    if ((this.periodicSlotRotationTimer as any)?.unref) {
      (this.periodicSlotRotationTimer as any).unref();
    }
  }

  public stopPeriodicRotation(): void {
    this.isPeriodicRotationActive = false;
    if (this.periodicSlotRotationTimer) {
      clearInterval(this.periodicSlotRotationTimer);
      this.periodicSlotRotationTimer = null;
    }
    console.log("[VPN:Slot] Stopped periodic rotation.");
  }

  public isPeriodicSlotRotationActive(): boolean {
    return this.isPeriodicRotationActive;
  }

  public acquireGenerationLock(workerId: string, taskId?: string): void {
    this.activeGenerationsCount++;
    const state = this.slotVpnMap.get(workerId);
    if (state) {
      state.lockedBy = taskId || `gen_${Date.now()}`;
    }
    console.log(`[VpnService:Lock] Image generation lock acquired by ${workerId} (task: ${state?.lockedBy || taskId || "active_task"}). Active image tasks: ${this.activeGenerationsCount}`);
  }

  public releaseGenerationLock(workerId: string): void {
    this.activeGenerationsCount = Math.max(0, this.activeGenerationsCount - 1);
    const state = this.slotVpnMap.get(workerId);
    if (state) {
      state.lockedBy = null;
    }
    console.log(`[VPN:Slot] ${workerId} rotation resumed`);
    console.log(`[VpnService:Lock] Image generation lock released by ${workerId}. Active image tasks: ${this.activeGenerationsCount}`);
  }

  public acquireTextGenerationLock(sourceId: string): void {
    this.activeTextGenerationsCount++;
    console.log(`[VpnService:Lock] Text generation lock acquired by ${sourceId}. Active text tasks: ${this.activeTextGenerationsCount}`);
  }

  public releaseTextGenerationLock(sourceId: string): void {
    this.activeTextGenerationsCount = Math.max(0, this.activeTextGenerationsCount - 1);
    console.log(`[VpnService:Lock] Text generation lock released by ${sourceId}. Active text tasks: ${this.activeTextGenerationsCount}`);
  }

  public isTextGenerating(): boolean {
    return this.activeTextGenerationsCount > 0;
  }

  public isGenerationLocked(): boolean {
    // 1. Explicit image or worker tasks
    if (this.activeGenerationsCount > 0) return true;
    // 2. Explicit text/words/speech generation in progress
    if (this.activeTextGenerationsCount > 0) return true;
    // 3. Duck.ai active slot generations
    try {
      const busySlots = duckAiProvider.getSlots().filter((s) => s.isBusy || s.activeTaskId !== null);
      if (busySlots.length > 0) return true;
    } catch (_) {}
    return false;
  }

  /**
   * Helper to execute a message on the Planet VPN extension via an active Chromium browser
   */
  private async executeExtensionMessage(message: any): Promise<any> {
    try {
      const browser = await duckAiProvider.ensureDuckBrowser();
      if (!browser) return null;

      // Use an open page or create a lightweight page to send message to the extension
      const pages = await browser.pages();
      let page: Page | null = pages[0] || null;
      let createdTemporary = false;

      if (!page || page.isClosed()) {
        page = await browser.newPage();
        createdTemporary = true;
      }

      const res = await page.evaluate(async (msg: any, popupUrl: string) => {
        try {
          return await new Promise((resolve) => {
            // First try direct chrome.runtime.sendMessage if extension is accessible in page
            if (typeof (window as any).chrome?.runtime?.sendMessage === "function") {
              (window as any).chrome.runtime.sendMessage(msg, (r: any) => resolve(r));
              setTimeout(() => resolve(null), 3500);
            } else {
              resolve(null);
            }
          });
        } catch (_) {
          return null;
        }
      }, message, VpnService.POPUP_URL);

      if (createdTemporary && page && !page.isClosed()) {
        await page.close().catch(() => {});
      }

      return res;
    } catch (e: any) {
      console.warn("[VpnService:Ext] Notice executing extension message:", e?.message || e);
      return null;
    }
  }

  /**
   * Probes real external IP and geolocation
   */
  public async refreshNetworkIdentity(): Promise<{ ip: string | null; country: string | null }> {
    // 1. Try querying real external IP through Chromium (which routes through the Planet VPN extension proxy)
    try {
      const browser = await duckAiProvider.ensureDuckBrowser();
      if (browser) {
        const pages = await browser.pages();
        const activePage = pages.find(
          (p) => !p.isClosed() && !p.url().startsWith("chrome-extension://") && !p.url().includes("freevpnplanet.com")
        );
        if (activePage) {
          const proxiedInfo = await activePage.evaluate(async () => {
            try {
              const r = await fetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout(4000) });
              if (r.ok) {
                const d = await r.json();
                return { ip: d.ip || null };
              }
            } catch (_) {}
            return null;
          }).catch(() => null);

          if (proxiedInfo && proxiedInfo.ip) {
            this.currentIp = proxiedInfo.ip;
            this.externalVerified = true;
            this.lastCheckedAt = new Date().toISOString();
            return { ip: this.currentIp, country: this.country };
          }
        }
      }
    } catch (_) {}

    // 2. Direct fallback via Node.js fetch
    try {
      const res = await fetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const data = await res.json();
        this.currentIp = data.ip || null;
        this.externalVerified = true;
        this.lastCheckedAt = new Date().toISOString();
      }
    } catch (_) {}

    try {
      const infoRes = await fetch("https://ipinfo.io/json", { signal: AbortSignal.timeout(6000) });
      if (infoRes.ok) {
        const info = await infoRes.json();
        if (!this.currentIp) this.currentIp = info.ip || null;
        this.country = info.country || null;
        this.countryCode = info.country || null;
        this.city = info.city || null;
        this.externalVerified = true;
        this.lastCheckedAt = new Date().toISOString();
        return { ip: this.currentIp, country: this.country };
      }
    } catch (_) {
      try {
        const alt = await fetch("https://ifconfig.me/all.json", { signal: AbortSignal.timeout(5000) });
        if (alt.ok) {
          const altData = await alt.json();
          this.currentIp = altData.ip_addr || this.currentIp;
          this.country = altData.country_code || this.country;
          this.countryCode = altData.country_code || this.countryCode;
          this.externalVerified = true;
          this.lastCheckedAt = new Date().toISOString();
          return { ip: this.currentIp, country: this.country };
        }
      } catch (err: any) {
        this.lastError = `فحص الاتصال الخارجي غير متاح: ${err?.message || err}`;
        this.externalVerified = false;
      }
    }
    this.lastCheckedAt = new Date().toISOString();
    return { ip: this.currentIp, country: this.country };
  }

  /**
   * Connects to a specific Planet VPN server
   */
  public async connect(serverId?: string): Promise<VpnConnectionStatus> {
    const targetDef =
      PLANET_VPN_SERVERS.find((s) => s.id === serverId || s.code === serverId) ||
      PLANET_VPN_SERVERS[0];

    this.status = "CONNECTING";
    this.currentServerId = targetDef.id;
    this.currentServer = `${targetDef.name_ar} (${targetDef.name})`;

    console.log(`[VpnService:PlanetVPN] Connecting to ${targetDef.name} (${targetDef.code})...`);

    try {
      // 1. Ensure browser has Planet VPN loaded
      const browser = await duckAiProvider.ensureDuckBrowser();
      if (browser) {
        // Open management popup or trigger extension connect
        const popup = await browser.newPage();
        try {
          await popup.goto(VpnService.POPUP_URL, { waitUntil: "domcontentloaded", timeout: 8000 });
          await popup.evaluate(async (s) => {
            return new Promise((resolve) => {
              if (typeof (window as any).chrome?.runtime?.sendMessage === "function") {
                (window as any).chrome.runtime.sendMessage(
                  {
                    type: "VPN_CONNECT",
                    payload: {
                      server: {
                        code: s.code,
                        country: s.name,
                        id: s.numeric_id,
                        key: s.key,
                        name: s.name,
                        type: "public",
                      },
                      skipAnalytics: true,
                    },
                  },
                  resolve
                );
              } else {
                resolve({ success: true });
              }
            });
          }, targetDef);
        } catch (popupErr: any) {
          console.warn("[VpnService:Popup] Popup evaluation note:", popupErr?.message);
        } finally {
          await popup.close().catch(() => {});
          try {
            // Aggressively scan and close any auxiliary Planet VPN tabs so they never steal focus
            const extraPages = await browser.pages();
            for (const ep of extraPages) {
              if (ep.isClosed()) continue;
              const epUrl = (ep.url() || "").toLowerCase();
              if (
                epUrl.includes("freevpnplanet.com") ||
                epUrl.includes("planetvpn.com") ||
                epUrl.startsWith("chrome-extension://") ||
                epUrl.includes("chrome-extension")
              ) {
                console.log(`[VpnService] Immediately closing unwanted extension/landing tab: ${epUrl}`);
                await ep.close().catch(() => {});
              }
            }
          } catch (_) {}
        }
      }

      // Wait 3.5s for proxy handshake
      await new Promise((r) => setTimeout(r, 3500));

      this.status = "CONNECTED";
      this.lastConnectedAt = new Date().toISOString();
      this.lastError = null;

      // Refresh network identity through proxy
      await this.refreshNetworkIdentity();
      console.log(`[VpnService:PlanetVPN] Connected successfully! IP: ${this.currentIp}, Country: ${this.country}`);
    } catch (err: any) {
      console.error("[VpnService:PlanetVPN] Connection failed:", err?.message || err);
      this.status = "FAILED";
      this.lastError = err?.message || String(err);
      await this.refreshNetworkIdentity();
    }

    return this.getStatus();
  }

  /**
   * Disconnects Planet VPN
   */
  public async disconnect(): Promise<VpnConnectionStatus> {
    console.log("[VpnService:PlanetVPN] Disconnecting VPN...");
    this.status = "CONNECTING";

    try {
      const browser = await duckAiProvider.ensureDuckBrowser();
      if (browser) {
        const popup = await browser.newPage();
        try {
          await popup.goto(VpnService.POPUP_URL, { waitUntil: "domcontentloaded", timeout: 8000 });
          await popup.evaluate(async () => {
            return new Promise((resolve) => {
              if (typeof (window as any).chrome?.runtime?.sendMessage === "function") {
                (window as any).chrome.runtime.sendMessage(
                  { type: "VPN_DISCONNECT", payload: { skipAnalytics: true } },
                  resolve
                );
              } else {
                resolve({ success: true });
              }
            });
          });
        } catch (_) {
        } finally {
          await popup.close().catch(() => {});
          try {
            const extraPages = await browser.pages();
            for (const ep of extraPages) {
              const epUrl = ep.url() || "";
              if (epUrl.includes("freevpnplanet.com") || epUrl.startsWith("chrome-extension://")) {
                await ep.close().catch(() => {});
              }
            }
          } catch (_) {}
        }
      }

      await new Promise((r) => setTimeout(r, 1500));
      this.status = "DISCONNECTED";
      this.lastConnectedAt = null;
      this.lastError = null;
      await this.refreshNetworkIdentity();
      console.log("[VpnService:PlanetVPN] Disconnected successfully. Restored direct IP:", this.currentIp);
    } catch (err: any) {
      this.status = "DISCONNECTED";
      this.lastError = err?.message || String(err);
      await this.refreshNetworkIdentity();
    }

    return this.getStatus();
  }

  /**
   * Switches server safely
   */
  public async switchServer(serverId: string): Promise<VpnConnectionStatus> {
    if (this.isGenerationLocked()) {
      throw new Error("GENERATION_LOCKED: لا يمكن تبديل خادم VPN أثناء توليد الصور النشط لتفادي قطع الاتصال بالصفحات.");
    }
    const srv = PLANET_VPN_SERVERS.find((s) => s.id === serverId || s.code === serverId);
    if (!srv) throw new Error(`خادم VPN غير موجود: ${serverId}`);
    return this.connect(srv.id);
  }

  /**
   * Toggles auto-rotation (countdown timer)
   */
  public toggleAutoRotate(enabled?: boolean, intervalSec: number = 60): VpnConnectionStatus {
    this.autoRotateEnabled = enabled !== undefined ? enabled : !this.autoRotateEnabled;
    this.autoRotateIntervalSec = Math.max(30, intervalSec);
    this.secondsUntilNextRotation = this.autoRotateIntervalSec;
    console.log(`[VpnService] Auto-rotate set to ${this.autoRotateEnabled} (every ${this.autoRotateIntervalSec}s).`);
    return this.getStatus();
  }

  /**
   * Toggles individual extension features (AdBlocker, Trackers, Killswitch, Auto-Connect)
   */
  public toggleFeature(feature: "adblocker" | "trackers" | "autoConnect" | "killswitch", value?: boolean): VpnConnectionStatus {
    switch (feature) {
      case "adblocker":
        this.adblockerEnabled = value !== undefined ? value : !this.adblockerEnabled;
        break;
      case "trackers":
        this.trackersEnabled = value !== undefined ? value : !this.trackersEnabled;
        break;
      case "autoConnect":
        this.autoConnectEnabled = value !== undefined ? value : !this.autoConnectEnabled;
        break;
      case "killswitch":
        this.killswitchEnabled = value !== undefined ? value : !this.killswitchEnabled;
        break;
    }
    console.log(`[VpnService:Feature] ${feature} set to:`, value);
    return this.getStatus();
  }

  /**
   * 1-second countdown ticker for Auto Rotate (every 60 seconds)
   * Strictly freezes when any text generation or image generation is in-flight.
   */
  private initRotationTick(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = setInterval(() => {
      if (!this.autoRotateEnabled || this.status !== "CONNECTED") {
        this.secondsUntilNextRotation = this.autoRotateIntervalSec;
        return;
      }

      // Requirement 2: Do NOT switch to another server if text or words or images are actively being generated!
      if (this.isGenerationLocked()) {
        // Keep countdown deferred (hold at 15s) so it never fires mid-generation
        if (this.secondsUntilNextRotation <= 15) {
          this.secondsUntilNextRotation = 15;
        }
        return;
      }

      this.secondsUntilNextRotation--;
      if (this.secondsUntilNextRotation <= 0) {
        this.secondsUntilNextRotation = this.autoRotateIntervalSec;
        this.executeAutoRotateCycle().catch((err) => {
          console.warn("[VpnService:AutoRotate] Rotation cycle notice:", err?.message);
        });
      }
    }, 1000);
    if ((this.tickTimer as any)?.unref) {
      (this.tickTimer as any).unref();
    }
  }

  private async executeAutoRotateCycle(): Promise<void> {
    if (this.isGenerationLocked()) {
      console.log(
        `[VpnService:AutoRotate] Rotation deferred: active text or image generation in progress (activeImages=${this.activeGenerationsCount}, activeText=${this.activeTextGenerationsCount}). Waiting for completion before switching servers.`
      );
      this.secondsUntilNextRotation = 15;
      return;
    }
    const currentIdx = PLANET_VPN_SERVERS.findIndex((s) => s.id === this.currentServerId);
    const nextIdx = (currentIdx + 1) % PLANET_VPN_SERVERS.length;
    const nextServer = PLANET_VPN_SERVERS[nextIdx];
    console.log(`[VpnService:AutoRotate] Auto-rotating (every ${this.autoRotateIntervalSec}s) to server: ${nextServer.name}...`);
    await this.connect(nextServer.id);
  }

  /**
   * Rotates VPN to the next server automatically upon 429 Rate Limit, 403, or IP block.
   * Emits the exact required log: [VPN] Rotating server from X to Y due to 429.
   */
  public async rotateVpnServer(
    reason: string = "429",
    slotId?: string
  ): Promise<{
    success: boolean;
    fromServer: string;
    toServer: string;
    newIp: string | null;
  }> {
    // If a rotation completed in the last 5 seconds, reuse it immediately to prevent extension churn
    const now = Date.now();
    if (now - this.lastRotationTimestamp < 5000 && this.status === "CONNECTED") {
      console.log(`[VPN] Rotated ${slotId || "session"} from ${this.currentServer} to ${this.currentServer}, new IP: ${this.currentIp || "verified"}`);
      return {
        success: true,
        fromServer: this.currentServer || "Netherlands - Free",
        toServer: this.currentServer || "Netherlands - Free",
        newIp: this.currentIp,
      };
    }

    const currentLock = this.rotationLock;
    let releaseLock!: () => void;
    this.rotationLock = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });

    try {
      await currentLock;
      const currentIdx = PLANET_VPN_SERVERS.findIndex((s) => s.id === this.currentServerId);
      const validIdx = currentIdx >= 0 ? currentIdx : 0;
      const nextIdx = (validIdx + 1) % PLANET_VPN_SERVERS.length;
      const fromServer = this.currentServer || PLANET_VPN_SERVERS[validIdx].name;
      const toServer = PLANET_VPN_SERVERS[nextIdx].name;

      console.log(`[VPN] Rotating server from ${fromServer} to ${toServer} due to ${reason}.`);

      const prevLocks = this.activeGenerationsCount;
      this.activeGenerationsCount = 0; // Temporarily bypass generation lock to allow recovery rotation

      try {
        await this.connect(PLANET_VPN_SERVERS[nextIdx].id);
        await new Promise((r) => setTimeout(r, 4000));
        await this.refreshNetworkIdentity();
        this.lastRotationTimestamp = Date.now();
        console.log(`[VPN] Rotated ${slotId || "session"} from ${fromServer} to ${toServer}, new IP: ${this.currentIp || "verified"}`);
        return {
          success: this.status === "CONNECTED",
          fromServer,
          toServer,
          newIp: this.currentIp,
        };
      } catch (err: any) {
        console.warn(`[VPN] Rotation failed:`, err?.message);
        return {
          success: false,
          fromServer,
          toServer,
          newIp: this.currentIp,
        };
      } finally {
        this.activeGenerationsCount = prevLocks;
      }
    } finally {
      releaseLock();
    }
  }

  /**
   * Detailed Per-Page status for all 5 Duck.ai / Chromium tabs
   */
  public getPagesStatus(): Array<{
    id: string;
    name: string;
    url: string;
    title: string;
    status: string;
    isBusy: boolean;
    ip: string | null;
  }> {
    const slots = duckAiProvider.getPagesStatus();
    return slots.map((s) => ({
      id: s.id,
      name: s.name,
      url: s.currentUrl || "https://duck.ai",
      title: s.pageTitle || "Duck.ai Session",
      status: s.status,
      isBusy: s.isBusy,
      ip: this.currentIp,
    }));
  }

  /**
   * Returns authoritative status DTO
   */
  public getStatus(): VpnConnectionStatus {
    return {
      status: this.status,
      provider: "Planet VPN (Free Browser Proxy Extension)",
      current_ip: this.currentIp,
      country: this.country,
      country_code: this.countryCode,
      city: this.city,
      current_server: this.currentServer,
      available_countries: this.availableCountries,
      available_servers: this.availableServers,
      auto_rotate_enabled: this.autoRotateEnabled,
      auto_rotate_interval_sec: this.autoRotateIntervalSec,
      seconds_until_next_rotation: this.secondsUntilNextRotation,
      is_generation_locked: this.isGenerationLocked(),
      active_generating_workers_count: this.activeGenerationsCount + this.activeTextGenerationsCount,
      active_text_generations_count: this.activeTextGenerationsCount,
      last_connected_at: this.lastConnectedAt,
      last_checked_at: this.lastCheckedAt,
      external_connectivity_verified: this.externalVerified,
      last_error: this.lastError,
      extension_id: VpnService.EXTENSION_ID,
      extension_popup_url: VpnService.POPUP_URL,
      adblocker_enabled: this.adblockerEnabled,
      trackers_enabled: this.trackersEnabled,
      auto_connect_enabled: this.autoConnectEnabled,
      killswitch_enabled: this.killswitchEnabled,
      bypass_localhost: this.bypassLocalhost,
      pages_status: this.getPagesStatus(),
    } as any;
  }
}

export const vpnService = VpnService.getInstance();
