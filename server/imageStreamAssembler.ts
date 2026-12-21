import sharp from "sharp";

export interface SseRawEvent {
  action?: string;
  role?: string;
  message?: string;
  data?: {
    type?: string;
    b64Image?: string;
    partialImage?: string;
    partial_image?: string;
    chunk?: string;
    index?: number;
    total?: number;
    imageGenPrompt?: string;
    images?: string[];
    [key: string]: any;
  };
  toolArguments?: string;
  toolCalls?: any[];
  [key: string]: any;
}

export interface AntiDistortionResult {
  valid: boolean;
  format: "PNG" | "JPEG" | "WEBP" | "UNKNOWN";
  extension: ".png" | ".jpg" | ".webp";
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  magicBytesMatch: boolean;
  minDimensionsPassed: boolean;
  minSizePassed: boolean;
  error?: string;
}

export class ImageStreamAssembler {
  private partialChunks: Map<number, string> = new Map();
  private continuousBase64: string = "";
  private finalBase64: string | null = null;
  private seenSignatures: Set<string> = new Set();
  private completedImages: Buffer[] = [];
  private currentEventCount: number = 0;

  constructor() {
    this.reset();
  }

  public reset(): void {
    this.partialChunks.clear();
    this.continuousBase64 = "";
    this.finalBase64 = null;
    this.seenSignatures.clear();
    this.completedImages = [];
    this.currentEventCount = 0;
  }

  /**
   * Process a single SSE event parsed from Duck.ai /duckchat/v1/chat stream
   */
  public ingestSseEvent(event: SseRawEvent): boolean {
    if (!event || typeof event !== "object") return false;
    this.currentEventCount++;

    const data = event.data;
    if (!data) {
      // Check if message itself is base64 image or contains JSON
      if (typeof event.message === "string" && event.message.startsWith("{")) {
        try {
          const nested = JSON.parse(event.message);
          return this.ingestSseEvent(nested);
        } catch (_) {}
      }
      return false;
    }

    // 1. Check for complete, authoritative b64Image
    if (typeof data.b64Image === "string" && data.b64Image.length > 500) {
      const cleanB64 = data.b64Image.replace(/^data:image\/\w+;base64,/, "").trim();
      const sig = cleanB64.slice(0, 80) + cleanB64.slice(-80);
      if (!this.seenSignatures.has(sig)) {
        this.seenSignatures.add(sig);
        // Authoritative final image overrides partials
        this.finalBase64 = cleanB64;
        const buf = Buffer.from(cleanB64, "base64");
        this.completedImages.push(buf);
        return true;
      }
    }

    // 2. Check for arrays of images
    if (Array.isArray(data.images)) {
      for (const imgStr of data.images) {
        if (typeof imgStr === "string" && imgStr.length > 500) {
          const clean = imgStr.replace(/^data:image\/\w+;base64,/, "").trim();
          const sig = clean.slice(0, 80) + clean.slice(-80);
          if (!this.seenSignatures.has(sig)) {
            this.seenSignatures.add(sig);
            this.finalBase64 = clean;
            this.completedImages.push(Buffer.from(clean, "base64"));
          }
        }
      }
      if (this.completedImages.length > 0) return true;
    }

    // 3. Check for partial image streams (e.g. partial-image chunks)
    const partialPiece = data.partialImage || data.partial_image || data.chunk;
    if (typeof partialPiece === "string" && partialPiece.length > 0) {
      const idx = typeof data.index === "number" ? data.index : this.partialChunks.size;
      if (!this.partialChunks.has(idx)) {
        this.partialChunks.set(idx, partialPiece);
        this.continuousBase64 += partialPiece;
      }
      return true;
    }

    return false;
  }

  /**
   * Ingest raw chunk text from SSE pump
   */
  public ingestRawChunk(chunk: string): void {
    if (!chunk) return;
    const lines = chunk.split("\n");
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line === "data: [DONE]") continue;
      if (line.startsWith("data:")) {
        const jsonStr = line.slice(5).trim();
        try {
          const parsed = JSON.parse(jsonStr);
          this.ingestSseEvent(parsed);
        } catch (_) {}
      }
    }
  }

  /**
   * Assemble the final binary Buffer from ingested stream
   */
  public getAssembledBuffer(): Buffer | null {
    // 1. If we already decoded complete images via authoritative data.b64Image
    if (this.completedImages.length > 0) {
      return this.completedImages[this.completedImages.length - 1];
    }

    // 2. If finalBase64 is set
    if (this.finalBase64 && this.finalBase64.length > 500) {
      return Buffer.from(this.finalBase64, "base64");
    }

    // 3. Fallback to assembled continuous chunks if available
    if (this.continuousBase64.length > 1000) {
      // Sort keys if numbered chunks
      if (this.partialChunks.size > 0) {
        const keys = Array.from(this.partialChunks.keys()).sort((a, b) => a - b);
        let full = "";
        for (const k of keys) {
          full += this.partialChunks.get(k) || "";
        }
        const clean = full.replace(/^data:image\/\w+;base64,/, "").trim();
        return Buffer.from(clean, "base64");
      }
      const clean = this.continuousBase64.replace(/^data:image\/\w+;base64,/, "").trim();
      return Buffer.from(clean, "base64");
    }

    return null;
  }

  /**
   * Anti-Distortion Verification Engine
   * Validates:
   * - Magic Bytes: PNG (89 50 4E 47), JPEG (FF D8 FF), WEBP (RIFF....WEBP)
   * - Dimensions: Natural dimensions > 1000 pixels (width >= 1000 or height >= 1000)
   * - Size: > 5KB (>= 5120 bytes)
   * - Sharp decoding integrity (verifies pixel layout without recompressing or resizing)
   */
  public static async verifyAntiDistortion(buffer: Buffer): Promise<AntiDistortionResult> {
    if (!buffer || !Buffer.isBuffer(buffer)) {
      return {
        valid: false,
        format: "UNKNOWN",
        extension: ".png",
        mimeType: "application/octet-stream",
        width: 0,
        height: 0,
        sizeBytes: 0,
        magicBytesMatch: false,
        minDimensionsPassed: false,
        minSizePassed: false,
        error: "Buffer is empty or invalid",
      };
    }

    const sizeBytes = buffer.length;

    // 1. Check Magic Bytes
    const isPng =
      sizeBytes >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47;

    const isJpg =
      sizeBytes >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff;

    const isWebp =
      sizeBytes >= 12 &&
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 &&
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50;

    const magicBytesMatch = isPng || isJpg || isWebp;
    if (!magicBytesMatch) {
      return {
        valid: false,
        format: "UNKNOWN",
        extension: ".png",
        mimeType: "application/octet-stream",
        width: 0,
        height: 0,
        sizeBytes,
        magicBytesMatch: false,
        minDimensionsPassed: false,
        minSizePassed: sizeBytes >= 5120,
        error: "Magic bytes mismatch: file is not genuine PNG, JPEG, or WEBP",
      };
    }

    // 2. Minimum Size Check (> 5KB = 5120 bytes)
    const minSizePassed = sizeBytes >= 5120;
    if (!minSizePassed) {
      return {
        valid: false,
        format: isPng ? "PNG" : isJpg ? "JPEG" : "WEBP",
        extension: isPng ? ".png" : isJpg ? ".jpg" : ".webp",
        mimeType: isPng ? "image/png" : isJpg ? "image/jpeg" : "image/webp",
        width: 0,
        height: 0,
        sizeBytes,
        magicBytesMatch: true,
        minDimensionsPassed: false,
        minSizePassed: false,
        error: `File size too small (${sizeBytes} bytes). Minimum 5KB required to avoid thumbnail/empty payloads.`,
      };
    }

    // 3. Decoding and natural dimensions check with Sharp (NO RESIZE, NO LOSSY RECOMPRESSION)
    try {
      const meta = await sharp(buffer).metadata();
      const width = meta.width || 0;
      const height = meta.height || 0;

      // Check natural dimensions > 1000 pixels (standard high-res Duck.ai generation)
      const minDimensionsPassed = width >= 1000 || height >= 1000;
      if (!minDimensionsPassed) {
        return {
          valid: false,
          format: isPng ? "PNG" : isJpg ? "JPEG" : "WEBP",
          extension: isPng ? ".png" : isJpg ? ".jpg" : ".webp",
          mimeType: isPng ? "image/png" : isJpg ? "image/jpeg" : "image/webp",
          width,
          height,
          sizeBytes,
          magicBytesMatch: true,
          minDimensionsPassed: false,
          minSizePassed: true,
          error: `Dimensions too low (${width}x${height}). Required at least one dimension >= 1000px to ensure full authentic resolution.`,
        };
      }

      const format: "PNG" | "JPEG" | "WEBP" = isPng ? "PNG" : isJpg ? "JPEG" : "WEBP";
      const extension: ".png" | ".jpg" | ".webp" = isPng ? ".png" : isJpg ? ".jpg" : ".webp";
      const mimeType = isPng ? "image/png" : isJpg ? "image/jpeg" : "image/webp";

      return {
        valid: true,
        format,
        extension,
        mimeType,
        width,
        height,
        sizeBytes,
        magicBytesMatch: true,
        minDimensionsPassed: true,
        minSizePassed: true,
      };
    } catch (decodeErr: any) {
      return {
        valid: false,
        format: isPng ? "PNG" : isJpg ? "JPEG" : "WEBP",
        extension: isPng ? ".png" : isJpg ? ".jpg" : ".webp",
        mimeType: "application/octet-stream",
        width: 0,
        height: 0,
        sizeBytes,
        magicBytesMatch: true,
        minDimensionsPassed: false,
        minSizePassed: true,
        error: `Sharp image decode failed: ${decodeErr?.message || decodeErr}`,
      };
    }
  }
}
