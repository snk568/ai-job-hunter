import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { agentConfig, type Profile } from '../config.js';
import type { DraftJob } from '../normalize.js';
import { buildPrompt, llmBatchSchema, type LlmFit, type LlmProvider } from './provider.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Google answers 404 NOT_FOUND when a model is retired or not offered to this key. */
const isModelUnavailable = (err: unknown) => /"code":\s*404|NOT_FOUND|is no longer available|is not found/i.test(String((err as Error)?.message ?? err));

const SKIP = /(lite|image|tts|audio|live|embedding|exp|preview|thinking|vision|8b)/i;

/**
 * Pick the newest general "flash" text model from a models.list() result,
 * e.g. ["models/gemini-2.0-flash", "models/gemini-3.8-flash"] -> "gemini-3.8-flash".
 */
export function pickFlashModel(models: { name?: string; supportedActions?: string[] }[]): string | null {
  const version = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  const candidates = models
    .filter((m) => m.name && /gemini-[\d.]+-flash/.test(m.name) && !SKIP.test(m.name))
    .filter((m) => !m.supportedActions || m.supportedActions.includes('generateContent'))
    .map((m) => m.name!.replace(/^models\//, ''))
    // Prefer stable ids ("gemini-3.8-flash") over dated variants ("gemini-3.8-flash-001").
    .sort((a, b) => version(b) - version(a) || a.length - b.length);
  return candidates[0] ?? null;
}

export class GeminiProvider implements LlmProvider {
  private readonly ai: GoogleGenAI;
  private model: string;
  private resolvedFallback = false;

  constructor(apiKey: string, model = agentConfig.llm.model) {
    this.ai = new GoogleGenAI({ apiKey });
    this.model = model;
  }

  get name() {
    return `gemini:${this.model}`;
  }

  /** Ask the API which models this key can use and switch to the newest flash model. */
  private async switchToAvailableModel(): Promise<boolean> {
    if (this.resolvedFallback) return false;
    this.resolvedFallback = true;
    const models: { name?: string; supportedActions?: string[] }[] = [];
    for await (const m of await this.ai.models.list()) models.push(m);
    const pick = pickFlashModel(models);
    if (!pick || pick === this.model) return false;
    console.warn(`[gemini] model "${this.model}" is unavailable for this key; switching to "${pick}". Set the GEMINI_MODEL repo variable to pin a model.`);
    this.model = pick;
    return true;
  }

  async rankBatch(profile: Profile, jobs: DraftJob[]): Promise<LlmFit[]> {
    const prompt = buildPrompt(profile, jobs, agentConfig.llm.descriptionChars);
    let lastErr: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await this.ai.models.generateContent({
          model: this.model,
          contents: prompt,
          config: {
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseJsonSchema: z.toJSONSchema(llmBatchSchema),
          },
        });
        return llmBatchSchema.parse(JSON.parse(res.text ?? '{}')).results;
      } catch (err) {
        lastErr = err;
        if (isModelUnavailable(err)) {
          // Retrying the same retired model is pointless: look up a working one once, else give up.
          if (await this.switchToAvailableModel().catch(() => false)) {
            attempt--; // the switch itself doesn't count as an attempt
            continue;
          }
          throw err;
        }
        console.warn(`[gemini] attempt ${attempt} failed: ${(err as Error).message.slice(0, 300)}`);
        await sleep(2000 * attempt * attempt);
      }
    }
    throw lastErr;
  }
}
