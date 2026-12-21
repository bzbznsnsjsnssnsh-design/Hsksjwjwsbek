import axios from "axios";


export const AUTHORITATIVE_CO_CREATOR_URL =
  "https://aistudio.google.com/apps/bundled/proactive_co_creator?showPreview=true&fullscreenApplet=true";

export const PROACTIVE_CO_CREATOR_URL = AUTHORITATIVE_CO_CREATOR_URL;

export const GOOGLE_FLOW_URL = "https://flow.google.com/";

export const PRIMARY_CO_CREATOR_TAB_ID = "tab_primary_co_creator";

export const GOOGLE_ACCOUNT_CHOOSER_URL =
  `https://accounts.google.com/AccountChooser?continue=${encodeURIComponent(AUTHORITATIVE_CO_CREATOR_URL)}`;

export interface ChromiumTabRecord {
  id: string;
  url: string;
  title: string;
  isPrimary?: boolean;
  isPinned?: boolean;
  isProactive: boolean;
  isGoogle: boolean;
  isLoading: boolean;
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

export interface DiagnosticsReport {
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
}

export async function fetchProactiveStatusApi(): Promise<ProactiveBrowserStatus> {
  const res = await axios.get("/api/proactive/status", { timeout: 10000 });
  return res.data;
}

export async function fetchProactiveAuditLogsApi(): Promise<{ success: boolean; auditLogs: TabAuditLogEntry[] }> {
  const res = await axios.get("/api/proactive/audit-logs", { timeout: 10000 });
  return res.data;
}

export async function launchProactiveBrowserApi(url?: string): Promise<{ success: boolean; message: string; status: ProactiveBrowserStatus }> {
  const res = await axios.post("/api/proactive/launch", { url }, { timeout: 35000 });
  return res.data;
}

export async function reconnectProactiveBrowserApi(): Promise<{ success: boolean; message: string; status: ProactiveBrowserStatus }> {
  const res = await axios.post("/api/proactive/reconnect", {}, { timeout: 20000 });
  return res.data;
}

export async function restartProactiveBrowserApi(): Promise<{ success: boolean; message: string; status: ProactiveBrowserStatus }> {
  const res = await axios.post("/api/proactive/browser/restart", {}, { timeout: 35000 });
  return res.data;
}

export async function createProactiveTabApi(_url?: string): Promise<{ success: boolean; tab: ChromiumTabRecord; status: ProactiveBrowserStatus; message: string }> {
  const res = await axios.post("/api/proactive/tabs/new", { url: AUTHORITATIVE_CO_CREATOR_URL }, { timeout: 30000 });
  return res.data;
}

export async function switchProactiveTabApi(tabId: string): Promise<{ success: boolean; tab: ChromiumTabRecord; status: ProactiveBrowserStatus; message: string }> {
  const res = await axios.post("/api/proactive/tabs/switch", { tabId }, { timeout: 15000 });
  return res.data;
}

export async function closeProactiveTabApi(tabId: string): Promise<{ success: boolean; nextActiveTabId: string | null; status: ProactiveBrowserStatus; message: string }> {
  const res = await axios.post("/api/proactive/tabs/close", { tabId }, { timeout: 15000 });
  return res.data;
}

export async function navigateProactiveTabApi(tabId: string, url: string): Promise<{ success: boolean; tab: ChromiumTabRecord; status: ProactiveBrowserStatus; message: string }> {
  const res = await axios.post("/api/proactive/tabs/navigate", { tabId, url }, { timeout: 30000 });
  return res.data;
}

export async function reloadProactiveTabApi(tabId: string): Promise<{ success: boolean; tab: ChromiumTabRecord; status: ProactiveBrowserStatus; message: string }> {
  const res = await axios.post("/api/proactive/tabs/reload", { tabId }, { timeout: 25000 });
  return res.data;
}

export async function openProactiveCoCreatorApi(): Promise<{ success: boolean; tab: ChromiumTabRecord; created: boolean; status: ProactiveBrowserStatus; message: string }> {
  const res = await axios.post("/api/proactive/open-co-creator", {}, { timeout: 35000 });
  return res.data;
}

export async function switchFlowCoCreatorTabsApi(target?: "flow" | "cocreator" | "toggle"): Promise<{
  success: boolean;
  targetMode: "flow" | "cocreator";
  targetUrl: string;
  tabs: ChromiumTabRecord[];
  status: ProactiveBrowserStatus;
  message: string;
}> {
  const res = await axios.post("/api/proactive/tabs/switch-flow-cocreator", { target }, { timeout: 50000 });
  return res.data;
}

export async function openGoogleLoginApi(): Promise<{ success: boolean; tab: ChromiumTabRecord; created: boolean; status: ProactiveBrowserStatus; message: string }> {
  const res = await axios.post("/api/proactive/open-google-login", {}, { timeout: 30000 });
  return res.data;
}

export async function startProjectGoogleLoginSessionApi(): Promise<{
  success: boolean;
  tab: ChromiumTabRecord;
  status: ProactiveBrowserStatus;
  message: string;
}> {
  const res = await axios.post("/api/proactive/login/start-project-session", {}, { timeout: 35000 });
  return res.data;
}

export async function completeAndVerifyLoginApi(): Promise<{
  success: boolean;
  session: GoogleSessionStatusResult;
  reloadedCount: number;
  currentUrl: string;
  status: ProactiveBrowserStatus;
  message: string;
}> {
  const res = await axios.post("/api/proactive/login/complete-and-verify", {}, { timeout: 30000 });
  return res.data;
}

export async function importGoogleCookiesApi(cookies: string | any[]): Promise<{
  success: boolean;
  count: number;
  hasGoogleAuth: boolean;
  session: GoogleSessionStatusResult;
  reloadedCount: number;
  status: ProactiveBrowserStatus;
  message: string;
}> {
  const res = await axios.post("/api/proactive/cookies/import", { cookies }, { timeout: 25000 });
  return res.data;
}

export async function clearGoogleSessionApi(): Promise<{
  success: boolean;
  message: string;
  session: GoogleSessionStatusResult;
  status: ProactiveBrowserStatus;
}> {
  const res = await axios.post("/api/proactive/session/clear", {}, { timeout: 20000 });
  return res.data;
}

export async function verifyGoogleSessionApi(): Promise<{ success: boolean; googleSession: GoogleSessionStatusResult; status: ProactiveBrowserStatus; message: string }> {
  const res = await axios.post("/api/proactive/verify-google-session", {}, { timeout: 20000 });
  return res.data;
}

export async function reloadGoogleTabsApi(): Promise<{ success: boolean; reloadedCount: number; status: ProactiveBrowserStatus; message: string }> {
  const res = await axios.post("/api/proactive/reload-google-tabs", {}, { timeout: 25000 });
  return res.data;
}

export async function saveProactiveTabsApi(): Promise<{ success: boolean; savedTabsCount: number; message: string }> {
  const res = await axios.post("/api/proactive/save-tabs", {}, { timeout: 10000 });
  return res.data;
}

export async function restoreProactiveTabsApi(): Promise<{ success: boolean; restoredCount: number; status: ProactiveBrowserStatus; message: string }> {
  const res = await axios.post("/api/proactive/restore-tabs", {}, { timeout: 35000 });
  return res.data;
}

export async function dispatchProactivePromptApi(
  prompt: string,
  submit: boolean = false,
  targetTabId?: string
): Promise<PromptDispatchResult> {
  const res = await axios.post("/api/proactive/dispatch-prompt", { prompt, submit, targetTabId }, { timeout: 20000 });
  return res.data;
}

export async function signOutGoogleApi(): Promise<{ success: boolean; message: string; status: ProactiveBrowserStatus }> {
  const res = await axios.post("/api/proactive/sign-out", {}, { timeout: 15000 });
  return res.data;
}

export async function fetchDiagnosticsReportApi(): Promise<{ success: boolean; report: DiagnosticsReport }> {
  const res = await axios.get("/api/proactive/diagnostics", { timeout: 15000 });
  return res.data;
}

export async function clearErrorsApi(): Promise<{ success: boolean; message: string }> {
  const res = await axios.post("/api/proactive/clear-errors", {}, { timeout: 10000 });
  return res.data;
}

export interface GeminiSessionStatus {
  isSignedIn: boolean;
  hasCookies: boolean;
  cookiesCount: number;
  sessionId?: string | null;
  buildLabel?: string | null;
  details: string;
  verifiedAt: number;
}

export async function fetchGeminiSessionStatusApi(): Promise<{ success: boolean; session: GeminiSessionStatus }> {
  const res = await axios.get("/api/proactive/gemini-session/status", { timeout: 15000 });
  return res.data;
}

export async function importGeminiCookiesApi(cookies: string): Promise<{
  success: boolean;
  cookiesCount: number;
  session: GeminiSessionStatus;
  message: string;
}> {
  const res = await axios.post("/api/proactive/gemini-session/import-and-verify", { cookies }, { timeout: 25000 });
  return res.data;
}

export async function clearGeminiSessionApi(): Promise<{ success: boolean; message: string }> {
  const res = await axios.post("/api/proactive/gemini-session/clear", {}, { timeout: 15000 });
  return res.data;
}

export const DEFAULT_PROACTIVE_CO_CREATOR_COOKIES = `# Netscape HTTP Cookie File
# https://curl.haxx.se/rfc/cookie_spec.html
# This is a generated file! Do not edit.

.aistudio.google.com\tTRUE\t/\tFALSE\t1808834392\t_ga\tGA1.1.1064337444.1789916177
.aistudio.google.com\tTRUE\t/\tFALSE\t1797692177\t_gcl_au\t1.1.2049619646.1789916177
.aistudio.google.com\tTRUE\t/\tFALSE\t1808834392\t_ga_RJSPDF5Y0Q\tGS2.1.s1793282392$o39$g1$t1793282392$j60$l0$h0
.aistudio.google.com\tTRUE\t/\tFALSE\t1808834393\t_ga_P1DBVKWT6V\tGS2.1.s1793282392$o39$g1$t1793282392$j60$l0$h1575361335
flow.google.com\tFALSE\t/\tTRUE\t1808381837\tOSID\tg.a000EAkQy-GapPHO4TqWZp7aOLPuvYkDeNMeLtsaN8PFm0P8S-kV3EVQttYtAHB91RIx6Fx5LwACgYKAe4SARISFQHGX2MiKXCdOhF-EMjYtnvEt7oFBRoVAUF8yKoJRfdNOcrnfZYsPe1s3hKX0076
flow.google.com\tFALSE\t/\tTRUE\t1808381837\t__Secure-OSID\tg.a000EAkQy-GapPHO4TqWZp7aOLPuvYkDeNMeLtsaN8PFm0P8S-kV7HjqEr2EUfuKdZnRNzqQyQACgYKAZMSARISFQHGX2MipL7swgwZtMqRmeYwehwmLRoVAUF8yKr9faXdFZuXFm0uBfcUDCMn0076
.google.com\tTRUE\t/\tFALSE\t1808127203\tSID\tg.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lAXCHOXt4rzOTmfgVRQ84m2gACgYKAXASARISFQHGX2MiCnaSl83mSUJ_WndCKB2g1xoVAUF8yKqLheaci3q7hErZEyk0TOdQ0076
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-1PSID\tg.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lANEqr4rQRl9HDXsWH-RkW9gACgYKAV0SARISFQHGX2Mi8gKjeLys4HkkxomgV_9QPhoVAUF8yKr-4_Br42iX-Df_Koiih_M00076
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-3PSID\tg.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lAaslGce8DhlMKtDhSKpvG6QACgYKAb8SARISFQHGX2MiTR01xh0VwNbK_Y5yodSsghoVAUF8yKrXJeeWsf_RZjPnFCb7Mw8D0076
.google.com\tTRUE\t/\tFALSE\t1808127203\tHSID\tAUeI1sqk9zcePXt_N
.google.com\tTRUE\t/\tTRUE\t1808127203\tSSID\tAiLhZpQL0_YCtpb6i
.google.com\tTRUE\t/\tFALSE\t1808127203\tAPISID\tqXclQ1ODB5JahNG3/ACuwn6pKPTas7dkXu
.google.com\tTRUE\t/\tTRUE\t1808127203\tSAPISID\tDW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-1PAPISID\tDW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-3PAPISID\tDW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com\tTRUE\t/\tFALSE\t1808819287\tSEARCH_SAMESITE\tCgQIk6IB
.google.com\tTRUE\t/\tTRUE\t1808127097\tAEC\tAaa9EJr_AwHHUxn5bpd3mYVj2Dy0K32Bm1LFgXQsM9LUxG71MWL871fSdQ
.google.com\tTRUE\t/\tTRUE\t1808834381\tNID\tCpUDCAESxwIBM9AglyHlmev0URi9mia1DtAHgWKM1nSX1rjhvbupG4z9cqW8s7V3co3vLjj_4ZbYGiQavj7_ZY6xBMp6CwxpnYzSx5IyEESGtQUINt5Td3UttrckWXG15o4tXDh4MmzSV9BXqD5BoJxVBS1KD-e6TRfegTvb15DJO-9sl_Esjw-fojXolas6ltnxIktBRl2gXSRVULwnG-wzr7zH-njS9_HWf6gvDHsUmuLMCqt7w0PhD0nA1xbGKoMzgi0n5u2a6zFSP-BATBSLMrTFq273r52fJ4jieHzuve2VdPmUblS51U51TV77Y05bHJ3FeclBfo_zGZ5Y9a2P7AneDxCn0zi3CHrOZ3-wyRs8DhjQi0PdGJtzjAFed3vYM4t1eNjrd3zH509MZe10GWo37E3Fv0l5dLg_Cy8V9Ps34FJ9r5_ggXMQ3n8oATJFAXBKQs_2rSOEmBAHudyWy6Vt_U5oEL5FyHslqDcfS_sEC4dSAkY26aiJE3jeP8CVE576GQo0XjOy47qAKa6YimD0wPkI
.google.com\tTRUE\t/\tFALSE\t1808834470\tSIDCC\tAPD_SKGENL5HbFmgNZ1KCggr-zV6cBM77bs6tG0LPaEXIESH5AQdftCPmpD9_Le5-HWm3iKpdw
.google.com\tTRUE\t/\tTRUE\t1808834470\t__Secure-1PSIDCC\tAPD_SKErtybfW494ucNkZ627FkSGKJ94C63qDnkLL5_KAgiqa4Bp-G18g_5tTaZIRDz-Q33vaQ
.google.com\tTRUE\t/\tTRUE\t1808834470\t__Secure-3PSIDCC\tAPD_SKG2H4dTzOjDJ9UZEXIUns4rOqOIwap5dbdra0ePHNqLepKeMh8-e_gk2gxWtjOv0WntPBU`;

export const DEFAULT_GOOGLE_FLOW_COOKIES = DEFAULT_PROACTIVE_CO_CREATOR_COOKIES;

export const DEFAULT_GEMINI_SESSION_COOKIES = `# Netscape HTTP Cookie File
# https://curl.haxx.se/rfc/cookie_spec.html
# This is a generated file! Do not edit.

.google.com\tTRUE\t/\tFALSE\t1795849939\tSEARCH_SAMESITE\tCgQI_aAB
.google.com\tTRUE\t/\tTRUE\t1808127097\tAEC\tAaa9EJq7NQk5EACyQbXokWrUjONsmaYOzQMmdOL_5R7YP--v0slzeQ3_cw
.google.com\tTRUE\t/\tFALSE\t1808127203\tSID\tg.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lAXCHOXt4rzOTmfgVRQ84m2gACgYKAXASARISFQHGX2MiCnaSl83mSUJ_WndCKB2g1xoVAUF8yKqLheaci3q7hErZEyk0TOdQ0076
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-1PSID\tg.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lANEqr4rQRl9HDXsWH-RkW9gACgYKAV0SARISFQHGX2Mi8gKjeLys4HkkxomgV_9QPhoVAUF8yKr-4_Br42iX-Df_Koiih_M00076
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-3PSID\tg.a000DwkQy0Cp61oiGmSd85hR5_yy5VH49iBiRW8RgGlQqZjpD4lAaslGce8DhlMKtDhSKpvG6QACgYKAb8SARISFQHGX2MiTR01xh0VwNbK_Y5yodSsghoVAUF8yKrXJeeWsf_RZjPnFCb7Mw8D0076
.google.com\tTRUE\t/\tFALSE\t1808127203\tHSID\tAUeI1sqk9zcePXt_N
.google.com\tTRUE\t/\tTRUE\t1808127203\tSSID\tAiLhZpQL0_YCtpb6i
.google.com\tTRUE\t/\tFALSE\t1808127203\tAPISID\tqXclQ1ODB5JahNG3/ACuwn6pKPTas7dkXu
.google.com\tTRUE\t/\tTRUE\t1808127203\tSAPISID\tDW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-1PAPISID\tDW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.google.com\tTRUE\t/\tTRUE\t1808127203\t__Secure-3PAPISID\tDW4rteVvCKDLl--b/A4LzopsGAoA8AsRei
.gemini.google.com\tTRUE\t/\tTRUE\t1794004111\tCOMPASS\tgemini-pd=CjwACWuJV93jFYb_b6k1ZbZc5AVi75OXfwVJx6huPFdJgLZgT-iphNSBtyIyTho-2Gurv4U86El7hPmdVFUQ2suB1gYaZgAJa4lXWtYn9m50xBWgCtfQs-74ccybUPiHmOB40vIVF-uKlCgUeKHx8FcSnd8De09Qh9B_zrcY5KiOUD_BtNdydcYypptKNdH9cck7cKL9SlRHuLkXcSTAuNAxew_yGLmWpihS9yABMAE:gwus-pd=CjYACWuJV6bdbSKCsd3u60qAkVAfygccGCCfpHkG4CElBKJ49ycMN55fMbrGk3w4rTFjTPKDAK8QkO6J1wYaaAAJa4lXB7GlmY5gjkX1Yxq_vYYjvP_NaR6XTSIZRzrejRaOHofYAbZwIQN4OCVTyWVzIZK-k56bVBow-qstm3RkMqwrw2RvbWtBjGnxKJKxXW_-1S-EyqEsqGDNaAn5cJx7x2H6u5-bIAEwAQ:gwus-pd-hl=CkMACWuJV6-ASF3hCGl6bxgr8JmI7qpIw_9DGldm_JCRcUgL5MjSg8j6ohT2v_SgskJVDk20v-tz0Jdf3xHv3oTQAiRFEJ3TrtYGGm8ACWuJV1ztwE-WYHMdOLlGShp7oXX-FVZDp-J6VqnUF1lK4so9CAzlBCSpJI1wt4Y1-auzy9rP2hVfdEb_aMQWem-xbCKzRJ2bjSjmhWTr6lJxPvURtrwqyrVSvGMrqgokJdfhTxi318yWkrr659MgATAB
.google.com\tTRUE\t/\tTRUE\t1808777947\tNID\tCpADCAESwgIBM9Agl0n7_hixiCW1O718QM5wXKbLFIZCj709hdoVOYWYWslN9pVn8_DmAD3TOJIAJRYhpUoPYLLCDNg7RBDPIWCKZNmO4h7_35rFaaNxHcQA4cc5GVFaiX8eWUppjqqB5JPnJPpL7G_qwICzIIzTlhWT99lHokQLU6ICCJR4Cx4Y3DPhP2qT4WJ1MyUJvTCWP53abrpFxJsZ-oxaMVHFhTdU0ZlgN_DWXz-jsPBZgHM1uSnT5Fcjm1VRQ36rZRUmgClHIFHaQ9ItxAOOKJdciu-TLM2gsW52maL2Gi5A_S9yJZ8UkTJveQAUCrg-U9zrYIlb5SuRST2bN87tzT--0ankcrHd7wVF2y0fRGzlCvdPRzKWCmubn_C-zBmHNvE1QkXsP1PqYlDKcgtS9EyT-vJKDHbOv1FyG3CQCQDWIuJkKAEyRQFwSkLPR4cdKJ9JOOfevz5jJ8MD68C3QsTVOg1npU_ac0QDNPbK2zS6qPHOocmbN6ASFjOX_SnKk_CGfGROd0-VnqKmBQ
.google.com\tTRUE\t/\tFALSE\t1808778024\tSIDCC\tAPD_SKFGZRtJI3I4Wi0rE1Qou8F-WNH-miaGSORXHJ3HPYi1vp2w-B4zKDRdp10dOyzTyDUBdw
.google.com\tTRUE\t/\tTRUE\t1808778024\t__Secure-1PSIDCC\tAPD_SKHgPaWKias9oDUdDIK9HcmF2Zx-Dit9Hz6O6p3-NdvPLwyzRFpPizjpB5e4F5L2hTcEDg
.google.com\tTRUE\t/\tTRUE\t1808778024\t__Secure-3PSIDCC\tAPD_SKGvispgFXxqNTuQJjVIVL9cCrjgu1VqMNXl0vSYhFUOmcmn24c9lPbU1JPrWTjCOlFtHeE`;




// ============================================================================
// CO-CREATOR TASK ENGINE FRONTEND TYPES & APIS
// ============================================================================

export type CoCreatorTaskStatus =
  | "QUEUED"
  | "GENERATING"
  | "DOWNLOADING"
  | "REVIEWING"
  | "REGENERATING"
  | "APPROVED"
  | "FAILED"
  | "BLOCKED";

export interface CoCreatorCandidateReview {
  approved: boolean;
  score: number;
  feedback: string;
  checks: {
    character_consistency: boolean;
    costume_and_weapon: boolean;
    location_match: boolean;
    action_composition: boolean;
    style_consistency: boolean;
    no_text_or_watermarks: boolean;
  };
  failed_checks: string[];
  what_is_correct: string[];
  what_is_missing: string[];
  what_is_different: string[];
  additive_correction?: string;
  reviewed_by_model: string;
  reviewed_at: string;
}

export interface CoCreatorCandidate {
  id: string;
  index: number;
  imageUrl: string;
  localPath: string;
  width: number;
  height: number;
  format: string;
  sizeBytes: number;
  sha256: string;
  geminiReview?: CoCreatorCandidateReview | null;
  status: "PENDING" | "REVIEWING" | "APPROVED" | "REJECTED";
}

export interface CoCreatorTask {
  id: string;
  targetId: string;
  targetType: "ELEMENT" | "LOCATION" | "SCENE";
  targetTitle: string;
  stageId: number;
  prompt: string;
  modelDisplayName?: string;
  stylePreset: string;
  aspectRatio: string;
  resolution?: string;
  references: string[];
  status: CoCreatorTaskStatus;
  tabId?: string;
  concurrencySlot?: number;
  candidates: CoCreatorCandidate[];
  approvedCandidateId?: string | null;
  approvedImageUrl?: string | null;
  attemptCount: number;
  maxAttempts: number;
  createdAt: number;
  updatedAt: number;
  completedAt?: number | null;
  error?: string | null;
  statusMessage?: string;
  batchReview?: any;
  healingHistory?: any[];
}

export async function reviewBatchFourApi(payload: {
  targetId: string;
  targetType?: "ELEMENT" | "LOCATION" | "SCENE";
  targetTitle?: string;
  stageId?: number;
  originalPrompt: string;
  candidates: Array<{
    index: number;
    id: string;
    localPath: string;
    filename?: string;
    sha256?: string;
  }>;
  referenceImagePath?: string;
  visualStyle?: string;
  aspectRatio?: string;
  attemptNumber?: number;
  maxAttempts?: number;
  provider?: "gemini_cookies" | "gemini_api";
  requestId?: string;
}): Promise<{ success: boolean; review: any; trace?: any; error?: string }> {
  const res = await axios.post("/api/proactive/review-batch-four", payload, { timeout: 90000 });
  return res.data;
}

export async function fetchGeminiTrackingTrace(requestId: string): Promise<{ success: boolean; trace?: any; error?: string }> {
  const res = await axios.get(`/api/proactive/tracking/${requestId}`, { timeout: 15000 });
  return res.data;
}

export async function fetchRecentGeminiTraces(): Promise<{ success: boolean; traces?: any[]; error?: string }> {
  const res = await axios.get("/api/proactive/tracking-recent", { timeout: 15000 });
  return res.data;
}

export async function fetchCookieLockStatus(): Promise<{ success: boolean; lock?: any; error?: string }> {
  const res = await axios.get("/api/proactive/lock-status", { timeout: 10000 });
  return res.data;
}


export interface CoCreatorQueueStats {
  total: number;
  queued: number;
  generating: number;
  reviewing: number;
  approved: number;
  failed: number;
  blocked: number;
}

export async function fetchCoCreatorTasksApi(): Promise<{
  success: boolean;
  tasks: CoCreatorTask[];
  concurrency: number;
  stats: CoCreatorQueueStats;
}> {
  const res = await axios.get("/api/proactive/tasks", { timeout: 15000 });
  return res.data;
}

export async function createCoCreatorTaskApi(payload: {
  targetId: string;
  targetType: "ELEMENT" | "LOCATION" | "SCENE";
  targetTitle: string;
  stageId: number;
  prompt: string;
  modelDisplayName?: string;
  stylePreset?: string;
  aspectRatio?: string;
  resolution?: string;
  references?: string[];
}): Promise<{ success: boolean; task: CoCreatorTask; message: string }> {
  const res = await axios.post("/api/proactive/tasks/create", payload, { timeout: 15000 });
  return res.data;
}

export async function runCoCreatorTaskApi(taskId: string): Promise<{ success: boolean; task: CoCreatorTask; message: string }> {
  const res = await axios.post("/api/proactive/tasks/run", { taskId }, { timeout: 60000 });
  return res.data;
}

export async function runAllCoCreatorTasksApi(concurrency?: number): Promise<{ success: boolean; startedCount: number; message: string }> {
  const res = await axios.post("/api/proactive/tasks/run-all", { concurrency }, { timeout: 15000 });
  return res.data;
}

export async function pauseCoCreatorQueueApi(): Promise<{ success: boolean; message: string }> {
  const res = await axios.post("/api/proactive/tasks/pause", {}, { timeout: 10000 });
  return res.data;
}

export async function resumeCoCreatorQueueApi(): Promise<{ success: boolean; message: string }> {
  const res = await axios.post("/api/proactive/tasks/resume", {}, { timeout: 10000 });
  return res.data;
}

export async function cancelCoCreatorTaskApi(taskId: string): Promise<{ success: boolean; message: string }> {
  const res = await axios.post("/api/proactive/tasks/cancel", { taskId }, { timeout: 10000 });
  return res.data;
}

export async function retryCoCreatorTaskApi(taskId: string): Promise<{ success: boolean; message: string }> {
  const res = await axios.post("/api/proactive/tasks/retry", { taskId }, { timeout: 10000 });
  return res.data;
}

export async function approveCoCreatorCandidateApi(taskId: string, candidateId: string): Promise<{ success: boolean; task?: CoCreatorTask; error?: string }> {
  const res = await axios.post("/api/proactive/tasks/approve-candidate", { taskId, candidateId }, { timeout: 10000 });
  return res.data;
}

export async function regenerateCoCreatorCandidateApi(taskId: string, candidateIndex: number, correctivePrompt?: string): Promise<{ success: boolean; task?: CoCreatorTask; candidate?: CoCreatorCandidate; error?: string }> {
  const res = await axios.post("/api/proactive/tasks/regenerate-candidate", { taskId, candidateIndex, correctivePrompt }, { timeout: 20000 });
  return res.data;
}

export async function setCoCreatorConcurrencyApi(concurrency: number): Promise<{ success: boolean; concurrency: number }> {
  const res = await axios.post("/api/proactive/tasks/set-concurrency", { concurrency }, { timeout: 10000 });
  return res.data;
}

