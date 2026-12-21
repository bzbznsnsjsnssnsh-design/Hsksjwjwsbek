/**
 * Multi-Reference Image Atlas Builder — NOVEL → MANGA
 *
 * Replaces legacy PDF reference packs with programmatic, high-resolution 4x4 image atlases.
 * Target specifications:
 * - Full Atlas: 8192x8192 px (default target, with 4096x4096 option)
 * - Grid: 4 rows x 4 columns = 16 cells per atlas
 * - Cell target: 2048x2048 px (or 1024x1024 for 4K)
 * - Numbered frames: 01 to 16 with high-contrast badge overlays
 * - Contain fit: Original aspect ratios preserved 100%, neutral padding (no stretching or cropping)
 * - Partitioning: >16 partitioned into Atlas 1 (01-16), Atlas 2 (17-32), Atlas 3 (33-48). Max 48 per scene.
 * - JSON Manifest for each atlas.
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";
import sharp from "sharp";
import type {
  StudioProductionElement,
  StudioLocationItem,
  StudioSceneItem,
  ReferenceAtlasCell,
  ReferenceAtlasManifest,
  SceneAtlasesBundle,
} from "../src/types/novelToManga.ts";
import { resolveImageDiskPath } from "./referencePdfPackBuilder.ts";

// Restrict libvips cache to prevent memory bloat on large 8K compositions
sharp.cache(false);
sharp.concurrency(1);

export interface AtlasReferenceItem {
  reference_id: string;
  type: "character" | "costume" | "weapon" | "item" | "monster" | "creature" | "location" | "environment" | "prop" | "general";
  name: string;
  description?: string;
  source_image: string;
  source_disk_path?: string;
}

export interface BuildAtlasOptions {
  sceneId: string;
  atlasNumber?: number;
  totalAtlases?: number;
  references: AtlasReferenceItem[];
  excludedReferences?: Array<{ reference_id: string; name: string; reason: string }>;
  targetResolution?: 8192 | 4096;
  outputFormat?: "png" | "jpeg";
  quality?: number;
}

export interface BuildAtlasResult {
  success: boolean;
  manifest: ReferenceAtlasManifest | null;
  filePath: string | null;
  fileUrl: string | null;
  error?: string;
}

const ATLAS_STORAGE_DIR = path.resolve(process.cwd(), "public/manga_storage/atlases");

/**
 * Ensures atlas output directory exists
 */
function ensureAtlasStorageDir(): void {
  if (!fs.existsSync(ATLAS_STORAGE_DIR)) {
    fs.mkdirSync(ATLAS_STORAGE_DIR, { recursive: true });
  }
}

/**
 * Generates an SVG badge for cell numbering (01 to 16)
 */
function createCellBadgeSvg(label: string, name: string, type: string, cellWidth: number): Buffer {
  // Scale badge according to cell width
  const scale = cellWidth / 2048;
  const badgeWidth = Math.round(280 * scale);
  const badgeHeight = Math.round(110 * scale);
  const fontSizeLabel = Math.round(52 * scale);
  const fontSizeName = Math.round(26 * scale);
  const fontSizeType = Math.round(20 * scale);

  const cleanName = (name || "").replace(/[<>&"]/g, "").slice(0, 24);
  const cleanType = (type || "").toUpperCase().replace(/[<>&"]/g, "").slice(0, 16);

  const svg = `
  <svg width="${badgeWidth}" height="${badgeHeight}" viewBox="0 0 ${badgeWidth} ${badgeHeight}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${badgeWidth}" height="${badgeHeight}" rx="${Math.round(14 * scale)}" fill="#020617" fill-opacity="0.92" stroke="#10b981" stroke-width="${Math.round(3 * scale)}" />
    <rect x="${Math.round(8 * scale)}" y="${Math.round(8 * scale)}" width="${Math.round(84 * scale)}" height="${Math.round(badgeHeight - 16 * scale)}" rx="${Math.round(8 * scale)}" fill="#10b981" />
    <text x="${Math.round(50 * scale)}" y="${Math.round(badgeHeight / 2 + fontSizeLabel * 0.35)}" font-family="monospace, sans-serif" font-weight="900" font-size="${fontSizeLabel}" fill="#020617" text-anchor="middle">${label}</text>
    <text x="${Math.round(102 * scale)}" y="${Math.round(36 * scale)}" font-family="sans-serif" font-weight="700" font-size="${fontSizeName}" fill="#f8fafc">${cleanName}</text>
    <text x="${Math.round(102 * scale)}" y="${Math.round(68 * scale)}" font-family="sans-serif" font-weight="600" font-size="${fontSizeType}" fill="#94a3b8">${cleanType}</text>
  </svg>
  `;
  return Buffer.from(svg.trim());
}

/**
 * Creates empty cell SVG placeholder
 */
function createEmptyCellSvg(label: string, cellWidth: number, cellHeight: number): Buffer {
  const scale = cellWidth / 2048;
  const fontSize = Math.round(72 * scale);
  const svg = `
  <svg width="${cellWidth}" height="${cellHeight}" viewBox="0 0 ${cellWidth} ${cellHeight}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${cellWidth}" height="${cellHeight}" fill="#0b1120" />
    <rect x="4" y="4" width="${cellWidth - 8}" height="${cellHeight - 8}" fill="none" stroke="#1e293b" stroke-width="2" stroke-dasharray="8 8" />
    <text x="${cellWidth / 2}" y="${cellHeight / 2}" font-family="sans-serif" font-weight="700" font-size="${fontSize}" fill="#334155" text-anchor="middle" dominant-baseline="middle">[FRAME ${label} — EMPTY]</text>
  </svg>
  `;
  return Buffer.from(svg.trim());
}

/**
 * Builds a single 4x4 Multi-Reference Image Atlas with up to 16 references
 */
export async function buildSingleReferenceAtlas(options: BuildAtlasOptions): Promise<BuildAtlasResult> {
  ensureAtlasStorageDir();

  const {
    sceneId,
    atlasNumber = 1,
    totalAtlases = 1,
    references,
    excludedReferences = [],
    targetResolution = 8192,
    outputFormat = "png",
    quality = 90,
  } = options;

  const totalCells = 16;
  const numRows = 4;
  const numCols = 4;
  const cellWidth = Math.floor(targetResolution / numCols);
  const cellHeight = Math.floor(targetResolution / numRows);
  const borderThickness = 4;

  const atlasId = `${sceneId}_ATLAS_${String(atlasNumber).padStart(2, "0")}`;
  const timestamp = Date.now();
  const fileExt = outputFormat === "jpeg" ? "jpg" : "png";
  const fileName = `${atlasId}_${targetResolution}x${targetResolution}_${timestamp}.${fileExt}`;
  const filePath = path.join(ATLAS_STORAGE_DIR, fileName);
  const fileUrl = `/manga_storage/atlases/${fileName}`;

  try {
    const compositeOperations: sharp.OverlayOptions[] = [];
    const atlasCells: ReferenceAtlasCell[] = [];

    // Slice up to 16 references for this atlas
    const sliceRefs = references.slice(0, 16);

    for (let index = 0; index < totalCells; index++) {
      const row = Math.floor(index / numCols);
      const col = index % numCols;
      const left = col * cellWidth;
      const top = row * cellHeight;
      const label = String(index + 1).padStart(2, "0");

      if (index < sliceRefs.length) {
        const item = sliceRefs[index];
        let diskPath = item.source_disk_path || resolveImageDiskPath(item.source_image);

        let cellBuffer: Buffer;
        if (diskPath && fs.existsSync(diskPath)) {
          // Resize containing original aspect ratio on neutral dark background
          cellBuffer = await sharp(diskPath)
            .resize(cellWidth, cellHeight, {
              fit: "contain",
              background: { r: 15, g: 23, b: 42, alpha: 1 }, // Neutral slate-900
            })
            .toBuffer();
        } else {
          // Fallback if image path not on disk
          cellBuffer = await sharp({
            create: {
              width: cellWidth,
              height: cellHeight,
              channels: 4,
              background: { r: 15, g: 23, b: 42, alpha: 1 },
            },
          })
            .png()
            .toBuffer();
        }

        // Add badge overlay on top-left of this cell
        const badgeBuffer = createCellBadgeSvg(label, item.name, item.type, cellWidth);
        const cellWithBadge = await sharp(cellBuffer)
          .composite([
            {
              input: badgeBuffer,
              top: Math.round(20 * (cellWidth / 2048)),
              left: Math.round(20 * (cellWidth / 2048)),
            },
          ])
          .toBuffer();

        compositeOperations.push({
          input: cellWithBadge,
          top,
          left,
        });

        atlasCells.push({
          index: index + 1,
          label,
          reference_id: item.reference_id,
          type: item.type,
          name: item.name,
          description: item.description,
          source_image: item.source_image,
          source_disk_path: diskPath || undefined,
          cell_rect: { row, col, x: left, y: top, width: cellWidth, height: cellHeight },
          aspect_ratio_preserved: true,
        });
      } else {
        // Empty cell
        const emptySvg = createEmptyCellSvg(label, cellWidth, cellHeight);
        compositeOperations.push({
          input: emptySvg,
          top,
          left,
        });
      }
    }

    // Add high-contrast grid separator lines (vertical and horizontal borders)
    const separatorSvg = `
    <svg width="${targetResolution}" height="${targetResolution}" xmlns="http://www.w3.org/2000/svg">
      <!-- Outer border -->
      <rect x="0" y="0" width="${targetResolution}" height="${targetResolution}" fill="none" stroke="#334155" stroke-width="${borderThickness * 2}" />
      <!-- Vertical dividers -->
      <line x1="${cellWidth}" y1="0" x2="${cellWidth}" y2="${targetResolution}" stroke="#334155" stroke-width="${borderThickness}" />
      <line x1="${cellWidth * 2}" y1="0" x2="${cellWidth * 2}" y2="${targetResolution}" stroke="#334155" stroke-width="${borderThickness}" />
      <line x1="${cellWidth * 3}" y1="0" x2="${cellWidth * 3}" y2="${targetResolution}" stroke="#334155" stroke-width="${borderThickness}" />
      <!-- Horizontal dividers -->
      <line x1="0" y1="${cellHeight}" x2="${targetResolution}" y2="${cellHeight}" stroke="#334155" stroke-width="${borderThickness}" />
      <line x1="0" y1="${cellHeight * 2}" x2="${targetResolution}" y2="${cellHeight * 2}" stroke="#334155" stroke-width="${borderThickness}" />
      <line x1="0" y1="${cellHeight * 3}" x2="${targetResolution}" y2="${cellHeight * 3}" stroke="#334155" stroke-width="${borderThickness}" />
    </svg>
    `;

    compositeOperations.push({
      input: Buffer.from(separatorSvg.trim()),
      top: 0,
      left: 0,
    });

    // Create base background canvas
    const baseCanvas = sharp({
      create: {
        width: targetResolution,
        height: targetResolution,
        channels: 4,
        background: { r: 11, g: 17, b: 32, alpha: 1 },
      },
    });

    let pipeline = baseCanvas.composite(compositeOperations);
    if (outputFormat === "jpeg") {
      pipeline = pipeline.jpeg({ quality, mozjpeg: true });
    } else {
      pipeline = pipeline.png({ compressionLevel: 6 });
    }

    await pipeline.toFile(filePath);

    // Verify written file
    const fileStats = fs.statSync(filePath);
    const fileBuffer = fs.readFileSync(filePath);
    const sha256 = crypto.createHash("sha256").update(fileBuffer).digest("hex");

    // Double check dimensions with Sharp
    const metadata = await sharp(filePath).metadata();

    const manifest: ReferenceAtlasManifest = {
      scene_id: sceneId,
      atlas_id: atlasId,
      atlas_number: atlasNumber,
      total_atlases: totalAtlases,
      grid: "4x4",
      target_resolution: `${targetResolution}x${targetResolution}`,
      cell_target_resolution: `${cellWidth}x${cellHeight}`,
      actual_width: metadata.width || targetResolution,
      actual_height: metadata.height || targetResolution,
      cell_width: cellWidth,
      cell_height: cellHeight,
      total_cells: totalCells,
      filled_cells: sliceRefs.length,
      file_name: fileName,
      file_path: filePath,
      file_url: fileUrl,
      file_size_bytes: fileStats.size,
      sha256,
      created_at: new Date().toISOString(),
      references: atlasCells,
      excluded_references: excludedReferences.length > 0 ? excludedReferences : undefined,
    };

    // Save manifest JSON right beside atlas
    const manifestPath = filePath.replace(/\.(png|jpg|jpeg)$/i, ".manifest.json");
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf-8");

    console.log(
      `[ReferenceAtlasBuilder] ✓ Successfully built 4x4 Atlas ${atlasId}: ${manifest.actual_width}x${manifest.actual_height}px, ${sliceRefs.length}/16 cells filled (${(fileStats.size / 1024 / 1024).toFixed(2)} MB)`
    );

    return {
      success: true,
      manifest,
      filePath,
      fileUrl,
    };
  } catch (err: any) {
    console.error(`[ReferenceAtlasBuilder] Failed to build atlas ${atlasId}:`, err);
    return {
      success: false,
      manifest: null,
      filePath: null,
      fileUrl: null,
      error: err?.message || String(err),
    };
  }
}

/**
 * Builds multi-atlas set for any number of references (auto-partitioning 16 per atlas, max 3 atlases = 48)
 */
export async function buildMultiReferenceAtlases(params: {
  sceneId: string;
  references: AtlasReferenceItem[];
  targetResolution?: 8192 | 4096;
  outputFormat?: "png" | "jpeg";
}): Promise<SceneAtlasesBundle> {
  const { sceneId, references, targetResolution = 8192, outputFormat = "png" } = params;

  // Maximum 48 references allowed across 3 atlases (16 * 3)
  const MAX_REFS = 48;
  const included = references.slice(0, MAX_REFS);
  const excluded = references.slice(MAX_REFS).map((ref) => ({
    reference_id: ref.reference_id,
    name: ref.name,
    reason: "تجاوز الحد التنظيمي الأقصى للمراجع (48 مرجعًا عبر 3 أطالس كحد أقصى للمشهد الواحد).",
  }));

  // Calculate number of atlases required:
  // 1-16 => 1 atlas
  // 17-32 => 2 atlases
  // 33-48 => 3 atlases
  const totalAtlases = Math.max(1, Math.ceil(included.length / 16));
  const manifests: ReferenceAtlasManifest[] = [];

  for (let a = 0; a < totalAtlases; a++) {
    const startIdx = a * 16;
    const endIdx = startIdx + 16;
    const atlasRefs = included.slice(startIdx, endIdx);

    const result = await buildSingleReferenceAtlas({
      sceneId,
      atlasNumber: a + 1,
      totalAtlases,
      references: atlasRefs,
      excludedReferences: a === totalAtlases - 1 ? excluded : [],
      targetResolution,
      outputFormat,
    });

    if (result.success && result.manifest) {
      manifests.push(result.manifest);
    } else {
      throw new Error(`فشل إنشاء الأطلس رقم ${a + 1} للمشهد ${sceneId}: ${result.error}`);
    }
  }

  // Count types
  let charCount = 0;
  let locCount = 0;
  let itemCount = 0;
  for (const ref of included) {
    if (ref.type === "character" || ref.type === "costume") charCount++;
    else if (ref.type === "location" || ref.type === "environment") locCount++;
    else itemCount++;
  }

  return {
    scene_id: sceneId,
    atlases: manifests,
    total_references_count: included.length,
    total_atlases_count: manifests.length,
    character_refs_count: charCount,
    location_refs_count: locCount,
    item_refs_count: itemCount,
    created_at: new Date().toISOString(),
  };
}

/**
 * Dynamically resolves references for a specific Scene from Visual Bible and Locations
 * and compiles independent, scene-specific Atlases.
 */
export async function buildSceneReferenceAtlases(params: {
  scene: StudioSceneItem;
  elements: StudioProductionElement[];
  locations: StudioLocationItem[];
  targetResolution?: 8192 | 4096;
}): Promise<SceneAtlasesBundle> {
  const { scene, elements, locations, targetResolution = 8192 } = params;

  const scAny = scene as any;
  const sceneText = `${scAny.title || ""} ${scAny.narrative || ""} ${scAny.prompt || ""} ${scAny.description || ""} ${scAny.characters?.join(" ") || ""}`.toLowerCase();
  const sceneLocationId = scAny.location_id || "";
  const sceneLocationName = (scAny.location_name || "").toLowerCase();

  const collectedRefs: AtlasReferenceItem[] = [];
  const addedIds = new Set<string>();

  // 1. Match Characters and outfits
  for (const elem of elements) {
    const elAny = elem as any;
    const isChar = elAny.type === "CHARACTER" || elAny.category === "characters";
    const nameMatch = sceneText.includes((elAny.name || "").toLowerCase());
    const explicitCharMatch = (scAny.characters || []).some((c: string) =>
      c.toLowerCase().includes((elAny.name || "").toLowerCase()) || (elAny.name || "").toLowerCase().includes(c.toLowerCase())
    );

    if (isChar && (nameMatch || explicitCharMatch)) {
      if (!addedIds.has(elAny.id)) {
        addedIds.add(elAny.id);
        const img = elAny.approved_image_url || elAny.image_url || elAny.preview_url || elAny.cover_image_url || "";
        const diskPath = resolveImageDiskPath(img);
        collectedRefs.push({
          reference_id: elAny.id,
          type: "character",
          name: elAny.name,
          description: elAny.role || elAny.description,
          source_image: img,
          source_disk_path: diskPath || undefined,
        });
      }

      // Check attached items/weapons/costumes for this character
      if (elAny.attached_item_ids && Array.isArray(elAny.attached_item_ids)) {
        for (const subId of elAny.attached_item_ids) {
          const subElem = elements.find((e: any) => e.id === subId) as any;
          if (subElem && !addedIds.has(subElem.id)) {
            addedIds.add(subElem.id);
            const subImg = subElem.approved_image_url || subElem.image_url || subElem.preview_url || "";
            const subDisk = resolveImageDiskPath(subImg);
            collectedRefs.push({
              reference_id: subElem.id,
              type: subElem.type === "WEAPON" ? "weapon" : "item",
              name: subElem.name,
              description: `مُرفق مع ${elAny.name}`,
              source_image: subImg,
              source_disk_path: subDisk || undefined,
            });
          }
        }
      }
    }
  }

  // 2. Match Location
  for (const loc of locations) {
    const locAny = loc as any;
    const isIdMatch = sceneLocationId && locAny.id === sceneLocationId;
    const isNameMatch = sceneLocationName && (
      (locAny.name || "").toLowerCase().includes(sceneLocationName) ||
      sceneLocationName.includes((locAny.name || "").toLowerCase())
    );
    const inTextMatch = sceneText.includes((locAny.name || "").toLowerCase());

    if (isIdMatch || isNameMatch || inTextMatch) {
      if (!addedIds.has(locAny.id)) {
        addedIds.add(locAny.id);
        const locImg = locAny.approved_image_url || locAny.image_url || locAny.preview_url || "";
        const locDisk = resolveImageDiskPath(locImg);
        collectedRefs.push({
          reference_id: locAny.id,
          type: "location",
          name: locAny.name,
          description: locAny.type || locAny.description,
          source_image: locImg,
          source_disk_path: locDisk || undefined,
        });
      }
    }
  }

  // 3. Match scene-mentioned items/monsters/props
  for (const elem of elements) {
    const elAny = elem as any;
    if (addedIds.has(elAny.id)) continue;
    const isItemOrMonster = elAny.type === "ITEM" || elAny.type === "WEAPON" || elAny.type === "CREATURE";
    if (isItemOrMonster && sceneText.includes((elAny.name || "").toLowerCase())) {
      addedIds.add(elAny.id);
      const img = elAny.approved_image_url || elAny.image_url || elAny.preview_url || "";
      const diskPath = resolveImageDiskPath(img);
      collectedRefs.push({
        reference_id: elAny.id,
        type: elAny.type === "CREATURE" ? "creature" : elAny.type === "WEAPON" ? "weapon" : "item",
        name: elAny.name,
        description: elAny.description,
        source_image: img,
        source_disk_path: diskPath || undefined,
      });
    }
  }

  // If no references matched but scene has an explicit reference list
  const refImages = scAny.reference_images || (scAny.reference_image_url ? [scAny.reference_image_url] : []);
  if (collectedRefs.length === 0 && refImages.length > 0) {
    refImages.forEach((imgUrl: string, idx: number) => {
      const refId = `REF_SCENE_${scAny.id}_${idx + 1}`;
      const disk = resolveImageDiskPath(imgUrl);
      collectedRefs.push({
        reference_id: refId,
        type: "general",
        name: `مرجع المشهد ${idx + 1}`,
        source_image: imgUrl,
        source_disk_path: disk || undefined,
      });
    });
  }

  return buildMultiReferenceAtlases({
    sceneId: scene.id,
    references: collectedRefs,
    targetResolution,
  });
}
