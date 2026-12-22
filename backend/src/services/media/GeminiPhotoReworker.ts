import { IPhotoReworker, PhotoTags, ReworkResult } from './IPhotoReworker';
import { renderStudioCanvas, StudioBaselineReworker } from './StudioBaselineReworker';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_VISION_MODEL = 'gemini-2.0-flash';
const DEFAULT_IMAGE_MODEL = 'gemini-2.0-flash-exp-image-generation';
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_COOLDOWN_MS = 5 * 60 * 1000;

export interface GeminiPhotoReworkerOptions {
  apiKey?: string;
  visionModel?: string;
  imageModel?: string;
  enableAiFlatLay?: boolean;
  timeoutMs?: number;
  cooldownMs?: number;
  fetchFn?: typeof fetch;
  baseline?: IPhotoReworker;
  now?: () => number;
}

interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType?: string;
    data?: string;
  };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
}

function sanitizeTag(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 60) return undefined;
  return trimmed;
}

function parseTagsJson(rawText: string): PhotoTags {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  const tags: PhotoTags = {};
  const fields: Array<keyof PhotoTags> = ['category', 'subCategory', 'color', 'fabric', 'season'];
  for (const field of fields) {
    const val = sanitizeTag(parsed[field]);
    if (val) tags[field] = val;
  }
  return tags;
}

class GeminiQuotaError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export class GeminiPhotoReworker implements IPhotoReworker {
  private readonly apiKey: string;
  private readonly visionModel: string;
  private readonly imageModel: string;
  private readonly enableAiFlatLay: boolean;
  private readonly timeoutMs: number;
  private readonly cooldownMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly baseline: IPhotoReworker;
  private readonly now: () => number;
  private cooldownUntil = 0;

  constructor(options: GeminiPhotoReworkerOptions = {}) {
    this.apiKey = (options.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    this.visionModel = options.visionModel ?? process.env.GEMINI_VISION_MODEL ?? DEFAULT_VISION_MODEL;
    this.imageModel = options.imageModel ?? process.env.GEMINI_IMAGE_MODEL ?? DEFAULT_IMAGE_MODEL;
    this.enableAiFlatLay = options.enableAiFlatLay ?? process.env.GEMINI_ENABLE_FLAT_LAY !== 'false';
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.fetchFn = options.fetchFn ?? fetch;
    this.baseline = options.baseline ?? new StudioBaselineReworker();
    this.now = options.now ?? Date.now;
  }

  async rework(input: Buffer, contentType: string): Promise<ReworkResult> {
    if (!this.apiKey) {
      const base = await this.baseline.rework(input, contentType);
      return {
        ...base,
        source: 'studio-fallback',
        fallbackReason: 'GEMINI_API_KEY not configured',
      };
    }

    if (this.now() < this.cooldownUntil) {
      const base = await this.baseline.rework(input, contentType);
      return {
        ...base,
        source: 'studio-fallback',
        fallbackReason: 'Gemini quota cooldown active',
      };
    }

    const base64Input = input.toString('base64');
    let tags: PhotoTags = {};
    let fallbackReason: string | undefined;

    try {
      tags = await this.extractTags(base64Input, contentType);
    } catch (err) {
      if (err instanceof GeminiQuotaError) {
        this.cooldownUntil = this.now() + this.cooldownMs;
        const base = await this.baseline.rework(input, contentType);
        return {
          ...base,
          source: 'studio-fallback',
          fallbackReason: err.message,
        };
      }
      fallbackReason = err instanceof Error ? err.message : 'Auto-tagging failed';
    }

    if (this.enableAiFlatLay) {
      try {
        const aiImage = await this.generateFlatLay(base64Input, contentType);
        if (aiImage) {
          const { flatLayBuffer, thumbnailBuffer } = await renderStudioCanvas(aiImage, false);
          return {
            flatLayBuffer,
            flatLayContentType: 'image/webp',
            flatLayExtension: 'webp',
            thumbnailBuffer,
            thumbnailContentType: 'image/webp',
            thumbnailExtension: 'webp',
            tags,
            source: 'gemini',
          };
        }
        fallbackReason = fallbackReason ?? 'Gemini returned no image output';
      } catch (err) {
        if (err instanceof GeminiQuotaError) {
          this.cooldownUntil = this.now() + this.cooldownMs;
        }
        fallbackReason = err instanceof Error ? err.message : 'Gemini flat-lay generation failed';
      }
    } else {
      fallbackReason = fallbackReason ?? 'AI flat-lay disabled';
    }

    const base = await this.baseline.rework(input, contentType);
    return {
      ...base,
      tags,
      source: 'studio-fallback',
      fallbackReason,
    };
  }

  private async callGemini(model: string, body: Record<string, unknown>): Promise<GeminiResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchFn(
        `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        }
      );

      if (response.status === 429) {
        throw new GeminiQuotaError('Gemini quota exceeded (429)');
      }
      if (!response.ok) {
        throw new Error(`Gemini request failed (${response.status})`);
      }
      return (await response.json()) as GeminiResponse;
    } finally {
      clearTimeout(timer);
    }
  }

  private async extractTags(base64Input: string, contentType: string): Promise<PhotoTags> {
    const data = await this.callGemini(this.visionModel, {
      contents: [
        {
          parts: [
            {
              text:
                'Identify the primary clothing item in this photo. Return ONLY a JSON object with keys: ' +
                'category (e.g. top, bottom, full, outerwear, shoes, accessory), ' +
                'subCategory (e.g. button-down, jeans, sneaker), ' +
                'color (primary color word), ' +
                'fabric (e.g. cotton, linen, wool, denim, silk, leather, synthetic), ' +
                'season (Spring, Summer, Fall, Winter, or All Season).',
            },
            {
              inlineData: {
                mimeType: contentType,
                data: base64Input,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
      },
    });

    const text = data.candidates?.[0]?.content?.parts?.find((p) => typeof p.text === 'string')?.text;
    if (!text) return {};
    return parseTagsJson(text);
  }

  private async generateFlatLay(base64Input: string, contentType: string): Promise<Buffer | null> {
    const data = await this.callGemini(this.imageModel, {
      contents: [
        {
          parts: [
            {
              text:
                'Rework this garment photo into a clean, neatly ironed, wrinkle-free top-down flat-lay ' +
                'product photo centered on a solid warm off-white (#F4F3EF) studio background. ' +
                'Remove hangers, hands, clutter, and harsh shadows while preserving the exact garment color, texture, and details.',
            },
            {
              inlineData: {
                mimeType: contentType,
                data: base64Input,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ['IMAGE', 'TEXT'],
      },
    });

    const imagePart = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    const encoded = imagePart?.inlineData?.data;
    if (!encoded) return null;
    return Buffer.from(encoded, 'base64');
  }
}
