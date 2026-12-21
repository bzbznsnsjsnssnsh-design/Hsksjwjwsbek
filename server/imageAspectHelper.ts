import sharp from "sharp";
import os from "os";

sharp.concurrency(Math.max(2, os.cpus().length));
sharp.cache({ memory: 128, items: 100, files: 0 });

export type FlowAspectRatio = "16:9" | "4:3" | "1:1" | "3:4" | "9:16";

export interface AspectRatioDetails {
  ratioStr: FlowAspectRatio;
  numericRatio: number;
  widthRatio: number;
  heightRatio: number;
  labelAr: string;
  defaultWidth: number;
  defaultHeight: number;
}

export const SUPPORTED_ASPECT_RATIOS: Record<FlowAspectRatio, AspectRatioDetails> = {
  "16:9": {
    ratioStr: "16:9",
    numericRatio: 16 / 9, // ~1.7778
    widthRatio: 16,
    heightRatio: 9,
    labelAr: "16:9 (عريض سينمائي)",
    defaultWidth: 1708,
    defaultHeight: 960,
  },
  "4:3": {
    ratioStr: "4:3",
    numericRatio: 4 / 3, // ~1.3333
    widthRatio: 4,
    heightRatio: 3,
    labelAr: "4:3 (كلاسيكي أفقي)",
    defaultWidth: 1365,
    defaultHeight: 1024,
  },
  "1:1": {
    ratioStr: "1:1",
    numericRatio: 1 / 1, // 1.0
    widthRatio: 1,
    heightRatio: 1,
    labelAr: "1:1 (مربع متوازن)",
    defaultWidth: 1024,
    defaultHeight: 1024,
  },
  "3:4": {
    ratioStr: "3:4",
    numericRatio: 3 / 4, // 0.75
    widthRatio: 3,
    heightRatio: 4,
    labelAr: "3:4 (عمودي كلاسيكي)",
    defaultWidth: 1024,
    defaultHeight: 1365,
  },
  "9:16": {
    ratioStr: "9:16",
    numericRatio: 9 / 16, // 0.5625
    widthRatio: 9,
    heightRatio: 16,
    labelAr: "9:16 (عمودي طولي للويبتون)",
    defaultWidth: 960,
    defaultHeight: 1708,
  },
};

export function validateAndResolveAspectRatio(
  rawAspect?: string | null,
  allowFallbackDefault: boolean = true
): AspectRatioDetails {
  const clean = String(rawAspect || "").trim();
  if (!clean) {
    if (allowFallbackDefault) return SUPPORTED_ASPECT_RATIOS["16:9"];
    throw new Error("UNSUPPORTED_ASPECT_RATIO: نسبة الأبعاد غير محددة.");
  }
  if (clean === "16:9" || clean.includes("16:9") || clean.includes("16/9") || clean.toLowerCase() === "landscape") {
    return SUPPORTED_ASPECT_RATIOS["16:9"];
  }
  if (clean === "4:3" || clean.includes("4:3") || clean.includes("4/3")) {
    return SUPPORTED_ASPECT_RATIOS["4:3"];
  }
  if (clean === "1:1" || clean.includes("1:1") || clean.includes("1/1") || clean.toLowerCase() === "square") {
    return SUPPORTED_ASPECT_RATIOS["1:1"];
  }
  if (clean === "3:4" || clean.includes("3:4") || clean.includes("3/4")) {
    return SUPPORTED_ASPECT_RATIOS["3:4"];
  }
  if (clean === "9:16" || clean.includes("9:16") || clean.includes("9/16") || clean.toLowerCase() === "portrait") {
    return SUPPORTED_ASPECT_RATIOS["9:16"];
  }
  if (allowFallbackDefault) {
    return SUPPORTED_ASPECT_RATIOS["16:9"];
  }
  throw new Error(`UNSUPPORTED_ASPECT_RATIO: نسبة الأبعاد المحددة ("${clean}") غير مدعومة. النسب المدعومة هي: 16:9, 4:3, 1:1, 3:4, 9:16.`);
}

export function parseAspectRatio(rawAspect?: string | null): AspectRatioDetails {
  return validateAndResolveAspectRatio(rawAspect, true);
}


/**
 * Enforces the exact requested aspect ratio on an image buffer using centered smart cropping.
 * Prevents stretching or distortion, ensuring the resulting image precisely matches the requested aspect ratio.
 */
export async function enforceImageAspectRatio(
  imageBuffer: Buffer,
  requestedAspectRatio?: string | null
): Promise<{
  buffer: Buffer;
  width: number;
  height: number;
  aspectRatio: FlowAspectRatio;
  appliedCrop: boolean;
}> {
  const details = parseAspectRatio(requestedAspectRatio);
  const targetRatio = details.numericRatio;

  let meta: sharp.Metadata;
  try {
    meta = await sharp(imageBuffer).metadata();
  } catch (err) {
    // If not a sharp-parseable image, return as-is
    return {
      buffer: imageBuffer,
      width: details.defaultWidth,
      height: details.defaultHeight,
      aspectRatio: details.ratioStr,
      appliedCrop: false,
    };
  }

  const origW = meta.width || details.defaultWidth;
  const origH = meta.height || details.defaultHeight;
  const currentRatio = origW / origH;

  // If already matches aspect ratio within a tiny tolerance (0.018), return original
  if (Math.abs(currentRatio - targetRatio) <= 0.018) {
    return {
      buffer: imageBuffer,
      width: origW,
      height: origH,
      aspectRatio: details.ratioStr,
      appliedCrop: false,
    };
  }

  let cropW = origW;
  let cropH = origH;
  let left = 0;
  let top = 0;

  if (currentRatio > targetRatio) {
    // Current is wider than target: trim width symmetrically
    cropW = Math.round(origH * targetRatio);
    left = Math.max(0, Math.round((origW - cropW) / 2));
  } else {
    // Current is taller than target: trim height symmetrically
    cropH = Math.round(origW / targetRatio);
    top = Math.max(0, Math.round((origH - cropH) / 2));
  }

  // Ensure crop box fits inside image
  cropW = Math.min(cropW, origW - left);
  cropH = Math.min(cropH, origH - top);

  if (cropW <= 0 || cropH <= 0) {
    return {
      buffer: imageBuffer,
      width: origW,
      height: origH,
      aspectRatio: details.ratioStr,
      appliedCrop: false,
    };
  }

  const isPng = meta.format === "png";
  const sharpOp = sharp(imageBuffer, { failOnError: false }).extract({ left, top, width: cropW, height: cropH });

  const finalBuffer = isPng
    ? await sharpOp.png({ compressionLevel: 6, effort: 4 }).toBuffer()
    : await sharpOp.jpeg({ quality: 95, mozjpeg: false }).toBuffer();

  console.log(
    `[ImageAspectHelper] Enforced aspect ratio ${details.ratioStr}: ${origW}x${origH} -> ${cropW}x${cropH}`
  );

  return {
    buffer: finalBuffer,
    width: cropW,
    height: cropH,
    aspectRatio: details.ratioStr,
    appliedCrop: true,
  };
}
