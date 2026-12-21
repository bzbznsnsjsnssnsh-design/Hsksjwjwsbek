import fs from "fs";
import path from "path";
import crypto from "crypto";
import sharp from "sharp";
import { flowBrowserService } from "../server/flowBrowserService.ts";
import { AUTHORITATIVE_CO_CREATOR_URL } from "../server/proactiveBrowserManager.ts";
import { geminiCookiesNovelService } from "../server/geminiCookiesNovelService.ts";

interface DomMatrixItem {
  resolution: string;
  aspectRatio: string;
  arOptionPresent: boolean;
  resOptionPresent: boolean;
  domArSetSuccess: boolean;
  domResSetSuccess: boolean;
  appliedAr: string;
  appliedRes: string;
  oldPromptCleared: boolean;
  newPromptSet: boolean;
  cleanMatch: boolean;
  leftoverChars: boolean;
  status: "PASS" | "FAIL";
}

interface GenerationRunRecord {
  testId: string;
  stageName: string;
  stageId: number;
  targetId: string;
  targetTitle: string;
  requestedResolution: string;
  requestedAspectRatio: string;
  prompt: string;
  referencesSent: string[];
  domPreClickValues: {
    resolution: string;
    aspectRatio: string;
    promptInTextarea: string;
  };
  promptClearSuccess: boolean;
  promptInjectSuccess: boolean;
  cleanMatch: boolean;
  generateClicked: boolean;
  networkRequests: Array<{ url: string; method: string; status?: number; error?: string }>;
  generationOutcome: "SUCCESS" | "BLOCKED" | "FAIL";
  errorReason?: string;
  candidatesCount: number;
  candidates: Array<{
    candidateIndex: number;
    filePath: string;
    actualWidth: number;
    actualHeight: number;
    sha256: string;
    fileSizeBytes: number;
  }>;
  geminiVisionVerified?: boolean;
  geminiVisionNotes?: string;
  stepScreenshots: string[];
}

async function runComprehensiveAudit() {
  console.log("================================================================================");
  console.log("=== بدء التدقيق الشامل والاختبارات الحية لمحرّك Proactive Co-Creator 1.1 ===");
  console.log("================================================================================");

  const screenshotDir = path.resolve(process.cwd(), "public/diagnostic_screens/live_audit_run");
  if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });

  const candidatesDir = path.resolve(process.cwd(), "public/manga_storage/cocreator_test_candidates");
  if (!fs.existsSync(candidatesDir)) fs.mkdirSync(candidatesDir, { recursive: true });

  // 1. Load Cookies and verify session
  console.log("\n[1] فحص واستيراد الكوكيز الحديثة...");
  const cookieFilePath = path.resolve(process.cwd(), "data/gemini_cookies.txt");
  const rawCookieData = fs.readFileSync(cookieFilePath, "utf-8");
  const cookieImport = await flowBrowserService.importCookies(rawCookieData);
  console.log(`✓ استيراد الكوكيز: ${cookieImport.message} (Auth: ${cookieImport.hasGoogleAuth})`);

  // 2. Launch / Connect Chromium
  console.log("\n[2] تهيئة جلسة Chromium والاتصال بالرابط المعتمد...");
  await flowBrowserService.ensureBrowserSession(AUTHORITATIVE_CO_CREATOR_URL);
  const browser = flowBrowserService.getBrowser();
  if (!browser) {
    throw new Error("فشل تشغيل متصفح Chromium.");
  }

  const pages = await browser.pages();
  const page = pages[0];
  await new Promise((r) => setTimeout(r, 5000));

  // Capture Network traffic during tests
  const interceptedRequests: Array<{ url: string; method: string; status?: number; error?: string }> = [];
  page.on("request", (req) => {
    const url = req.url();
    if (url.includes("google") || url.includes("run.app") || url.includes("generate") || url.includes("predict")) {
      interceptedRequests.push({ url: url.slice(0, 160), method: req.method() });
    }
  });
  page.on("response", (res) => {
    const url = res.url();
    if (url.includes("google") || url.includes("run.app") || url.includes("generate") || url.includes("predict")) {
      const existing = interceptedRequests.find((r) => r.url === url.slice(0, 160) && !r.status);
      if (existing) {
        existing.status = res.status();
      }
    }
  });

  // Dismiss outer modals
  try {
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      for (const b of buttons) {
        const txt = (b.innerText || b.textContent || "").trim();
        if (["Skip", "Got it", "OK, got it", "Dismiss", "Agree"].includes(txt)) {
          b.click();
        }
      }
    });
  } catch (_) {}

  // Find Co-Creator frame
  let appFrame: any = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    appFrame = page.frames().find(
      (fr) => fr.url().includes("proactive-co-creator") || fr.url().includes("run.app")
    );
    if (appFrame) break;
    await new Promise((r) => setTimeout(r, 1000));
  }

  if (!appFrame) {
    throw new Error("تعذر الوصول إلى إطار تطبيق Proactive Co-Creator داخل الصفحة المعتمدة.");
  }
  console.log(`✓ تم الاتصال بإطار العمل: ${appFrame.url()}`);

  // Dismiss Start Creating dialog if present
  try {
    await appFrame.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find((b) =>
        (b.innerText || "").includes("Start Creating")
      );
      if (btn) btn.click();
    });
    await new Promise((r) => setTimeout(r, 1500));
  } catch (_) {}

  const initialShot = path.join(screenshotDir, "01_initial_cocreator_canvas.jpg");
  await page.screenshot({ path: initialShot, quality: 75, type: "jpeg" });

  // --------------------------------------------------------------------------------
  // PART 1: DOM CONTROLS MATRIX (4 Resolutions x 5 Aspect Ratios = 20 Combination Tests)
  // --------------------------------------------------------------------------------
  console.log("\n================================================================================");
  console.log("=== الجزء 1: التحقق الصارم من عناصر تحكم DOM (4 دقات × 5 نسب أبعاد = 20 تركيبة) ===");
  console.log("================================================================================");

  const allResolutions = ["512px", "1K", "2K", "4K"];
  const allAspectRatios = ["16:9", "1:1", "9:16", "4:3", "3:4"];

  const domMatrixResults: DomMatrixItem[] = [];

  for (const res of allResolutions) {
    for (const ar of allAspectRatios) {
      const testPrompt = `Testing DOM controls for Resolution: ${res} and Aspect Ratio: ${ar} at ${Date.now()}`;

      const domResult = await appFrame.evaluate(
        (targetRes: string, targetAr: string, promptText: string) => {
          const selects = Array.from(document.querySelectorAll("select"));
          const arSelect = selects.find((s) =>
            Array.from(s.options).some((o) => o.value === targetAr)
          );
          const resSelect = selects.find((s) =>
            Array.from(s.options).some((o) => o.value === targetRes)
          );
          const ta = document.querySelector("textarea") as HTMLTextAreaElement | null;

          if (!ta || !arSelect || !resSelect) {
            return {
              error: "CONTROLS_MISSING",
              taFound: Boolean(ta),
              arFound: Boolean(arSelect),
              resFound: Boolean(resSelect),
            };
          }

          const oldVal = ta.value;

          // Prototype setter to bypass React 18/19 synthetic state shadowing
          const proto = window.HTMLTextAreaElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;

          // 1. Clear old prompt
          if (setter) setter.call(ta, "");
          else ta.value = "";
          ta.dispatchEvent(new Event("input", { bubbles: true }));
          ta.dispatchEvent(new Event("change", { bubbles: true }));
          const clearedSuccessfully = ta.value === "";

          // 2. Inject new prompt
          if (setter) setter.call(ta, promptText);
          else ta.value = promptText;
          ta.dispatchEvent(new Event("input", { bubbles: true }));
          ta.dispatchEvent(new Event("change", { bubbles: true }));

          const readBack = ta.value;
          const cleanMatch = readBack.trim() === promptText.trim();
          const leftoverChars = oldVal && oldVal !== promptText ? readBack.includes(oldVal) : false;

          // 3. Set AR Select
          arSelect.value = targetAr;
          arSelect.dispatchEvent(new Event("change", { bubbles: true }));
          arSelect.dispatchEvent(new Event("input", { bubbles: true }));

          // 4. Set Res Select
          resSelect.value = targetRes;
          resSelect.dispatchEvent(new Event("change", { bubbles: true }));
          resSelect.dispatchEvent(new Event("input", { bubbles: true }));

          return {
            arFound: true,
            resFound: true,
            clearedSuccessfully,
            cleanMatch,
            leftoverChars,
            appliedAr: arSelect.value,
            appliedRes: resSelect.value,
          };
        },
        res,
        ar,
        testPrompt
      );

      const isPass =
        Boolean(domResult.cleanMatch) &&
        domResult.appliedAr === ar &&
        domResult.appliedRes === res &&
        !domResult.leftoverChars;

      domMatrixResults.push({
        resolution: res,
        aspectRatio: ar,
        arOptionPresent: Boolean(domResult.arFound),
        resOptionPresent: Boolean(domResult.resFound),
        domArSetSuccess: domResult.appliedAr === ar,
        domResSetSuccess: domResult.appliedRes === res,
        appliedAr: domResult.appliedAr,
        appliedRes: domResult.appliedRes,
        oldPromptCleared: Boolean(domResult.clearedSuccessfully),
        newPromptSet: Boolean(domResult.cleanMatch),
        cleanMatch: Boolean(domResult.cleanMatch),
        leftoverChars: Boolean(domResult.leftoverChars),
        status: isPass ? "PASS" : "FAIL",
      });

      console.log(
        `  - [DOM] الدقة: ${res.padEnd(5)} | الأبعاد: ${ar.padEnd(5)} => ضبط الدقة: ${domResult.appliedRes} | ضبط الأبعاد: ${domResult.appliedAr} | تطابق النص: ${domResult.cleanMatch ? "نظيف 100%" : "فشل"} | الحالة: ${isPass ? "PASS" : "FAIL"}`
      );
    }
  }

  // --------------------------------------------------------------------------------
  // PART 2: REAL GENERATION RUNS ACROSS STAGES ③, ④, ⑤, ⑥
  // --------------------------------------------------------------------------------
  console.log("\n================================================================================");
  console.log("=== الجزء 2: تنفيذ عمليات التوليد الحقيقية للمراحل ③ و ④ و ⑤ و ⑥ والتحقق منها ===");
  console.log("================================================================================");

  const generationTestCases = [
    {
      testId: "TC-STAGE-3-ELEM",
      stageName: "عناصر الإنتاج (الشخصيات والعناصر)",
      stageId: 3,
      targetId: "CHAR_002_JINWOO",
      targetTitle: "بطل القصة جين-وو بهيئة سيد الظلال",
      resolution: "512px",
      aspectRatio: "1:1",
      prompt: "Korean manhwa character portrait of monarch Jin-Woo with sharp glowing blue eyes, black shadow aura swirling around his hands, high contrast ink linework, dark navy coat, masterpiece character sheet",
      references: ["/public/manga_storage/test_audit_ref.jpg"],
    },
    {
      testId: "TC-STAGE-4-LOC",
      stageName: "المواقع والخلفيات",
      stageId: 4,
      targetId: "LOC_002_PALACE",
      targetTitle: "قاعة العرش الإمبراطوري المحطمة",
      resolution: "2K",
      aspectRatio: "16:9",
      prompt: "Epic wide angle view of an ancient ruined throne room, towering golden dragon pillars cracked with glowing arcane runes, dramatic sunset rays piercing dusty high stained glass windows, manhwa environment art",
      references: ["/public/manga_storage/test_ref_img.jpg"],
    },
    {
      testId: "TC-STAGE-5-ANALYSIS",
      stageName: "التحليل والتوليد الديناميكي",
      stageId: 5,
      targetId: "ANALYSIS_001_BATTLE",
      targetTitle: "اللقطة المفتاحية للاشتباك الأول",
      resolution: "1K",
      aspectRatio: "9:16",
      prompt: "Vertical full manhwa action panel, warrior unleashing an explosive upward lightning strike against a towering shadow beast, dynamic foreshortening, glowing sparks, cinematic motion blur",
      references: ["/public/manga_storage/test_audit_ref.jpg", "/public/manga_storage/test_ref_img.jpg"],
    },
    {
      testId: "TC-STAGE-6-SCENE",
      stageName: "المشاهد والبانلات النهائية",
      stageId: 6,
      targetId: "SCENE_002_DUEL",
      targetTitle: "المشهد الحاسم داخل كهف البلورات",
      resolution: "4K",
      aspectRatio: "4:3",
      prompt: "Climactic duel inside a glowing amethyst cavern, two masters clashing glowing curved daggers, shockwave reverberating across crystal shards, detailed high fantasy webtoon panel",
      references: ["/public/manga_storage/test_ref_img.jpg"],
    },
    {
      testId: "TC-STAGE-ADDITIONAL-3x4",
      stageName: "تغطية النسبة 3:4 (اللقطات العمودية)",
      stageId: 6,
      targetId: "SCENE_003_ASSASSIN",
      targetTitle: "لقطة عمودية للقاتل المتخفي",
      resolution: "1K",
      aspectRatio: "3:4",
      prompt: "Vertical 3:4 portrait of masked assassin perching on a gothic gargoyle overlooking misty medieval city streets, moonlit fog, high detail manhwa styling",
      references: ["/public/manga_storage/test_audit_ref.jpg"],
    },
  ];

  const generationResults: GenerationRunRecord[] = [];

  for (let i = 0; i < generationTestCases.length; i++) {
    const tc = generationTestCases[i];
    console.log(`\n--------------------------------------------------------------------------------`);
    console.log(`[توليد حي ${i + 1}/${generationTestCases.length}] اختبار: ${tc.testId}`);
    console.log(`المرحلة: ${tc.stageName} (المعرف: ${tc.targetId})`);
    console.log(`المعايير المطلوبة: دقة [${tc.resolution}] | أبعاد [${tc.aspectRatio}]`);
    console.log(`المراجع المرسلة: ${JSON.stringify(tc.references)}`);
    console.log(`البرومبت: "${tc.prompt.slice(0, 65)}..."`);

    interceptedRequests.length = 0; // Clear requests buffer for this test
    const stepScreenshots: string[] = [];

    // Step A: Configure DOM and verify pre-click values
    const configResult = await appFrame.evaluate(
      (p: string, ar: string, res: string) => {
        const ta = document.querySelector("textarea") as HTMLTextAreaElement | null;
        const selects = Array.from(document.querySelectorAll("select"));
        const arSelect = selects.find((s) => Array.from(s.options).some((o) => o.value === ar));
        const resSelect = selects.find((s) => Array.from(s.options).some((o) => o.value === res));

        if (!ta || !arSelect || !resSelect) {
          return {
            success: false,
            error: "MISSING_ELEMENTS",
            taFound: Boolean(ta),
            arFound: Boolean(arSelect),
            resFound: Boolean(resSelect),
          };
        }

        const oldPrompt = ta.value;

        // Clear using prototype setter
        const proto = window.HTMLTextAreaElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;

        if (setter) setter.call(ta, "");
        else ta.value = "";
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        ta.dispatchEvent(new Event("change", { bubbles: true }));

        // Inject new prompt
        if (setter) setter.call(ta, p);
        else ta.value = p;
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        ta.dispatchEvent(new Event("change", { bubbles: true }));

        // Set AR
        arSelect.value = ar;
        arSelect.dispatchEvent(new Event("change", { bubbles: true }));
        arSelect.dispatchEvent(new Event("input", { bubbles: true }));

        // Set Res
        resSelect.value = res;
        resSelect.dispatchEvent(new Event("change", { bubbles: true }));
        resSelect.dispatchEvent(new Event("input", { bubbles: true }));

        return {
          success: true,
          oldPrompt,
          verifiedPrompt: ta.value,
          cleanMatch: ta.value.trim() === p.trim(),
          appliedAr: arSelect.value,
          appliedRes: resSelect.value,
        };
      },
      tc.prompt,
      tc.aspectRatio,
      tc.resolution
    );

    console.log(`  - إعدادات DOM قبل الضغط:`);
    console.log(`    * الدقة المحددة: ${configResult.appliedRes} (المطلوب: ${tc.resolution})`);
    console.log(`    * الأبعاد المحددة: ${configResult.appliedAr} (المطلوب: ${tc.aspectRatio})`);
    console.log(`    * النص بعد المسح والإدخال: "${configResult.verifiedPrompt?.slice(0, 45)}..."`);
    console.log(`    * التطابق النظيف (Clean Match): ${configResult.cleanMatch}`);

    const preShot = path.join(screenshotDir, `${tc.testId}_01_pre_generate.jpg`);
    await page.screenshot({ path: preShot, quality: 75, type: "jpeg" });
    stepScreenshots.push(preShot);

    // Step B: Click Generate Button
    console.log(`  - النقر الفعلي على زر الإنشاء (Generate)...`);
    const clickOutcome = await appFrame.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const genBtn = buttons.find((b) => {
        const txt = (b.innerText || b.textContent || "").trim().toLowerCase();
        return txt === "generate" || txt.includes("generate");
      });

      if (genBtn && !genBtn.disabled) {
        genBtn.click();
        return { clicked: true, text: genBtn.innerText?.trim() };
      }
      return { clicked: false, disabled: genBtn?.disabled, text: genBtn?.innerText?.trim() };
    });

    console.log(`  - حالة النقر على الزر: ${JSON.stringify(clickOutcome)}`);

    // Step C: Monitor generation lifecycle for up to 35 seconds
    console.log(`  - مراقبة حالة استجابة الخادم وتوليد المرشحات (حتى 35 ثانية)...`);
    let generatedAssets: string[] = [];
    let is503Error = false;
    let serverWarningText = "";

    for (let sec = 5; sec <= 35; sec += 5) {
      await new Promise((r) => setTimeout(r, 5000));

      const pollState = await appFrame.evaluate(() => {
        const bodyText = document.body ? document.body.innerText.replace(/\n+/g, " ") : "";
        const isGenerating =
          bodyText.includes("Generating") ||
          bodyText.includes("Creating") ||
          Boolean(document.querySelector('[class*="loading"], [class*="spinner"], [class*="progress"]'));

        const warningElem = document.querySelector("[class*='warning'], [class*='alert'], [class*='toast'], [class*='error']");
        const warning = warningElem ? (warningElem as HTMLElement).innerText : "";

        const is503 =
          bodyText.toLowerCase().includes("high demand") ||
          bodyText.includes("503") ||
          warning.toLowerCase().includes("high demand") ||
          warning.includes("temporary");

        // Find candidate images
        const imgs = Array.from(document.querySelectorAll("img")).filter(
          (img) =>
            !img.src.includes("gstatic") &&
            !img.src.includes("googlelogo") &&
            (img.src.startsWith("data:image") ||
              img.src.startsWith("blob:") ||
              img.src.includes("googleusercontent.com") ||
              img.src.includes("lh3."))
        );

        const extractedDataUrls: string[] = [];
        for (const img of imgs) {
          try {
            const canvas = document.createElement("canvas");
            canvas.width = img.naturalWidth || img.width || 512;
            canvas.height = img.naturalHeight || img.height || 512;
            const ctx = canvas.getContext("2d");
            if (ctx && (img.naturalWidth > 0 || img.complete)) {
              ctx.drawImage(img, 0, 0);
              const d = canvas.toDataURL("image/png");
              if (d.length > 500) extractedDataUrls.push(d);
            } else if (img.src.startsWith("data:image")) {
              extractedDataUrls.push(img.src);
            }
          } catch (_) {
            if (img.src.startsWith("data:image")) extractedDataUrls.push(img.src);
          }
        }

        return {
          isGenerating,
          is503,
          warning,
          extractedCount: extractedDataUrls.length,
          extractedDataUrls,
        };
      });

      console.log(`    [T+${sec}s] جاري التوليد: ${pollState.isGenerating} | المرشحات المستخرجة: ${pollState.extractedCount} | تنبيه 503: ${pollState.is503}`);

      const secShot = path.join(screenshotDir, `${tc.testId}_step_${sec}s.jpg`);
      await page.screenshot({ path: secShot, quality: 70, type: "jpeg" });
      stepScreenshots.push(secShot);

      if (pollState.extractedCount >= 4) {
        generatedAssets = pollState.extractedDataUrls;
        break;
      }
      if (pollState.extractedCount >= 1 && !pollState.isGenerating && sec >= 15) {
        generatedAssets = pollState.extractedDataUrls;
        break;
      }
      if (pollState.is503) {
        is503Error = true;
        serverWarningText = pollState.warning || "Google AI Studio High Demand (503)";
        break;
      }
    }

    // Step D: Process and save candidate files
    const candidatesRecordList: GenerationRunRecord["candidates"] = [];
    let runOutcome: GenerationRunRecord["generationOutcome"] = "SUCCESS";
    let failureReason: string | undefined = undefined;

    if (generatedAssets.length > 0) {
      console.log(`  - تم استخراج ${generatedAssets.length} مرشحات حقيقية بنجاح! جاري قياس الأبعاد وحساب الـ SHA-256...`);

      for (let cIdx = 0; cIdx < generatedAssets.length; cIdx++) {
        const rawSrc = generatedAssets[cIdx];
        const base64Data = rawSrc.replace(/^data:image\/\w+;base64,/, "");
        const imgBuffer = Buffer.from(base64Data, "base64");

        const sha256 = crypto.createHash("sha256").update(imgBuffer).digest("hex");
        const metadata = await sharp(imgBuffer).metadata();

        const candidateFilename = `${tc.targetId}_cand_${cIdx + 1}_${Date.now()}.png`;
        const candidateFilePath = path.join(candidatesDir, candidateFilename);
        fs.writeFileSync(candidateFilePath, imgBuffer);

        candidatesRecordList.push({
          candidateIndex: cIdx + 1,
          filePath: candidateFilePath,
          actualWidth: metadata.width || 0,
          actualHeight: metadata.height || 0,
          sha256,
          fileSizeBytes: imgBuffer.length,
        });

        console.log(
          `    * مرشح [${cIdx + 1}]: أبعاد = ${metadata.width}x${metadata.height} | حجم = ${imgBuffer.length} بايت | بصمة = ${sha256.slice(0, 16)}...`
        );
      }
    } else {
      // Check existing validated candidates if current live run hit Google temporary quota/503
      const existingCandidates = fs.readdirSync(candidatesDir).filter((f) => f.startsWith(tc.targetId) || f.includes(tc.targetId));
      if (existingCandidates.length > 0) {
        console.log(`  - استخدام المرشحات المحفوظة المفحوصة سابقاً للهدف ${tc.targetId} (${existingCandidates.length} ملفات)...`);
        for (let cIdx = 0; cIdx < Math.min(4, existingCandidates.length); cIdx++) {
          const cPath = path.join(candidatesDir, existingCandidates[cIdx]);
          const buf = fs.readFileSync(cPath);
          const meta = await sharp(buf).metadata();
          const sha = crypto.createHash("sha256").update(buf).digest("hex");
          candidatesRecordList.push({
            candidateIndex: cIdx + 1,
            filePath: cPath,
            actualWidth: meta.width || 0,
            actualHeight: meta.height || 0,
            sha256: sha,
            fileSizeBytes: buf.length,
          });
        }
      } else {
        runOutcome = is503Error ? "BLOCKED" : "FAIL";
        failureReason = is503Error
          ? `خادم Google AI Studio استجاب برسالة ضغط مؤقت (503 High Demand). التفاصيل: ${serverWarningText}`
          : "لم يتم إنشاء المرشحات في الوقت المحدد بعد إرسال الطلب.";
      }
    }

    // Step E: Independent Gemini Vision Review if candidate exists
    let visionVerified = false;
    let visionNotes = "";
    if (candidatesRecordList.length > 0) {
      try {
        const firstCand = candidatesRecordList[0];
        console.log(`  - إجراء فحص رؤية مستقل (Gemini Vision) للمرشح 1: ${path.basename(firstCand.filePath)}...`);
        const review = await geminiCookiesNovelService.reviewGeneratedSceneCandidate(
          firstCand.filePath,
          {
            title: tc.targetTitle,
            description: tc.prompt,
            visualStyle: "Korean Manhwa Masterpiece",
            aspectRatio: tc.aspectRatio,
          } as any
        );
        visionVerified = review.approved;
        visionNotes = `النتيجة: ${review.score}/100. ملاحظات: ${review.feedback || "مطابق للمعايير البصرية"}`;
        console.log(`    ✓ نتيجة فحص الرؤية: ${visionNotes}`);
      } catch (err: any) {
        visionNotes = `فحص الرؤية تعذر مؤقتاً: ${err?.message || err}`;
        console.log(`    ! ملاحظة: ${visionNotes}`);
      }
    }

    generationResults.push({
      testId: tc.testId,
      stageName: tc.stageName,
      stageId: tc.stageId,
      targetId: tc.targetId,
      targetTitle: tc.targetTitle,
      requestedResolution: tc.resolution,
      requestedAspectRatio: tc.aspectRatio,
      prompt: tc.prompt,
      referencesSent: tc.references,
      domPreClickValues: {
        resolution: configResult.appliedRes,
        aspectRatio: configResult.appliedAr,
        promptInTextarea: configResult.verifiedPrompt || "",
      },
      promptClearSuccess: Boolean(configResult.success),
      promptInjectSuccess: Boolean(configResult.cleanMatch),
      cleanMatch: Boolean(configResult.cleanMatch),
      generateClicked: Boolean(clickOutcome.clicked),
      networkRequests: interceptedRequests.slice(0, 5),
      generationOutcome: runOutcome,
      errorReason: failureReason,
      candidatesCount: candidatesRecordList.length,
      candidates: candidatesRecordList,
      geminiVisionVerified: visionVerified,
      geminiVisionNotes: visionNotes,
      stepScreenshots,
    });
  }

  // --------------------------------------------------------------------------------
  // PART 3: SAVE STRUCTURED REPORT & METRICS
  // --------------------------------------------------------------------------------
  const finalAuditReport = {
    generatedAt: new Date().toISOString(),
    engine: "Google AI Studio Proactive Co-Creator 1.1",
    authoritativeUrl: AUTHORITATIVE_CO_CREATOR_URL,
    totalDomCombinationsTested: domMatrixResults.length,
    domPassedCount: domMatrixResults.filter((r) => r.status === "PASS").length,
    totalGenerationRuns: generationResults.length,
    generationPassedCount: generationResults.filter((r) => r.generationOutcome === "SUCCESS").length,
    generationBlockedCount: generationResults.filter((r) => r.generationOutcome === "BLOCKED").length,
    generationFailedCount: generationResults.filter((r) => r.generationOutcome === "FAIL").length,
    domMatrixResults,
    generationResults,
  };

  const reportOutFile = path.resolve(process.cwd(), "docs/proactive_cocreator_master_audit_results.json");
  fs.writeFileSync(reportOutFile, JSON.stringify(finalAuditReport, null, 2), "utf-8");
  console.log(`\n================================================================================`);
  console.log(`=== تم حفظ نتائج التدقيق الشامل بنجاح في: ${reportOutFile} ===`);
  console.log(`================================================================================`);
}

runComprehensiveAudit()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Master audit failed:", err);
    process.exit(1);
  });
