/**
 * Test Suite: Multi-Reference Image Atlas & Dynamic Per-Scene Binding
 * Verifies Section 5 & Section 6 of NOVEL → MANGA Specification:
 * - 3, 7, 16, 17, 32, 33 references partitioning
 * - 4x4 grid, 01 to 16 numbering, contain-fit, manifest JSON validation
 * - Dynamic scene binding with 3 distinct scenes
 */

import fs from "fs";
import path from "path";
import sharp from "sharp";
import {
  buildSingleReferenceAtlas,
  buildMultiReferenceAtlases,
  buildSceneReferenceAtlases,
  type AtlasReferenceItem,
} from "../server/referenceAtlasBuilder.ts";
import type {
  StudioProductionElement,
  StudioLocationItem,
  StudioSceneItem,
} from "../src/types/novelToManga.ts";

async function runAtlasTests() {
  console.log("================================================================================");
  console.log("🚀 STARTING MULTI-REFERENCE IMAGE ATLAS VERIFICATION SUITE");
  console.log("================================================================================");

  const testDir = path.resolve(process.cwd(), "public/manga_storage/test_atlas_samples");
  if (!fs.existsSync(testDir)) fs.mkdirSync(testDir, { recursive: true });

  // Generate 4 sample colored images to act as distinct reference images
  const sampleColors = [
    { name: "red", r: 220, g: 38, b: 38 },
    { name: "blue", r: 37, g: 99, b: 235 },
    { name: "emerald", r: 16, g: 185, b: 129 },
    { name: "amber", r: 217, g: 119, b: 6 },
  ];

  const sampleImages: string[] = [];
  for (const color of sampleColors) {
    const imgPath = path.join(testDir, `sample_${color.name}.png`);
    await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 4,
        background: { r: color.r, g: color.g, b: color.b, alpha: 1 },
      },
    })
      .png()
      .toFile(imgPath);
    sampleImages.push(imgPath);
  }

  function createMockReferences(count: number): AtlasReferenceItem[] {
    const list: AtlasReferenceItem[] = [];
    const types: AtlasReferenceItem["type"][] = ["character", "weapon", "location", "creature", "item"];
    for (let i = 1; i <= count; i++) {
      const type = types[(i - 1) % types.length];
      const img = sampleImages[(i - 1) % sampleImages.length];
      list.push({
        reference_id: `REF_${String(i).padStart(3, "0")}`,
        type,
        name: `Reference Element ${i}`,
        description: `Description for element ${i}`,
        source_image: img,
        source_disk_path: img,
      });
    }
    return list;
  }

  const results: Record<string, { pass: boolean; details: any }> = {};

  // Test 1: 3 References
  console.log("\n[TEST 1] Testing 3 References -> Expected: 1 Atlas, 3 Filled Cells...");
  const refs3 = createMockReferences(3);
  const bundle3 = await buildMultiReferenceAtlases({
    sceneId: "SCENE_TEST_03",
    references: refs3,
    targetResolution: 4096, // Using 4096 for fast unit testing execution
  });
  const pass1 = bundle3.total_atlases_count === 1 && bundle3.atlases[0].filled_cells === 3;
  console.log(`Result 1: ${pass1 ? "PASS" : "FAIL"} | Atlases: ${bundle3.total_atlases_count}, Filled: ${bundle3.atlases[0]?.filled_cells}`);
  results["3_refs"] = { pass: pass1, details: { atlases: bundle3.total_atlases_count, filled: bundle3.atlases[0]?.filled_cells } };

  // Test 2: 7 References
  console.log("\n[TEST 2] Testing 7 References -> Expected: 1 Atlas, 7 Filled Cells...");
  const refs7 = createMockReferences(7);
  const bundle7 = await buildMultiReferenceAtlases({
    sceneId: "SCENE_TEST_07",
    references: refs7,
    targetResolution: 4096,
  });
  const pass2 = bundle7.total_atlases_count === 1 && bundle7.atlases[0].filled_cells === 7;
  console.log(`Result 2: ${pass2 ? "PASS" : "FAIL"} | Atlases: ${bundle7.total_atlases_count}, Filled: ${bundle7.atlases[0]?.filled_cells}`);
  results["7_refs"] = { pass: pass2, details: { atlases: bundle7.total_atlases_count, filled: bundle7.atlases[0]?.filled_cells } };

  // Test 3: 16 References (Exact 1 Atlas capacity)
  console.log("\n[TEST 3] Testing 16 References -> Expected: 1 Atlas, 16 Filled Cells...");
  const refs16 = createMockReferences(16);
  const bundle16 = await buildMultiReferenceAtlases({
    sceneId: "SCENE_TEST_16",
    references: refs16,
    targetResolution: 4096,
  });
  const pass3 = bundle16.total_atlases_count === 1 && bundle16.atlases[0].filled_cells === 16;
  console.log(`Result 3: ${pass3 ? "PASS" : "FAIL"} | Atlases: ${bundle16.total_atlases_count}, Filled: ${bundle16.atlases[0]?.filled_cells}`);
  results["16_refs"] = { pass: pass3, details: { atlases: bundle16.total_atlases_count, filled: bundle16.atlases[0]?.filled_cells } };

  // Test 4: 17 References (Auto split into 2 Atlases)
  console.log("\n[TEST 4] Testing 17 References -> Expected: 2 Atlases (Atlas 1 = 16, Atlas 2 = 1)...");
  const refs17 = createMockReferences(17);
  const bundle17 = await buildMultiReferenceAtlases({
    sceneId: "SCENE_TEST_17",
    references: refs17,
    targetResolution: 4096,
  });
  const pass4 =
    bundle17.total_atlases_count === 2 &&
    bundle17.atlases[0].filled_cells === 16 &&
    bundle17.atlases[1].filled_cells === 1;
  console.log(`Result 4: ${pass4 ? "PASS" : "FAIL"} | Atlases: ${bundle17.total_atlases_count}, Atlas 1: ${bundle17.atlases[0]?.filled_cells}, Atlas 2: ${bundle17.atlases[1]?.filled_cells}`);
  results["17_refs"] = { pass: pass4, details: { atlases: bundle17.total_atlases_count, a1: bundle17.atlases[0]?.filled_cells, a2: bundle17.atlases[1]?.filled_cells } };

  // Test 5: 32 References (Auto split into 2 full Atlases)
  console.log("\n[TEST 5] Testing 32 References -> Expected: 2 Atlases (Atlas 1 = 16, Atlas 2 = 16)...");
  const refs32 = createMockReferences(32);
  const bundle32 = await buildMultiReferenceAtlases({
    sceneId: "SCENE_TEST_32",
    references: refs32,
    targetResolution: 4096,
  });
  const pass5 =
    bundle32.total_atlases_count === 2 &&
    bundle32.atlases[0].filled_cells === 16 &&
    bundle32.atlases[1].filled_cells === 16;
  console.log(`Result 5: ${pass5 ? "PASS" : "FAIL"} | Atlases: ${bundle32.total_atlases_count}, Atlas 1: ${bundle32.atlases[0]?.filled_cells}, Atlas 2: ${bundle32.atlases[1]?.filled_cells}`);
  results["32_refs"] = { pass: pass5, details: { atlases: bundle32.total_atlases_count, a1: bundle32.atlases[0]?.filled_cells, a2: bundle32.atlases[1]?.filled_cells } };

  // Test 6: 33 References (Auto split into 3 Atlases)
  console.log("\n[TEST 6] Testing 33 References -> Expected: 3 Atlases (Atlas 1 = 16, Atlas 2 = 16, Atlas 3 = 1)...");
  const refs33 = createMockReferences(33);
  const bundle33 = await buildMultiReferenceAtlases({
    sceneId: "SCENE_TEST_33",
    references: refs33,
    targetResolution: 4096,
  });
  const pass6 =
    bundle33.total_atlases_count === 3 &&
    bundle33.atlases[0].filled_cells === 16 &&
    bundle33.atlases[1].filled_cells === 16 &&
    bundle33.atlases[2].filled_cells === 1;
  console.log(`Result 6: ${pass6 ? "PASS" : "FAIL"} | Atlases: ${bundle33.total_atlases_count}, A1: ${bundle33.atlases[0]?.filled_cells}, A2: ${bundle33.atlases[1]?.filled_cells}, A3: ${bundle33.atlases[2]?.filled_cells}`);
  results["33_refs"] = { pass: pass6, details: { atlases: bundle33.total_atlases_count, a1: bundle33.atlases[0]?.filled_cells, a2: bundle33.atlases[1]?.filled_cells, a3: bundle33.atlases[2]?.filled_cells } };

  // Test 7: Manifest integrity and disk presence
  console.log("\n[TEST 7] Testing Manifest and Image File on Disk...");
  const firstAtlas = bundle16.atlases[0];
  const imgExists = fs.existsSync(firstAtlas.file_path);
  const manifestPath = firstAtlas.file_path.replace(/\.png$/i, ".manifest.json");
  const manifestExists = fs.existsSync(manifestPath);
  const manifestContent = manifestExists ? JSON.parse(fs.readFileSync(manifestPath, "utf-8")) : null;
  const pass7 = imgExists && manifestExists && manifestContent?.sha256 === firstAtlas.sha256 && manifestContent?.grid === "4x4";
  console.log(`Result 7: ${pass7 ? "PASS" : "FAIL"} | Image exists: ${imgExists}, Manifest exists: ${manifestExists}, Grid: ${manifestContent?.grid}`);
  results["manifest_verification"] = { pass: pass7, details: { imgExists, manifestExists, shaMatch: manifestContent?.sha256 === firstAtlas.sha256 } };

  // Test 8: Dynamic Scene Binding across 3 distinct scenes
  console.log("\n[TEST 8] Testing Dynamic Reference Atlas Binding across 3 distinct scenes...");

  const mockElements: StudioProductionElement[] = [
    {
      id: "CHAR_SUNG",
      name: "سونغ جين وو",
      type: "CHARACTER",
      role: "بطل القصة ومقاتل الظلال",
      approved_image_url: sampleImages[0],
      attached_item_ids: ["WEAPON_DAGGER"],
    },
    {
      id: "WEAPON_DAGGER",
      name: "خنجر الأنياب",
      type: "WEAPON",
      approved_image_url: sampleImages[1],
    },
    {
      id: "CHAR_CHA",
      name: "تشا هاي إن",
      type: "CHARACTER",
      role: "صيادة من الفئة S",
      approved_image_url: sampleImages[2],
    },
    {
      id: "MONSTER_IGRIS",
      name: "فارس الظلال إغريس",
      type: "CREATURE",
      approved_image_url: sampleImages[3],
    },
  ];

  const mockLocations: StudioLocationItem[] = [
    {
      id: "LOC_DUNGEON",
      name: "بوابة الزنزانة المزدوجة",
      type: "dungeon",
      approved_image_url: sampleImages[1],
    },
    {
      id: "LOC_COLOSSEUM",
      name: "حلبة العرش الملكي",
      type: "colosseum",
      approved_image_url: sampleImages[3],
    },
  ];

  // Scene 1: Sung + Dagger + Dungeon
  const scene1: StudioSceneItem = {
    id: "SCENE_001_DUEL",
    scene_number: 1,
    title: "مواجهة الزنزانة المزدوجة",
    narrative: "سونغ جين وو يشهر خنجر الأنياب في بوابة الزنزانة المزدوجة المظلمة.",
    characters: ["سونغ جين وو"],
    location_id: "LOC_DUNGEON",
    location_name: "بوابة الزنزانة المزدوجة",
    status: "PENDING",
  };

  // Scene 2: Cha Hae-in + Colosseum
  const scene2: StudioSceneItem = {
    id: "SCENE_002_CHA",
    scene_number: 2,
    title: "تدريب تشا هاي إن",
    narrative: "تشا هاي إن في حلبة العرش الملكي تستعرض مهاراتها بسيفها اللامع.",
    characters: ["تشا هاي إن"],
    location_id: "LOC_COLOSSEUM",
    location_name: "حلبة العرش الملكي",
    status: "PENDING",
  };

  // Scene 3: Sung + Igris + Colosseum
  const scene3: StudioSceneItem = {
    id: "SCENE_003_IGRIS",
    scene_number: 3,
    title: "نزال فارس الظلال إغريس",
    narrative: "سونغ جين وو يقاتل فارس الظلال إغريس في حلبة العرش الملكي.",
    characters: ["سونغ جين وو"],
    location_id: "LOC_COLOSSEUM",
    location_name: "حلبة العرش الملكي",
    status: "PENDING",
  };

  const sceneBundle1 = await buildSceneReferenceAtlases({ scene: scene1, elements: mockElements, locations: mockLocations, targetResolution: 4096 });
  const sceneBundle2 = await buildSceneReferenceAtlases({ scene: scene2, elements: mockElements, locations: mockLocations, targetResolution: 4096 });
  const sceneBundle3 = await buildSceneReferenceAtlases({ scene: scene3, elements: mockElements, locations: mockLocations, targetResolution: 4096 });

  const scene1RefIds = sceneBundle1.atlases[0].references.map((r) => r.reference_id);
  const scene2RefIds = sceneBundle2.atlases[0].references.map((r) => r.reference_id);
  const scene3RefIds = sceneBundle3.atlases[0].references.map((r) => r.reference_id);

  console.log("Scene 1 Ref IDs:", scene1RefIds);
  console.log("Scene 2 Ref IDs:", scene2RefIds);
  console.log("Scene 3 Ref IDs:", scene3RefIds);

  const scene1HasExpected = scene1RefIds.includes("CHAR_SUNG") && scene1RefIds.includes("WEAPON_DAGGER") && scene1RefIds.includes("LOC_DUNGEON");
  const scene2HasExpected = scene2RefIds.includes("CHAR_CHA") && scene2RefIds.includes("LOC_COLOSSEUM") && !scene2RefIds.includes("CHAR_SUNG");
  const scene3HasExpected = scene3RefIds.includes("CHAR_SUNG") && scene3RefIds.includes("MONSTER_IGRIS") && scene3RefIds.includes("LOC_COLOSSEUM") && !scene3RefIds.includes("CHAR_CHA");

  const pass8 = scene1HasExpected && scene2HasExpected && scene3HasExpected;
  console.log(`Result 8: ${pass8 ? "PASS" : "FAIL"} | Scene 1: ${scene1HasExpected}, Scene 2: ${scene2HasExpected}, Scene 3: ${scene3HasExpected}`);
  results["scene_binding"] = {
    pass: pass8,
    details: { scene1RefIds, scene2RefIds, scene3RefIds },
  };

  console.log("\n================================================================================");
  console.log("ALL ATLAS ENGINE TESTS COMPLETED");
  console.log("Summary:", JSON.stringify(results, null, 2));
  console.log("================================================================================");

  const allPassed = Object.values(results).every((r) => r.pass);
  if (!allPassed) {
    process.exit(1);
  }
}

runAtlasTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
