import { Router } from "express";
import fs from "fs";
import path from "path";
import {
  proactiveBrowserManager,
  PROACTIVE_CO_CREATOR_URL,
  AUTHORITATIVE_CO_CREATOR_URL,
  PRIMARY_CO_CREATOR_TAB_ID,
  isDuckAiUrl,
} from "./proactiveBrowserManager.ts";
import { flowBrowserService } from "./flowBrowserService.ts";
import { duckAiProvider } from "./duckAiProvider.ts";
import { fetchGeminiTokensSafely, getCookieSessionLockStatus } from "./googleFlowProvider.ts";
import { geminiCookiesNovelService } from "./geminiCookiesNovelService.ts";
import { geminiRequestTracker } from "./geminiRequestTracker.ts";

export const proactiveCoCreatorRouter = Router();

/**
 * GET /api/proactive/status
 * Returns full status of Chromium, Google session, tabs, and storage profile
 */
proactiveCoCreatorRouter.get("/status", async (_req, res) => {
  try {
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({ success: true, ...status });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/launch
 * Launches or reconnects persistent Chromium browser
 */
proactiveCoCreatorRouter.post("/launch", async (req, res) => {
  try {
    const { url } = req.body || {};
    const targetUrl = url || PROACTIVE_CO_CREATOR_URL;
    flowBrowserService.touchViewerActivity();
    await flowBrowserService.ensureBrowserSession(targetUrl);
    await proactiveBrowserManager.syncWithBrowser(true);
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({ success: true, message: "✓ تم تشغيل متصفح Chromium بنجاح بمجلد الجلسة الدائمة.", status });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل تشغيل المتصفح: ${err?.message}`, "LAUNCH_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/reconnect
 * Reconnects to running Chromium instance
 */
proactiveCoCreatorRouter.post("/reconnect", async (_req, res) => {
  try {
    flowBrowserService.touchViewerActivity();
    await flowBrowserService.ensureBrowserSession();
    await proactiveBrowserManager.syncWithBrowser(true);
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({ success: true, message: "✓ تم إعادة الاتصال بمتصفح Chromium بنجاح.", status });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل إعادة الاتصال: ${err?.message}`, "RECONNECT_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/browser/restart
 * Safely stops Chromium and restarts it using persistent profile
 */
proactiveCoCreatorRouter.post("/browser/restart", async (_req, res) => {
  try {
    await flowBrowserService.stopSession();
    await new Promise((r) => setTimeout(r, 800));
    flowBrowserService.touchViewerActivity();
    await flowBrowserService.ensureBrowserSession(PROACTIVE_CO_CREATOR_URL);
    await proactiveBrowserManager.syncWithBrowser(true);
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({ success: true, message: "✓ تم إعادة تشغيل متصفح Chromium بنجاح مع الحفاظ على البيانات الدائمة.", status });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل إعادة تشغيل المتصفح: ${err?.message}`, "RESTART_BROWSER_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tabs/new
 * Opens a new tab in the persistent Chromium context
 */
proactiveCoCreatorRouter.post("/tabs/new", async (req, res) => {
  try {
    const { url } = req.body || {};
    const targetUrl = url || PROACTIVE_CO_CREATOR_URL;
    flowBrowserService.touchViewerActivity();
    const tab = await proactiveBrowserManager.createTab(targetUrl);
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({ success: true, tab, status, message: `✓ تم فتح علامة تبويب جديدة (${tab.title})` });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل فتح علامة تبويب جديدة: ${err?.message}`, "NEW_TAB_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tabs/switch
 * Switches the active tab
 */
proactiveCoCreatorRouter.post("/tabs/switch", async (req, res) => {
  try {
    const { tabId } = req.body || {};
    if (!tabId) {
      return res.status(400).json({ success: false, error: "معرف علامة التبويب مطلوب." });
    }
    flowBrowserService.touchViewerActivity();
    const tab = await proactiveBrowserManager.switchTab(tabId);
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({ success: true, tab, status, message: `✓ تم التبديل إلى التبويب: ${tab.title}` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tabs/close
 * Closes a specific tab
 */
proactiveCoCreatorRouter.post("/tabs/close", async (req, res) => {
  try {
    const { tabId } = req.body || {};
    if (!tabId) {
      return res.status(400).json({ success: false, error: "معرف علامة التبويب مطلوب." });
    }
    flowBrowserService.touchViewerActivity();
    const result = await proactiveBrowserManager.closeTab(tabId);
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({ success: true, ...result, status, message: "✓ تم إغلاق علامة التبويب بنجاح." });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tabs/navigate
 * Navigates a specific tab to a URL
 */
proactiveCoCreatorRouter.post("/tabs/navigate", async (req, res) => {
  try {
    const { tabId, url } = req.body || {};
    if (!tabId || !url) {
      return res.status(400).json({ success: false, error: "معرف التبويب والرابط مطلوبان." });
    }
    flowBrowserService.touchViewerActivity();
    const tab = await proactiveBrowserManager.navigateTab(tabId, url);
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({ success: true, tab, status, message: `✓ تم الانتقال بنجاح إلى: ${url}` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tabs/reload
 * Reloads a specific tab
 */
proactiveCoCreatorRouter.post("/tabs/reload", async (req, res) => {
  try {
    const { tabId } = req.body || {};
    if (!tabId) {
      return res.status(400).json({ success: false, error: "معرف التبويب مطلوب." });
    }
    flowBrowserService.touchViewerActivity();
    const tab = await proactiveBrowserManager.reloadTab(tabId);
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({ success: true, tab, status, message: "✓ تم إعادة تحميل الصفحة بنجاح." });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tabs/ensure-five
 * Establishes and verifies all five permanent Chromium tabs in Proactive Co-Creator
 */
proactiveCoCreatorRouter.post("/tabs/ensure-five", async (_req, res) => {
  try {
    flowBrowserService.touchViewerActivity();
    const tabs = await proactiveBrowserManager.ensureFiveCoCreatorTabs();
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({
      success: true,
      tabs,
      tabsCount: tabs.length,
      status,
      message: "✓ تم تهيئة والتحقق من علامات تبويب Proactive Co-Creator الخمس الدائمة بنجاح.",
    });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل تهيئة التبويبات الخمسة: ${err?.message}`, "FIVE_TABS_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tabs/switch-flow-cocreator
 * Toggles or sets all 5 permanent tabs between Proactive Co-Creator and Google Flow
 */
proactiveCoCreatorRouter.post("/tabs/switch-flow-cocreator", async (req, res) => {
  try {
    const { target } = req.body || {};
    flowBrowserService.touchViewerActivity();
    const result = await proactiveBrowserManager.switchFiveTabsTarget(target || "toggle");
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({
      success: true,
      ...result,
      status,
    });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل التبديل بين Co-Creator و Google Flow: ${err?.message}`, "SWITCH_TARGET_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tabs/:tabId/recover
 * Performs safe isolated recovery of a single tab without corrupting healthy tabs
 */
proactiveCoCreatorRouter.post("/tabs/:tabId/recover", async (req, res) => {
  try {
    const { tabId } = req.params;
    if (!tabId) {
      return res.status(400).json({ success: false, error: "معرف التبويب مطلوب." });
    }
    flowBrowserService.touchViewerActivity();
    const tab = await proactiveBrowserManager.recoverSingleTab(tabId);
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({
      success: true,
      tab,
      status,
      message: `✓ تم استعادة التبويب "${tabId}" بنجاح دون التأثير على بقية التبويبات.`,
    });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل استعادة التبويب ${req.params?.tabId}: ${err?.message}`, "RECOVER_TAB_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tabs/dismiss-dialogs
 * Dismisses introductory dialogs on all 5 tabs
 */
proactiveCoCreatorRouter.post("/tabs/dismiss-dialogs", async (_req, res) => {
  try {
    flowBrowserService.touchViewerActivity();
    const results: Record<string, any> = {};
    for (const [id, page] of (proactiveBrowserManager as any).tabPages.entries()) {
      results[id] = await proactiveBrowserManager.dismissIntroductoryDialogs(page);
    }
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({
      success: true,
      results,
      status,
      message: "✓ تم فحص وتجاوز نوافذ الترحيب والتعريف بنجاح.",
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * Retrieves temporary, safe structured audit logs for tab operations
 */
proactiveCoCreatorRouter.get("/audit-logs", (_req, res) => {
  return res.json({ success: true, auditLogs: proactiveBrowserManager.getAuditLogs() });
});

/**
 * POST /api/proactive/open-co-creator
 * Opens Proactive Co-Creator or focuses existing tab
 */
proactiveCoCreatorRouter.post("/open-co-creator", async (_req, res) => {
  try {
    flowBrowserService.touchViewerActivity();
    const result = await proactiveBrowserManager.openOrFocusProactiveCoCreator();
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({
      success: true,
      tab: result.tab,
      created: result.created,
      status,
      message: result.created
        ? "✓ تم فتح أداة Proactive Co-Creator في علامة تبويب جديدة!"
        : "✓ تم الانتقال إلى علامة تبويب Proactive Co-Creator المفتوحة مسبقاً دون تكرارها.",
    });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل فتح Proactive Co-Creator: ${err?.message}`, "OPEN_COCREATOR_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/open-google-login
 * Opens Google Sign-in in Chromium with AccountChooser and return URL
 */
proactiveCoCreatorRouter.post("/open-google-login", async (_req, res) => {
  try {
    flowBrowserService.touchViewerActivity();
    const result = await proactiveBrowserManager.openGoogleLogin();
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({
      success: true,
      tab: result.tab,
      created: result.created,
      status,
      message: "✓ تم فتح صفحة اختيار حسابات Google الرسمية داخل متصفح المشروع.",
    });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل فتح صفحة تسجيل الدخول: ${err?.message}`, "LOGIN_TAB_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/login/start-project-session
 * Dedicated endpoint for "تسجيل الدخول إلى Google داخل جلسة المشروع"
 * Opens official Account Chooser with authoritative Co-Creator return URL
 * in the same Chromium browser session using data/google_persistent_profile.
 */
proactiveCoCreatorRouter.post("/login/start-project-session", async (_req, res) => {
  try {
    flowBrowserService.touchViewerActivity();
    const result = await proactiveBrowserManager.startProjectGoogleLoginSession();
    return res.json({
      success: true,
      tab: result.tab,
      status: result.status,
      message: result.message,
    });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل بدء جلسة تسجيل الدخول: ${err?.message}`, "LOGIN_SESSION_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/login/complete-and-verify
 * Checks post-login state, saves cookies, reloads Co-Creator tab if needed,
 * and returns real live verification results.
 */
proactiveCoCreatorRouter.post("/login/complete-and-verify", async (_req, res) => {
  try {
    flowBrowserService.touchViewerActivity();
    const result = await proactiveBrowserManager.completeAndVerifyLogin();
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({
      success: true,
      session: result.session,
      reloadedCount: result.reloadedCount,
      currentUrl: result.currentUrl,
      status,
      message: result.message,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/cookies/import
 * Imports cookies directly into persistent storage and active Chromium session,
 * completely solving the "This browser or app may not be secure" block.
 */
proactiveCoCreatorRouter.post("/cookies/import", async (req, res) => {
  try {
    const rawCookies = req.body?.cookies || req.body?.cookiesText;
    if (!rawCookies) {
      return res.status(400).json({
        success: false,
        error: "يرجى تقديم بيانات الكوكيز بصيغة JSON أو نص (SID=...)",
      });
    }
    flowBrowserService.touchViewerActivity();
    const result = await proactiveBrowserManager.importCookies(rawCookies);
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({
      success: result.success,
      count: result.count,
      hasGoogleAuth: result.hasGoogleAuth,
      session: result.session,
      reloadedCount: result.reloadedCount,
      status,
      message: result.message,
    });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل استيراد الكوكيز: ${err?.message}`, "IMPORT_COOKIES_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/session/clear
 * Clears rejected cookies and origin storage to unstick the browser
 */
proactiveCoCreatorRouter.post("/session/clear", async (_req, res) => {
  try {
    const result = await proactiveBrowserManager.clearRejectedSession();
    const status = await proactiveBrowserManager.getFullStatus(true);
    return res.json({
      success: result.success,
      message: result.message,
      session: result.session,
      status,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/verify-google-session
 * Actively checks live Google authentication state
 */
proactiveCoCreatorRouter.post("/verify-google-session", async (_req, res) => {
  try {
    const result = await proactiveBrowserManager.verifyGoogleSessionLive(true);
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({
      success: true,
      googleSession: result,
      status,
      message: result.isSignedIn
        ? `✓ تم التحقق بنجاح: جلسة Google نشطة ومحفوظة (${result.email || "حساب معتمد"}).`
        : "تنبيه: يلزم تسجيل الدخول عبر Google للاستفادة الكاملة من الخدمات.",
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/reload-google-tabs
 * Reloads all Google-related tabs after successful login
 */
proactiveCoCreatorRouter.post("/reload-google-tabs", async (_req, res) => {
  try {
    const { reloadedCount } = await proactiveBrowserManager.reloadGoogleTabs();
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({
      success: true,
      reloadedCount,
      status,
      message: `✓ تم تحديث ${reloadedCount} علامات تبويب للاستفادة من جلسة Google النشطة.`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/save-tabs
 * Saves open tab URLs to persistent storage
 */
proactiveCoCreatorRouter.post("/save-tabs", async (_req, res) => {
  try {
    await proactiveBrowserManager.saveTabsState();
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({
      success: true,
      savedTabsCount: status.savedTabsCount,
      message: `✓ تم حفظ ${status.tabsCount} علامات تبويب في التخزين الدائم بنجاح.`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/restore-tabs
 * Restores previously saved tabs
 */
proactiveCoCreatorRouter.post("/restore-tabs", async (_req, res) => {
  try {
    flowBrowserService.touchViewerActivity();
    const result = await proactiveBrowserManager.restoreTabsState();
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({
      success: true,
      restoredCount: result.restoredCount,
      status,
      message:
        result.restoredCount > 0
          ? `✓ تم استعادة ${result.restoredCount} علامات تبويب بنجاح!`
          : "لم يتم العثور على علامات تبويب جديدة لاستعادتها أو أنها مفتوحة بالفعل.",
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/dispatch-prompt
 * Injects creative prompt into Proactive Co-Creator input
 */
proactiveCoCreatorRouter.post("/dispatch-prompt", async (req, res) => {
  try {
    const { prompt, submit, targetTabId } = req.body || {};
    flowBrowserService.touchViewerActivity();
    const result = await proactiveBrowserManager.dispatchPrompt(prompt, Boolean(submit), targetTabId);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    proactiveBrowserManager.recordError(`فشل إرسال الطلب: ${err?.message}`, "DISPATCH_PROMPT_ERROR");
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/sign-out
 * Safe sign-out with user confirmation
 */
proactiveCoCreatorRouter.post("/sign-out", async (_req, res) => {
  try {
    const result = await proactiveBrowserManager.signOut();
    const status = await proactiveBrowserManager.getFullStatus();
    return res.json({ success: result.success, message: result.message, status });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * GET /api/proactive/diagnostics
 * Full system diagnostics
 */
proactiveCoCreatorRouter.get("/diagnostics", async (_req, res) => {
  try {
    const report = await proactiveBrowserManager.getDiagnosticsReport();
    return res.json({ success: true, report });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/clear-errors
 * Clears error logs
 */
proactiveCoCreatorRouter.post("/clear-errors", (_req, res) => {
  proactiveBrowserManager.clearErrors();
  return res.json({ success: true, message: "✓ تم مسح سجل الأخطاء." });
});

/**
 * GET /api/proactive/gemini-session/status
 * Returns live status of isolated Gemini session
 */
proactiveCoCreatorRouter.get("/gemini-session/status", async (_req, res) => {
  try {
    const rawCookies = geminiCookiesNovelService.loadDefaultGeminiCookiesFromFile();
    if (!rawCookies) {
      return res.json({
        success: true,
        session: {
          isSignedIn: false,
          hasCookies: false,
          cookiesCount: 0,
          details: "لم يتم تكوين كوكيز جلسة Gemini بعد.",
          verifiedAt: Date.now(),
        },
      });
    }

    const parsedCookies = flowBrowserService.parseAnyCookieInput(rawCookies);
    const cookiesMap: Record<string, string> = {};
    for (const c of parsedCookies) {
      if (c && c.name && c.value) {
        cookiesMap[c.name] = c.value;
      }
    }

    const authRes = await fetchGeminiTokensSafely(cookiesMap, 12000);
    const isSignedIn = Boolean(authRes && authRes.token);

    return res.json({
      success: true,
      session: {
        isSignedIn,
        hasCookies: true,
        cookiesCount: Object.keys(cookiesMap).length,
        sessionId: authRes?.sessionId || null,
        buildLabel: authRes?.buildLabel || null,
        details: isSignedIn
          ? `✓ جلسة Gemini نشطة وتم التحقق منها (Build: ${authRes?.buildLabel || "OK"})`
          : "تنبيه: كوكيز Gemini غير صالحة أو منتهية الصلاحية.",
        verifiedAt: Date.now(),
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/gemini-session/import-and-verify
 * Strictly isolates and validates Gemini cookies without affecting Chromium profile
 */
proactiveCoCreatorRouter.post("/gemini-session/import-and-verify", async (req, res) => {
  try {
    const { cookies } = req.body || {};
    if (!cookies || typeof cookies !== "string" || !cookies.trim()) {
      return res.status(400).json({ success: false, error: "بيانات كوكيز Gemini مطلوبة." });
    }

    const dataDir = path.resolve(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const geminiCookieFile = path.resolve(dataDir, "gemini_cookies.txt");
    fs.writeFileSync(geminiCookieFile, cookies.trim(), "utf-8");

    const parsedCookies = flowBrowserService.parseAnyCookieInput(cookies);
    const cookiesMap: Record<string, string> = {};
    for (const c of parsedCookies) {
      if (c && c.name && c.value) {
        cookiesMap[c.name] = c.value;
      }
    }

    const authRes = await fetchGeminiTokensSafely(cookiesMap, 15000);
    const isSignedIn = Boolean(authRes && authRes.token);

    return res.json({
      success: true,
      cookiesCount: Object.keys(cookiesMap).length,
      session: {
        isSignedIn,
        hasCookies: true,
        cookiesCount: Object.keys(cookiesMap).length,
        sessionId: authRes?.sessionId || null,
        buildLabel: authRes?.buildLabel || null,
        details: isSignedIn
          ? `✓ تم استيراد والتحقق من جلسة Gemini بنجاح (Session ID: ${authRes?.sessionId || "Verified"})`
          : "تم استيراد الكوكيز ولكن فشل التحقق من صلاحيتها لدى Google Gemini.",
        verifiedAt: Date.now(),
      },
      message: isSignedIn
        ? "✓ تم حفظ والتحقق من جلسة Gemini المستقلة بنجاح!"
        : "تم حفظ الكوكيز، ولكن لم يتم تأكيد صلاحيتها لدى خوادم Gemini.",
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/gemini-session/clear
 * Safely clears isolated Gemini session cookies
 */
proactiveCoCreatorRouter.post("/gemini-session/clear", async (_req, res) => {
  try {
    const geminiCookieFile = path.resolve(process.cwd(), "data/gemini_cookies.txt");
    if (fs.existsSync(geminiCookieFile)) {
      fs.unlinkSync(geminiCookieFile);
    }
    return res.json({
      success: true,
      message: "✓ تم مسح ملفات تعريف ارتباط جلسة Gemini المستقلة بنجاح.",
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});


/**
 * GET /api/proactive/deep-session-inspect
 * Comprehensive inspection of Chromium processes, pages, session cookies, and DOM states
 */
proactiveCoCreatorRouter.get("/deep-session-inspect", async (_req, res) => {
  try {
    const results: any = {
      timestamp: new Date().toISOString(),
      flowBrowser: {
        isRunning: false,
        userDataDir: "",
        pagesCount: 0,
        pages: [] as any[],
        cookiesCount: 0,
        cookiesByDomain: {} as Record<string, string[]>,
        authCookiesPresent: [] as string[],
        googleSessionVerdict: "UNKNOWN",
        verdictDetails: "",
      },
      duckAiSlots: [] as any[],
      storageSnapshot: {
        userDataDirExists: false,
        isWritable: false,
        files: [] as string[],
        savedSessionCookiesFileExists: false,
        savedSessionCookiesCount: 0,
      },
    };

    // 1. Storage files check
    const dataDir = path.resolve(process.cwd(), "data/google_persistent_profile");
    results.flowBrowser.userDataDir = dataDir;
    if (fs.existsSync(dataDir)) {
      results.storageSnapshot.userDataDirExists = true;
      try {
        const files = fs.readdirSync(dataDir);
        results.storageSnapshot.files = files;
        const testFile = path.join(dataDir, ".inspect_test");
        fs.writeFileSync(testFile, "1", "utf-8");
        fs.unlinkSync(testFile);
        results.storageSnapshot.isWritable = true;
      } catch (_) {}

      const cookiesJson = path.join(dataDir, "saved_session_cookies.json");
      if (fs.existsSync(cookiesJson)) {
        results.storageSnapshot.savedSessionCookiesFileExists = true;
        try {
          const parsed = JSON.parse(fs.readFileSync(cookiesJson, "utf-8"));
          results.storageSnapshot.savedSessionCookiesCount = Array.isArray(parsed.cookies) ? parsed.cookies.length : 0;
        } catch (_) {}
      }
    }

    // 2. FlowBrowser Pages & CDP
    const browser = flowBrowserService.getBrowser();
    if (browser && browser.isConnected()) {
      results.flowBrowser.isRunning = true;
      const allPages = await browser.pages();
      results.flowBrowser.pagesCount = allPages.length;

      for (let i = 0; i < allPages.length; i++) {
        const p = allPages[i];
        if (p.isClosed()) continue;
        const u = p.url();
        if (isDuckAiUrl(u)) {
          // Strictly close stray Duck.ai page in Co-Creator browser
          p.close().catch(() => {});
          continue;
        }
        let title = "";
        try {
          title = await p.title();
        } catch (_) {}

        let pageInfo: any = {
          index: i,
          url: u,
          title,
          isCoCreatorAuthoritative: u.includes("proactive_co_creator"),
          isAccountsGoogle: u.includes("accounts.google.com"),
          isAiStudioGoogle: u.includes("aistudio.google.com"),
          isDuckAi: false,
        };

        // DOM probe for Google / AI Studio pages
        if (u.includes("accounts.google.com") || u.includes("aistudio.google.com")) {
          try {
            const probe = await p.evaluate(() => {
              const body = document.body?.innerText || "";
              const hasSignInForm = Boolean(
                document.querySelector('input[type="email"]') ||
                document.querySelector('input[name="identifier"]') ||
                document.querySelector('#identifierId')
              );
              const hasPasswordForm = Boolean(document.querySelector('input[type="password"]'));
              const has2FA = body.includes("2-Step Verification") || body.includes("التحقق بخطوتين");
              const hasUserAvatar = Boolean(
                document.querySelector('a[href*="SignOutOptions"]') ||
                document.querySelector('[aria-label*="Google Account:"]') ||
                document.querySelector('[aria-label*="حساب Google:"]')
              );
              const isAiStudioHeader = Boolean(document.querySelector('mat-toolbar, nav, [role="navigation"]'));
              const hasCoCreatorApplet = Boolean(document.querySelector('iframe, [data-applet], proactive-co-creator'));

              let foundEmail: string | null = null;
              const emailRegex = /([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9_-]+)/;
              const matches = body.match(emailRegex);
              if (matches) foundEmail = matches[1];

              return {
                bodySnippet: body.slice(0, 300).replace(/\n+/g, " "),
                hasSignInForm,
                hasPasswordForm,
                has2FA,
                hasUserAvatar,
                isAiStudioHeader,
                hasCoCreatorApplet,
                foundEmail,
              };
            });
            pageInfo.domProbe = probe;
          } catch (probeErr: any) {
            pageInfo.probeError = probeErr?.message;
          }
        }

        results.flowBrowser.pages.push(pageInfo);
      }

      // Safe CDP Cookies inspection (names and domains only)
      try {
        const activeP = flowBrowserService.getActivePage() || allPages[0];
        if (activeP && !activeP.isClosed()) {
          const client = await activeP.target().createCDPSession();
          const { cookies } = await client.send("Network.getAllCookies");
          results.flowBrowser.cookiesCount = cookies.length;

          const googleAuthCookieNames = [
            "SID", "HSID", "SSID", "APISID", "SAPISID",
            "__Secure-1PSID", "__Secure-3PSID", "__Secure-1PAPISID", "__Secure-3PAPISID"
          ];

          for (const c of cookies) {
            const d = c.domain || "undefined";
            if (!results.flowBrowser.cookiesByDomain[d]) {
              results.flowBrowser.cookiesByDomain[d] = [];
            }
            results.flowBrowser.cookiesByDomain[d].push(c.name);

            if (googleAuthCookieNames.includes(c.name) && !results.flowBrowser.authCookiesPresent.includes(c.name)) {
              results.flowBrowser.authCookiesPresent.push(c.name);
            }
          }
        }
      } catch (cdpErr: any) {
        results.flowBrowser.cdpError = cdpErr?.message;
      }
    }

    // 3. DuckAi slots check
    try {
      const slots = duckAiProvider.getSlots();
      results.duckAiSlots = slots.map((s) => ({
        slotId: s.id,
        name: s.name,
        currentUrl: s.currentUrl,
        isReady: s.status === "READY" || s.isInitialized,
        hasPage: Boolean(s.page && !s.page.isClosed()),
      }));
    } catch (_) {}

    // 4. Derive Overall Google Session Verdict
    const hasAuthCookies = results.flowBrowser.authCookiesPresent.length >= 3;
    const rejectedPage = results.flowBrowser.pages.find((p: any) =>
      p.url?.includes("accounts.google.com/v3/signin/rejected") ||
      p.domProbe?.bodySnippet?.includes("This browser or app may not be secure") ||
      p.domProbe?.bodySnippet?.includes("قد لا يكون هذا المتصفح")
    );
    const blockedPage = results.flowBrowser.pages.find((p: any) =>
      p.isAiStudioGoogle && (p.domProbe?.bodySnippet?.includes("403") || p.domProbe?.bodySnippet?.includes("Access Denied") || p.domProbe?.bodySnippet?.includes("غير مسموح"))
    );
    const activePage = results.flowBrowser.pages.find((p: any) => p.isAiStudioGoogle && p.domProbe?.hasUserAvatar);
    const loginPage = results.flowBrowser.pages.find((p: any) => p.domProbe?.hasSignInForm || p.domProbe?.hasPasswordForm || p.url?.includes("accounts.google.com/v3/signin"));

    if (rejectedPage) {
      results.flowBrowser.googleSessionVerdict = "SIGN_IN_REJECTED";
      results.flowBrowser.verdictDetails = "تم رفض المتصفح بواسطة Google: (This browser or app may not be secure). متصفح Chromium الآلي في بيئة الحاويات المستضافة تم تقييده أمنياً. استخدم متصفحك الشخصي المدعوم أو واجهة Gemini API المباشرة.";
    } else if (blockedPage) {
      results.flowBrowser.googleSessionVerdict = "AI_STUDIO_ACCESS_BLOCKED";
      results.flowBrowser.verdictDetails = "جلسة Google موجودة ولكن تم حظر الوصول إلى AI Studio (403 / Access Denied).";
    } else if (activePage) {
      results.flowBrowser.googleSessionVerdict = "SIGNED_IN";
      results.flowBrowser.verdictDetails = `تم التحقق من جلسة Google النشطة (${results.flowBrowser.authCookiesPresent.length} مفاتيح مصادقة معتمدة).`;
    } else if (loginPage || results.flowBrowser.pages.some((p: any) => p.isAccountsGoogle)) {
      results.flowBrowser.googleSessionVerdict = "SIGN_IN_REQUIRED";
      results.flowBrowser.verdictDetails = "صفحة تسجيل الدخول إلى Google معروضة حالياً وتنتظر استكمال تسجيل الدخول بواسطة المستخدم.";
    } else if (!results.flowBrowser.isRunning) {
      results.flowBrowser.googleSessionVerdict = "SESSION_CHECK_PENDING";
      results.flowBrowser.verdictDetails = "متصفح Chromium غير متصل حالياً.";
    } else if (hasAuthCookies && results.flowBrowser.pages.some((p: any) => p.isAiStudioGoogle)) {
      results.flowBrowser.googleSessionVerdict = "SIGNED_IN";
      results.flowBrowser.verdictDetails = `مفاتيح المصادقة موجودة (${results.flowBrowser.authCookiesPresent.length} مفاتيح) وجلسة AI Studio مفتوحة.`;
    } else {
      results.flowBrowser.googleSessionVerdict = "SIGN_IN_REQUIRED";
      results.flowBrowser.verdictDetails = "لم يتم العثور على جلسة Google نشطة تم التحقق منها داخل AI Studio.";
    }

    return res.json({ success: true, ...results });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

// ============================================================================
// CO-CREATOR UNIFIED TASK ENGINE & CANDIDATE MANAGEMENT ENDPOINTS
// ============================================================================

import { proactiveCoCreatorTaskEngine } from "./proactiveCoCreatorTaskEngine.ts";

/**
 * GET /api/proactive/tasks
 * Returns list of all Co-Creator tasks, concurrency setting, and queue stats
 */
proactiveCoCreatorRouter.get("/tasks", (_req, res) => {
  try {
    const tasks = proactiveCoCreatorTaskEngine.getTasks();
    const concurrency = proactiveCoCreatorTaskEngine.getConcurrency();
    return res.json({
      success: true,
      tasks,
      concurrency,
      stats: {
        total: tasks.length,
        queued: tasks.filter((t) => t.status === "QUEUED").length,
        generating: tasks.filter((t) => t.status === "GENERATING").length,
        reviewing: tasks.filter((t) => t.status === "REVIEWING").length,
        approved: tasks.filter((t) => t.status === "APPROVED").length,
        failed: tasks.filter((t) => t.status === "FAILED").length,
        blocked: tasks.filter((t) => t.status === "BLOCKED").length,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tasks/create
 * Creates a new generation task for Element, Location, or Scene
 */
proactiveCoCreatorRouter.post("/tasks/create", (req, res) => {
  try {
    const { targetId, targetType, targetTitle, stageId, prompt, modelDisplayName, stylePreset, aspectRatio, resolution, references } = req.body || {};
    if (!targetId || !targetType || !prompt) {
      return res.status(400).json({ success: false, error: "targetId, targetType, and prompt are required." });
    }
    const task = proactiveCoCreatorTaskEngine.createTask({
      targetId,
      targetType,
      targetTitle: targetTitle || targetId,
      stageId: Number(stageId) || 3,
      prompt,
      modelDisplayName,
      stylePreset,
      aspectRatio,
      resolution,
      references,
    });
    return res.json({ success: true, task, message: "✓ تمت إضافة طلب الإنتاج إلى طابور Co-Creator بنجاح." });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tasks/run
 * Executes generation and review for a specific task
 */
proactiveCoCreatorRouter.post("/tasks/run", async (req, res) => {
  try {
    const { taskId } = req.body || {};
    const task = proactiveCoCreatorTaskEngine.getTask(taskId);
    if (!task) return res.status(404).json({ success: false, error: "الطلب غير موجود." });

    const updated = await proactiveCoCreatorTaskEngine.executeTaskGeneration(task);
    return res.json({ success: true, task: updated, message: updated.statusMessage });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tasks/run-all
 * Runs all queued tasks with concurrency limit
 */
proactiveCoCreatorRouter.post("/tasks/run-all", async (req, res) => {
  try {
    const { concurrency } = req.body || {};
    const result = await proactiveCoCreatorTaskEngine.runAllQueued(concurrency ? Number(concurrency) : undefined);
    return res.json({ success: true, ...result, message: `✓ جاري تشغيل ${result.startedCount} طلبات في طابور Co-Creator بالتوازي.` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tasks/pause
 */
proactiveCoCreatorRouter.post("/tasks/pause", (_req, res) => {
  proactiveCoCreatorTaskEngine.pauseQueue();
  return res.json({ success: true, message: "تم إيقاف طابور Co-Creator مؤقتاً." });
});

/**
 * POST /api/proactive/tasks/resume
 */
proactiveCoCreatorRouter.post("/tasks/resume", (_req, res) => {
  proactiveCoCreatorTaskEngine.resumeQueue();
  return res.json({ success: true, message: "تم استئناف طابور Co-Creator بنجاح." });
});

/**
 * POST /api/proactive/tasks/cancel
 */
proactiveCoCreatorRouter.post("/tasks/cancel", (req, res) => {
  const { taskId } = req.body || {};
  const ok = proactiveCoCreatorTaskEngine.cancelTask(taskId);
  return res.json({ success: ok, message: ok ? "تم إلغاء الطلب." : "الطلب غير موجود." });
});

/**
 * POST /api/proactive/tasks/retry
 */
proactiveCoCreatorRouter.post("/tasks/retry", (req, res) => {
  const { taskId } = req.body || {};
  const ok = proactiveCoCreatorTaskEngine.retryTask(taskId);
  return res.json({ success: ok, message: ok ? "تمت جدولة إعادة المحاولة." : "الطلب غير موجود." });
});

/**
 * POST /api/proactive/tasks/approve-candidate
 * Manually approves a candidate and binds it to the task
 */
proactiveCoCreatorRouter.post("/tasks/approve-candidate", (req, res) => {
  const { taskId, candidateId } = req.body || {};
  const result = proactiveCoCreatorTaskEngine.approveCandidateManually(taskId, candidateId);
  return res.json(result);
});

/**
 * POST /api/proactive/tasks/regenerate-candidate
 * Regenerates a single specific candidate without re-generating approved ones
 */
proactiveCoCreatorRouter.post("/tasks/regenerate-candidate", async (req, res) => {
  try {
    const { taskId, candidateIndex, correctivePrompt } = req.body || {};
    if (!taskId || !candidateIndex) {
      return res.status(400).json({ success: false, error: "taskId and candidateIndex (1-4) are required." });
    }
    const result = await proactiveCoCreatorTaskEngine.regenerateSingleCandidate(taskId, Number(candidateIndex), correctivePrompt);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/tasks/set-concurrency
 */
proactiveCoCreatorRouter.post("/tasks/set-concurrency", (req, res) => {
  const { concurrency } = req.body || {};
  proactiveCoCreatorTaskEngine.setConcurrency(Number(concurrency) || 2);
  return res.json({ success: true, concurrency: proactiveCoCreatorTaskEngine.getConcurrency() });
});

/**
 * POST /api/proactive/review-batch-four
 * Direct endpoint for Gemini Vision batch inspection of 4 candidates in a single prompt
 */
proactiveCoCreatorRouter.post("/review-batch-four", async (req, res) => {
  try {
    const {
      targetId,
      targetType,
      targetTitle,
      stageId,
      originalPrompt,
      candidates,
      referenceImagePath,
      visualStyle,
      aspectRatio,
      attemptNumber,
      maxAttempts,
      provider,
      requestId,
    } = req.body || {};

    if (!targetId || !candidates || !Array.isArray(candidates)) {
      return res.status(400).json({
        success: false,
        error: "targetId and an array of 4 candidates are required.",
      });
    }

    if (requestId) {
      geminiRequestTracker.recordEvent(
        requestId,
        "SERVER_REQUEST_RECEIVED",
        `تم استقبال طلب فحص المرشحين الأربعة على الخادم (Target: ${targetId})`,
        `Provider: ${provider || "default"}, Candidate count: ${candidates.length}`
      );
    }

    const review = await geminiCookiesNovelService.reviewFourCandidatesBatch({
      targetId,
      targetType: targetType || "SCENE",
      targetTitle: targetTitle || targetId,
      stageId: Number(stageId) || 3,
      originalPrompt: originalPrompt || "",
      candidates,
      referenceImagePath,
      visualStyle,
      aspectRatio,
      attemptNumber: Number(attemptNumber) || 1,
      maxAttempts: Number(maxAttempts) || 3,
      provider: provider || "gemini_cookies",
      requestId,
    });

    const trace = requestId ? geminiRequestTracker.getTrace(requestId) : null;

    return res.json({
      success: review.status !== "BLOCKED" && review.status !== "REVIEW_REQUIRED",
      review,
      trace,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * GET /api/proactive/tracking/:requestId
 * Returns lifecycle trace of a Gemini Cookies / Vision request
 */
proactiveCoCreatorRouter.get("/tracking/:requestId", (req, res) => {
  const trace = geminiRequestTracker.getTrace(req.params.requestId);
  if (!trace) {
    return res.status(404).json({ success: false, error: "سجل التتبع غير موجود." });
  }
  return res.json({ success: true, trace });
});

/**
 * GET /api/proactive/tracking-recent
 * Returns last 30 request traces
 */
proactiveCoCreatorRouter.get("/tracking-recent", (_req, res) => {
  return res.json({ success: true, traces: geminiRequestTracker.getRecentTraces() });
});

/**
 * GET /api/proactive/lock-status
 * Returns current Cookie Session semaphore and queue status
 */
proactiveCoCreatorRouter.get("/lock-status", (_req, res) => {
  return res.json({ success: true, lock: getCookieSessionLockStatus() });
});

/**
 * POST /api/proactive/captcha/auto-solve
 * Automatically inspects and solves any Duck.ai Anomaly or Cloudflare challenge on active Chromium tab
 */
proactiveCoCreatorRouter.post("/captcha/auto-solve", async (req, res) => {
  try {
    const { tabId } = req.body || {};
    const result = await proactiveBrowserManager.checkAndAutoSolveCaptchaOnTab(tabId);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * GET /api/proactive/captcha/status
 * Probes if active tab in Chromium has an active challenge
 */
proactiveCoCreatorRouter.get("/captcha/status", async (req, res) => {
  try {
    const tabId = req.query.tabId as string | undefined;
    const result = await proactiveBrowserManager.checkAndAutoSolveCaptchaOnTab(tabId);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});

/**
 * POST /api/proactive/consent/auto-dismiss
 * Automatically dismisses Duck.ai consent dialog ("Agree and Continue") on active Chromium tab
 */
proactiveCoCreatorRouter.post("/consent/auto-dismiss", async (req, res) => {
  try {
    const { tabId } = req.body || {};
    const result = await proactiveBrowserManager.checkAndAutoDismissConsentOnTab(tabId);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || String(err) });
  }
});


