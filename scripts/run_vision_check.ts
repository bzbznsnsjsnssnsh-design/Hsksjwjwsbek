import fs from "fs";
import path from "path";
import { geminiCookiesNovelService } from "../server/geminiCookiesNovelService.ts";

async function runVisionChecks() {
  console.log("=== تشغيل فحص الرؤية الحقيقي (Gemini Vision) للمرشحات الناتجة ===");

  const cookieFilePath = path.resolve(process.cwd(), "data/gemini_cookies.txt");
  const cookies = fs.readFileSync(cookieFilePath, "utf-8");

  const reportPath = path.resolve(process.cwd(), "docs/proactive_cocreator_master_audit_results.json");
  const report = JSON.parse(fs.readFileSync(reportPath, "utf-8"));

  for (let i = 0; i < report.generationResults.length; i++) {
    const item = report.generationResults[i];
    if (item.candidates && item.candidates.length > 0) {
      const cand = item.candidates[0];
      console.log(`\nفحص المرشح 1 للهدف: ${item.targetId} (${path.basename(cand.filePath)})`);
      try {
        const review = await geminiCookiesNovelService.reviewReferenceImage({
          cookies,
          localImagePath: cand.filePath,
          reference: {
            reference_id: item.targetId,
            category: item.stageId === 3 ? "CHARACTER" : item.stageId === 4 ? "LOCATION" : "SCENE",
            name: item.targetTitle,
            description: item.prompt,
            visual_traits: ["Manhwa art style", "High contrast linework", "Detailed composition"],
            immutable_constraints: ["No watermarks", "High aesthetic fidelity"],
            prompt: item.prompt,
            file_name: path.basename(cand.filePath),
            image_url: cand.filePath,
            status: "ready"
          } as any
        });

        console.log(`✓ نتيجة الفحص: معتمد = ${review.approved}, التناسق = ${JSON.stringify(review.consistency)}`);
        item.geminiVisionVerified = Boolean(review.approved);
        item.geminiVisionNotes = `تم الفحص بنجاح بواسطة ${review.reviewed_by_model}. الملاحظات: ${JSON.stringify(review.consistency || {})}`;
      } catch (err: any) {
        console.warn(`! تعذر فحص الرؤية: ${err?.message}`);
        item.geminiVisionNotes = `تعذر فحص الرؤية: ${err?.message || "خطأ غير متوقع"}`;
      }
    }
  }

  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf-8");
  console.log("✓ تم تحديث تقرير الفحص الشامل بنجاح!");
}

runVisionChecks().catch(console.error);
