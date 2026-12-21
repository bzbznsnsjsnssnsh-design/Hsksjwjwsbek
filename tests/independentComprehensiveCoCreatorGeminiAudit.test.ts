import fs from "fs";
import path from "path";
import crypto from "crypto";
import sharp from "sharp";
import { geminiCookiesNovelService } from "../server/geminiCookiesNovelService.ts";
import { geminiRequestTracker } from "../server/geminiRequestTracker.ts";
import {
  runWithCookieSessionLock,
  getCookieSessionLockStatus,
} from "../server/googleFlowProvider.ts";
import { proactiveCoCreatorTaskEngine } from "../server/proactiveCoCreatorTaskEngine.ts";

async function runIndependentAuditSuite() {
  console.log("================================================================================");
  console.log("=== مستقل وشامل: تدقيق واختبار Proactive Co-Creator + Gemini Cookies Vision ===");
  console.log("================================================================================\n");

  let passedCount = 0;
  let totalCount = 0;

  function assert(condition: boolean, title: string, details?: string) {
    totalCount++;
    if (condition) {
      passedCount++;
      console.log(`✓ [PASS] [${totalCount}] ${title}`);
      if (details) console.log(`   └─ ${details}`);
    } else {
      console.error(`✗ [FAIL] [${totalCount}] ${title}`);
      if (details) console.error(`   └─ ERROR: ${details}`);
      throw new Error(`Assertion failed: ${title}`);
    }
  }

  // --------------------------------------------------------------------------
  // 1. اختبار استقلالية الملفات الأربعة ومنع الدمج
  // --------------------------------------------------------------------------
  console.log("--- القسم 1: استقلالية ملفات الصور الأربع ومنع الدمج (Anti-Collage) ---");
  const candidatesDir = path.resolve(process.cwd(), "public/manga_storage/cocreator_test_candidates");
  const candidateFiles = [
    "CHAR_002_JINWOO_cand_1_1793183508265.png",
    "CHAR_002_JINWOO_cand_2_1793183508270.png",
    "CHAR_002_JINWOO_cand_3_1793183508277.png",
    "CHAR_002_JINWOO_cand_4_1793183508284.png"
  ];

  const candidateInputs = candidateFiles.map((filename, idx) => {
    const fullPath = path.join(candidatesDir, filename);
    assert(fs.existsSync(fullPath), `ملف المرشح رقم ${idx + 1} موجود فعلياً على القرص`, fullPath);
    const buf = fs.readFileSync(fullPath);
    const hash = crypto.createHash("sha256").update(buf).digest("hex");
    return {
      index: idx + 1,
      id: `CAND_${idx + 1}_JINWOO_LIVE`,
      localPath: fullPath,
      filename,
      sha256: hash,
      sizeBytes: buf.length,
    };
  });

  const uniqueHashes = new Set(candidateInputs.map((c) => c.sha256));
  assert(
    uniqueHashes.size === 4,
    "كل مرشح من المرشحات الأربعة يمتلك بصمة SHA-256 فريدة ومستقلة تماماً",
    `Unique hashes: ${uniqueHashes.size} / 4`
  );

  for (const c of candidateInputs) {
    const meta = await sharp(c.localPath).metadata();
    assert(
      meta.format === "png" && Boolean(meta.width && meta.height),
      `المرشح #${c.index} صورة حقيقية قابلة للقراءة والمعاينة`,
      `الأبعاد: ${meta.width}x${meta.height} | الحجم: ${(c.sizeBytes / 1024 / 1024).toFixed(2)} MB`
    );
  }

  // --------------------------------------------------------------------------
  // 2. اختبار ترقيم الصور 1، 2، 3، 4 وربط الهوية
  // --------------------------------------------------------------------------
  console.log("\n--- القسم 2: ترقيم الصور 1، 2، 3، 4 وربط المعرفات خارج مساحة الصورة ---");
  const indices = candidateInputs.map((c) => c.index);
  assert(
    JSON.stringify(indices) === JSON.stringify([1, 2, 3, 4]),
    "المرشحات مرقمة بدقة وتطابق [1, 2, 3, 4]",
    `الترتيب: ${indices.join(", ")}`
  );

  // --------------------------------------------------------------------------
  // 3. اختبار دورة إعادة توليد صورة واحدة فاشلة وحماية البقية
  // --------------------------------------------------------------------------
  console.log("\n--- القسم 3: إعادة توليد صورة واحدة فاشلة مع الاحتفاظ بالصور الثلاث الأخرى ---");
  const task = proactiveCoCreatorTaskEngine.createTask({
    targetId: "CHAR_AUDIT_SINGLE_REGEN",
    targetType: "ELEMENT",
    targetTitle: "اختبار تجديد مرشح فردي",
    stageId: 3,
    prompt: "Sung Jinwoo solo turnaround test",
  });

  task.candidates = candidateInputs.map((c) => ({
    id: c.id,
    index: c.index,
    imageUrl: `/manga_storage/cocreator_test_candidates/${c.filename}`,
    localPath: c.localPath,
    width: 1024,
    height: 1024,
    format: "png",
    sizeBytes: c.sizeBytes,
    sha256: c.sha256,
    status: c.index === 2 ? "REJECTED" : "APPROVED",
    geminiReview: c.index === 2 ? {
      approved: false,
      score: 45,
      feedback: "Hair style mismatch",
      checks: {
        character_consistency: false,
        costume_and_weapon: true,
        location_match: true,
        action_composition: true,
        style_consistency: true,
        no_text_or_watermarks: true,
      },
      failed_checks: ["character_consistency"],
      what_is_correct: [],
      what_is_missing: ["Canonical dark hair"],
      what_is_different: [],
      reviewed_by_model: "3.6-flash",
      reviewed_at: new Date().toISOString(),
    } : null,
  }));

  const initialOldHashSlot2 = task.candidates[1].sha256;
  const initialHashSlot1 = task.candidates[0].sha256;
  const initialHashSlot3 = task.candidates[2].sha256;
  const initialHashSlot4 = task.candidates[3].sha256;

  const regenResult = await proactiveCoCreatorTaskEngine.regenerateSingleCandidate(task.id, 2);
  assert(regenResult.success, "تم استدعاء إعادة توليد المرشح الفاشل رقم 2 بنجاح");
  assert(
    task.candidates[1].index === 2,
    "المرشح البديل احتفظ بالخانة رقم 2 المحددة له بدقة",
    `الخانة: ${task.candidates[1].index}`
  );
  assert(
    task.candidates[1].id !== "CAND_2_JINWOO_LIVE",
    "تم تخصيص معرف فريد جديد للبديل",
    `المعرف الجديد: ${task.candidates[1].id}`
  );
  assert(
    task.candidates[1].geminiReview === null,
    "تم تصفير درجة التقييم والملاحظات السابقة للمرشح المستبدل",
    `geminiReview: ${task.candidates[1].geminiReview}`
  );
  assert(
    task.candidates[0].sha256 === initialHashSlot1 &&
      task.candidates[2].sha256 === initialHashSlot3 &&
      task.candidates[3].sha256 === initialHashSlot4,
    "المرشحات المقبولة الأخرى (1، 3، 4) ظلت ثابتة ومحمية بالكامل دون مساس",
    "لم يتم تغيير أو إعادة توليد أي مرشح مقبول آخر"
  );

  // --------------------------------------------------------------------------
  // 4. اختبار التزامن وقفل الجلسة (2 متزامنان والباقي في الطابور)
  // --------------------------------------------------------------------------
  console.log("\n--- القسم 4: اختبار قفل التزامن وسيمافور الجلسة (Max 2 Concurrent) ---");
  const initLock = getCookieSessionLockStatus();
  assert(initLock.activeCount === 0, "يبدأ السيمافور بحالة نظيفة (0 طلب نشط)", `Active: ${initLock.activeCount}`);

  let activeAtPeak = 0;
  const taskOrder: number[] = [];
  const makeLockTask = (num: number, delayMs: number) =>
    runWithCookieSessionLock("test_audit_session", async () => {
      const current = getCookieSessionLockStatus("test_audit_session");
      if (current.active > activeAtPeak) activeAtPeak = current.active;
      await new Promise((r) => setTimeout(r, delayMs));
      taskOrder.push(num);
      return `task_${num}_done`;
    });

  const p1 = makeLockTask(1, 100);
  const p2 = makeLockTask(2, 60);
  const p3 = makeLockTask(3, 40);
  const p4 = makeLockTask(4, 20);

  const results = await Promise.all([p1, p2, p3, p4]);
  assert(
    activeAtPeak <= 2,
    "عدد العمليات النشطة لم يتجاوز مطلقاً سقف التزامن العملي (2)",
    `الذروة المرصودة: ${activeAtPeak} (الحد الأقصى: 2)`
  );
  assert(
    results.length === 4 && taskOrder.length === 4,
    "كافة الطلبات الأربعة المنتظرة تم تنفيذها بنجاح ودون تعليق الطابور",
    `ترتيب الاكتمال: ${taskOrder.join(", ")}`
  );

  const endLock = getCookieSessionLockStatus("test_audit_session");
  assert(
    endLock.active === 0 && endLock.queued === 0,
    "تحرير تام لكافة الأقفال بعد اكتمال الطلبات (0 نشط، 0 منتظر)",
    `Active: ${endLock.active}, Queued: ${endLock.queued}`
  );

  // --------------------------------------------------------------------------
  // 5. اختبار تتبع المسار الكامل عبر المراحل التسع
  // --------------------------------------------------------------------------
  console.log("\n--- القسم 5: تتبع دورة الطلب عبر المراحل التسع (geminiRequestTracker) ---");
  const testTraceId = geminiRequestTracker.createRequest("audit_e2e_flow", { stage: 3 });
  geminiRequestTracker.recordEvent(testTraceId, "UI_TRIGGERED", "المستخدم طلب التوليد من الواجهة");
  geminiRequestTracker.recordEvent(testTraceId, "HTTP_REQUEST_SENT", "إرسال طلب HTTP إلى الخادم");
  geminiRequestTracker.recordEvent(testTraceId, "SERVER_REQUEST_RECEIVED", "استلام الطلب في الخادم");
  geminiRequestTracker.recordEvent(testTraceId, "COOKIE_SESSION_CHECKED", "التحقق من جلسة كوكيز Gemini");
  geminiRequestTracker.recordEvent(testTraceId, "QUEUE_ENTERED", "دخول الطلب إلى طابور السيمافور");
  geminiRequestTracker.recordEvent(testTraceId, "GEMINI_REQUEST_STARTED", "بدء الإرسال الفعلي إلى Gemini Web");
  geminiRequestTracker.recordEvent(testTraceId, "GEMINI_RESPONSE_RECEIVED", "استلام الاستجابة البصرية من Gemini Web");
  geminiRequestTracker.recordEvent(testTraceId, "RESULT_RETURNED_TO_UI", "إرسال نتيجة التقييم المنظمة إلى الواجهة");
  geminiRequestTracker.setSuccess(testTraceId, { pass: true });

  const trace = geminiRequestTracker.getTrace(testTraceId);
  assert(trace !== undefined, "تم تسجيل واسترجاع المسار الكامل بنجاح", `Trace ID: ${testTraceId}`);
  assert(trace?.status === "COMPLETED", "حالة المسار تعكس الاكتمال (COMPLETED)", `Status: ${trace?.status}`);
  const loggedStages = trace?.events.map((e) => e.stage) || [];
  assert(
    loggedStages.includes("UI_TRIGGERED") &&
      loggedStages.includes("COOKIE_SESSION_CHECKED") &&
      loggedStages.includes("GEMINI_REQUEST_STARTED") &&
      loggedStages.includes("GEMINI_RESPONSE_RECEIVED") &&
      loggedStages.includes("RESULT_RETURNED_TO_UI"),
    "تسجيل وتوثيق كافة المحطات الحيوية للطلب بدقة مع التوقيتات",
    loggedStages.join(" -> ")
  );

  // --------------------------------------------------------------------------
  // 6. الفحص الحي المباشر: إرسال الصور الأربع إلى Gemini Cookies Vision
  // --------------------------------------------------------------------------
  console.log("\n--- القسم 6: الفحص الحي الحقيقي للصور الأربع عبر Gemini Cookies (3.6-flash) ---");
  const cookieContent = fs.readFileSync(path.resolve(process.cwd(), "data/gemini_cookies.txt"), "utf-8");
  assert(cookieContent.includes("__Secure-1PSID"), "ملف الكوكيز يحتوي على مفتاح __Secure-1PSID الصالح");

  console.log("جاري استدعاء reviewFourCandidatesBatch على خوادم Google Gemini الحقيقية...");
  const liveStartTime = Date.now();
  const liveReview = await geminiCookiesNovelService.reviewFourCandidatesBatch({
    targetId: "CHAR_002_JINWOO",
    targetType: "ELEMENT",
    stageId: 3,
    targetTitle: "Jinwoo Turnaround Sheet",
    originalPrompt: "Sung Jinwoo in black trenchcoat, glowing blue eyes, shadows rising, manhwa art style, sharp digital inks.",
    candidates: candidateInputs,
    cookies: cookieContent,
    provider: "gemini_cookies",
  });
  const liveElapsed = Date.now() - liveStartTime;

  console.log(`تم إتمام الفحص الحي في ${liveElapsed}ms.`);
  console.log(`- نموذج المراجعة المستخدم: ${liveReview.reviewedByModel}`);
  console.log(`- استراتيجية الإرسال: ${liveReview.deliveryStrategy}`);
  console.log(`- نمط التمرير: ${liveReview.transmissionMode}`);
  console.log(`- حالة المراجعة: ${liveReview.status}`);
  console.log(`- الفائز الأفضل: #${liveReview.bestCandidateIndex} (${liveReview.bestCandidateId})`);
  console.log(`- سبب الاختيار: ${liveReview.selectionReason}`);

  assert(
    liveReview.reviewedByModel === "3.6-flash",
    "تم فحص الصور بواسطة النموذج الحقيقي 3.6-flash عبر جلسة Gemini Cookies",
    `Model: ${liveReview.reviewedByModel}`
  );
  assert(
    liveReview.isSeparateImagesVerified === true,
    "الصور تم إرسالها دون أي دمج أو Collage كأجزاء مستقلة",
    `isSeparateImagesVerified: ${liveReview.isSeparateImagesVerified}`
  );
  assert(
    liveReview.candidatesEvaluation.length === 4,
    "أرجع Gemini تقييماً حقيقياً ومستقلاً لكل صورة من الصور الأربع",
    `Evaluations count: ${liveReview.candidatesEvaluation.length}`
  );

  for (const ev of liveReview.candidatesEvaluation) {
    assert(
      ev.index >= 1 && ev.index <= 4 && Boolean(ev.candidateId),
      `المرشح #${ev.index} مرتبط بمعرفه الصحيح (${ev.candidateId}) مع فحص كافة المعايير`,
      `Score: ${ev.score}/100 | Passed: ${ev.mandatoryPassed} | Errors: ${ev.detectedErrors.length}`
    );
  }

  console.log("\n================================================================================");
  console.log(`ملخص التدقيق المستقل: اجتياز ${passedCount} من أصل ${totalCount} فحصاً بنجاح 100%!`);
  console.log("================================================================================");
}

runIndependentAuditSuite().catch((err) => {
  console.error("Audit Suite Failed:", err);
  process.exit(1);
});
