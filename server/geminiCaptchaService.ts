import fs from "fs";
import path from "path";
import sharp from "sharp";
import { GoogleGenAI } from "@google/genai";
import { geminiCookiesNovelService } from "./geminiCookiesNovelService.ts";

export interface CaptchaSolveRequest {
  task: string;
  image_data: string[];
  grid: "3x3" | "4x4" | "dynamic" | string;
}

export interface CaptchaSolveResponse {
  success: boolean;
  data: boolean[];
  error?: string;
  source: "gemini_cookies" | "gemini_api" | "fallback";
  modelUsed?: string;
  durationMs?: number;
}

export interface CoordinatePromptRequest {
  imageBuffer: Buffer;
  viewport: { width: number; height: number };
  prompt: string;
  contextHint?: string;
}

export interface CoordinatePromptResponse {
  success: boolean;
  x: number;
  y: number;
  normalizedX: number;
  normalizedY: number;
  target: string;
  confidence: number;
  explanation: string;
  modelUsed?: string;
  durationMs: number;
  error?: string;
}

export class GeminiCaptchaService {
  private static instance: GeminiCaptchaService | null = null;

  public static getInstance(): GeminiCaptchaService {
    if (!GeminiCaptchaService.instance) {
      GeminiCaptchaService.instance = new GeminiCaptchaService();
    }
    return GeminiCaptchaService.instance;
  }

  private constructor() {}

  /**
   * Stitches separate tile base64 images into a single ultra-high-definition composite grid image
   * Uses 512px per tile (1536x1536 for 3x3, 2048x2048 for 4x4) with high-fidelity Lanczos3 sampling
   * and uncompressed lossless PNG format to guarantee crystal clear fine details.
   */
  private async createCompositeGridImage(
    imgs: string[],
    grid: string
  ): Promise<Buffer> {
    const is4x4 = grid === "4x4" || imgs.length === 16;
    const cols = is4x4 ? 4 : 3;
    const rows = is4x4 ? 4 : 3;
    const totalTiles = cols * rows;
    const tileSize = 512;
    const gridWidth = cols * tileSize;
    const gridHeight = rows * tileSize;

    // Decode all tile images with maximum fidelity
    const tileBuffers: Buffer[] = [];
    for (let i = 0; i < totalTiles; i++) {
      const b64 = imgs[i] || imgs[0];
      const cleanB64 = b64.replace(/^data:image\/\w+;base64,/, "");
      try {
        const rawBuf = Buffer.from(cleanB64, "base64");
        const resized = await sharp(rawBuf)
          .resize(tileSize, tileSize, {
            fit: "contain",
            kernel: "lanczos3",
            background: { r: 15, g: 23, b: 42, alpha: 1 },
          })
          .png({ compressionLevel: 2 })
          .toBuffer();
        tileBuffers.push(resized);
      } catch (_) {
        // Fallback placeholder tile
        tileBuffers.push(
          await sharp({
            create: {
              width: tileSize,
              height: tileSize,
              channels: 4,
              background: { r: 30, g: 41, b: 59, alpha: 1 },
            },
          })
            .png()
            .toBuffer()
        );
      }
    }

    // Composite them onto a canvas with crisp boundaries
    const composites = tileBuffers.map((buf, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      return {
        input: buf,
        top: r * tileSize,
        left: c * tileSize,
      };
    });

    return await sharp({
      create: {
        width: gridWidth,
        height: gridHeight,
        channels: 4,
        background: { r: 15, g: 23, b: 42, alpha: 1 },
      },
    })
      .composite(composites)
      .png({ compressionLevel: 1, adaptiveFiltering: true })
      .toBuffer();
  }

  /**
   * Solves ReCaptcha challenge using Gemini with user's Gemini Cookies or API Key
   * Employs high-resolution PNG upload to eliminate compression artifacts.
   */
  public async solveCaptchaWithGemini(
    req: CaptchaSolveRequest
  ): Promise<CaptchaSolveResponse> {
    const startMs = Date.now();
    const is4x4 = req.grid === "4x4" || req.image_data.length === 16;
    const expectedCount = is4x4 ? 16 : 9;

    try {
      let imageBuffer: Buffer;
      if (req.image_data.length === 1) {
        // Single base64 image (full page or full challenge grid)
        const clean = req.image_data[0].replace(/^data:image\/\w+;base64,/, "");
        imageBuffer = Buffer.from(clean, "base64");
      } else {
        // Stitch tile array into crisp high-def composite
        imageBuffer = await this.createCompositeGridImage(req.image_data, req.grid);
      }

      // Save lossless PNG temporary file for gemini upload
      const tmpDir = "/tmp/captcha_gemini";
      if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
      const tmpImagePath = path.join(
        tmpDir,
        `captcha_hd_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.png`
      );
      fs.writeFileSync(tmpImagePath, imageBuffer);

      const prompt = `You are an expert AI vision model solving a ReCaptcha image challenge.
Task requirement: "${req.task}".
Grid format: ${is4x4 ? "4x4 (16 tiles total)" : "3x3 (9 tiles total)"}.
Tile indices (0-indexed, row-major):
${
  is4x4
    ? "Row 0: 0, 1, 2, 3\nRow 1: 4, 5, 6, 7\nRow 2: 8, 9, 10, 11\nRow 3: 12, 13, 14, 15"
    : "Row 0: 0, 1, 2\nRow 1: 3, 4, 5\nRow 2: 6, 7, 8"
}

Carefully inspect each square in the attached high-definition image. Mark true if the square contains or touches the requested target object ("${req.task}"), otherwise false.
Respond ONLY with a valid JSON object in this exact format:
{"data": [${new Array(expectedCount).fill("boolean").join(", ")}]}
Output pure JSON with NO markdown code fences, NO explanation.`;

      let rawText = "";
      let modelUsed = "gemini-cookies-3.5-flash-lite";

      try {
        const result = await geminiCookiesNovelService.runGeminiCookiesTask({
          prompt,
          filePaths: [tmpImagePath],
          modelId: "3.5-flash-lite",
          timeoutMs: 25000,
        });
        rawText =
          typeof result === "object" && result !== null && "text" in result
            ? (result as any).text
            : result || "";
      } catch (cookieErr: any) {
        console.warn(
          `[GeminiCaptchaService] Cookies upload notice: ${cookieErr?.message}. Trying direct Gemini API key...`
        );
        if (process.env.GEMINI_API_KEY) {
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
          const b64 = imageBuffer.toString("base64");
          const apiRes = await ai.models.generateContent({
            model: "gemini-3.8-flash",
            contents: [
              {
                role: "user",
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType: "image/png", data: b64 } },
                ],
              },
            ],
          });
          rawText = apiRes.text || "";
          modelUsed = "gemini-3.8-flash-api";
        } else {
          throw cookieErr;
        }
      }

      // Cleanup tmp file
      try {
        if (fs.existsSync(tmpImagePath)) fs.unlinkSync(tmpImagePath);
      } catch (_) {}

      // Parse JSON
      const cleanJson = String(rawText || "")
        .replace(/```(?:json)?/gi, "")
        .replace(/```/g, "")
        .trim();
      const jsonMatch = cleanJson.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed.data) && parsed.data.length > 0) {
          const finalBooleans = new Array(expectedCount).fill(false);
          for (let i = 0; i < Math.min(expectedCount, parsed.data.length); i++) {
            finalBooleans[i] = Boolean(parsed.data[i]);
          }
          console.log(
            `[GeminiCaptchaService] Successfully solved ReCaptcha "${req.task}" via ${modelUsed} in ${
              Date.now() - startMs
            }ms:`,
            finalBooleans
          );
          return {
            success: true,
            data: finalBooleans,
            source: modelUsed.includes("api") ? "gemini_api" : "gemini_cookies",
            modelUsed,
            durationMs: Date.now() - startMs,
          };
        }
      }

      throw new Error(`Invalid JSON response: ${String(rawText).slice(0, 120)}`);
    } catch (err: any) {
      console.warn(
        `[GeminiCaptchaService] Solving captcha fallback (${err?.message || err}).`
      );
      return {
        success: false,
        data: new Array(expectedCount).fill(false),
        error: err?.message || String(err),
        source: "fallback",
        durationMs: Date.now() - startMs,
      };
    }
  }

  /**
   * AI Coordinate Locator & Click Guidance Engine:
   * Analyzes high-resolution screenshot using Gemini Vision and user prompt,
   * returning exact pixel (x, y) coordinates and [0, 1000] normalized space.
   */
  public async resolveCoordinatesWithPrompt(
    req: CoordinatePromptRequest
  ): Promise<CoordinatePromptResponse> {
    const startMs = Date.now();
    const { imageBuffer, viewport, prompt: userPrompt, contextHint } = req;
    const width = Math.max(100, viewport.width || 1024);
    const height = Math.max(100, viewport.height || 768);

    const tmpDir = "/tmp/captcha_gemini";
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    const tmpImagePath = path.join(
      tmpDir,
      `grounding_hd_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.png`
    );

    try {
      fs.writeFileSync(tmpImagePath, imageBuffer);

      const systemPrompt = `You are a high-precision computer vision and UI grounding model.
The image provided is a full-page high-resolution screenshot with viewport resolution ${width}x${height} (pixels).
User Request: "${userPrompt}"
${contextHint ? `Context Hint: "${contextHint}"` : ""}

Task:
1. Locate the exact UI element, checkbox, button, or area the user is referring to (e.g., Turnstile verify checkbox, captcha tile, "I'm not a robot", submit button, or specific control).
2. Calculate the exact center pixel coordinates (x, y) where a mouse click should land.
3. Also compute normalized coordinates (normalizedX, normalizedY) in the range 0 to 1000:
   - normalizedX = Math.round((x / ${width}) * 1000)
   - normalizedY = Math.round((y / ${height}) * 1000)
4. State your confidence score between 0.0 and 1.0.

Respond strictly with a pure JSON object in this format (no markdown, no backticks):
{
  "found": true,
  "x": 450,
  "y": 320,
  "normalizedX": 439,
  "normalizedY": 416,
  "target": "Cloudflare Turnstile verification checkbox",
  "confidence": 0.95,
  "explanation": "Found checkbox in the challenge container at center point."
}`;

      let rawText = "";
      let modelUsed = "gemini-cookies-3.5-flash-lite";

      try {
        const result = await geminiCookiesNovelService.runGeminiCookiesTask({
          prompt: systemPrompt,
          filePaths: [tmpImagePath],
          modelId: "3.5-flash-lite",
          timeoutMs: 25000,
        });
        rawText =
          typeof result === "object" && result !== null && "text" in result
            ? (result as any).text
            : result || "";
      } catch (cookieErr: any) {
        console.warn(
          `[GeminiCaptchaService] Cookies grounding notice: ${cookieErr?.message}. Falling back to direct API key...`
        );
        if (process.env.GEMINI_API_KEY) {
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
          const b64 = imageBuffer.toString("base64");
          const apiRes = await ai.models.generateContent({
            model: "gemini-3.8-flash",
            contents: [
              {
                role: "user",
                parts: [
                  { text: systemPrompt },
                  { inlineData: { mimeType: "image/png", data: b64 } },
                ],
              },
            ],
          });
          rawText = apiRes.text || "";
          modelUsed = "gemini-3.8-flash-api";
        } else {
          throw cookieErr;
        }
      }

      // Cleanup
      try {
        if (fs.existsSync(tmpImagePath)) fs.unlinkSync(tmpImagePath);
      } catch (_) {}

      const cleanJson = String(rawText || "")
        .replace(/```(?:json)?/gi, "")
        .replace(/```/g, "")
        .trim();
      const jsonMatch = cleanJson.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.found) {
          // Normalize & clamp coordinates
          let x = Number(parsed.x);
          let y = Number(parsed.y);
          if (isNaN(x) && typeof parsed.normalizedX === "number") {
            x = Math.round((parsed.normalizedX / 1000) * width);
          }
          if (isNaN(y) && typeof parsed.normalizedY === "number") {
            y = Math.round((parsed.normalizedY / 1000) * height);
          }
          x = Math.max(0, Math.min(width, Math.round(x)));
          y = Math.max(0, Math.min(height, Math.round(y)));

          const normX = Math.round((x / width) * 1000);
          const normY = Math.round((y / height) * 1000);

          return {
            success: true,
            x,
            y,
            normalizedX: normX,
            normalizedY: normY,
            target: String(parsed.target || userPrompt),
            confidence: Number(parsed.confidence) || 0.9,
            explanation: String(parsed.explanation || "تم تحديد الإحداثيات بنجاح"),
            modelUsed,
            durationMs: Date.now() - startMs,
          };
        }
      }

      throw new Error(`Could not parse coordinates from vision response: ${String(rawText).slice(0, 100)}`);
    } catch (err: any) {
      try {
        if (fs.existsSync(tmpImagePath)) fs.unlinkSync(tmpImagePath);
      } catch (_) {}
      console.warn(`[GeminiCaptchaService] resolveCoordinatesWithPrompt error:`, err?.message || err);
      return {
        success: false,
        x: Math.round(width / 2),
        y: Math.round(height / 2),
        normalizedX: 500,
        normalizedY: 500,
        target: userPrompt,
        confidence: 0,
        explanation: `فشل تحديد الإحداثيات: ${err?.message || String(err)}`,
        durationMs: Date.now() - startMs,
        error: err?.message || String(err),
      };
    }
  }
}

export const geminiCaptchaService = GeminiCaptchaService.getInstance();
