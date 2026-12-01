import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { agentConfig, type Profile } from '../config.js';
import type { DraftJob } from '../normalize.js';
import { buildPrompt, llmBatchSchema, type LlmFit, type LlmProvider } from './provider.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msg = (err: unknown) => String((err as Error)?.message ?? err);

/** 404: model retired or not offered to this key. */
const isModelUnavailable = (err: unknown) => /"code":\s*404|NOT_FOUND|is no longer available|is not found/i.test(msg(err));
/** 503 / 429: model overloaded or rate-limited; usually temporary. */
const isOverloaded = (err: unknown) => /"code":\s*(503|429)|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(msg(err));

const SKIP = /(image|tts|audio|live|embedding|exp|preview|thinking|vision|8b)/i;

type ModelInfo = { name?: string; supportedActions?: string[] };

/**
 * Usable Gemini Flash text models, best first: newest version, full Flash before Flash-Lite,
 * stable ids ("gemini-3.8-flash") before dated variants ("gemini-3.8-flash-001").
 */
export function rankFlashModels(models: ModelInfo[]): string[] {
  const version = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  const lite = (n: string) => (/lite/i.test(n) ? 1 : 0);
  return models
    .filter((m) => m.name && /gemini-[\d.]+-flash/.test(m.name) && !SKIP.test(m.name))
    .filter((m) => !m.supportedActions || m.supportedActions.includes('generateContent'))
    .map((m) => m.name!.replace(/^models\//, ''))
    .sort((a, b) => lite(a) - lite(b) || version(b) - version(a) || a.length - b.length);
}

/** Best full (non-lite) Flash model, or null. */
export const pickFlashModel = (models: ModelInfo[]) => rankFlashModels(models).find((m) => !/lite/i.test(m)) ?? null;

export class GeminiProvider implements LlmProvider {
  private readonly ai: GoogleGenAI;
  private model: string;
  private readonly tried = new Set<string>();
  private fallbacks: string[] | null = null;

  constructor(apiKey: string, model = agentConfig.llm.model) {
    this.ai = new GoogleGenAI({ apiKey });
    this.model = model;
    this.tried.add(model);
  }

  get name() {
    return `gemini:${this.model}`;
  }

  /** Switch to the next model this key can use that we have not tried yet. */
  private async switchModel(reason: string): Promise<boolean> {
    if (!this.fallbacks) {
      const models: ModelInfo[] = [];
      for await (const m of await this.ai.models.list()) models.push(m);
      this.fallbacks = rankFlashModels(models);
    }
    const next = this.fallbacks.find((m) => !this.tried.has(m));
    if (!next || this.tried.size >= agentConfig.llm.maxModels) return false;
    console.warn(`[gemini] "${this.model}" ${reason}; switching to "${next}". Set the GEMINI_MODEL repo variable to pin a model.`);
    this.tried.add(next);
    this.model = next;
    return true;
  }

  private async callOnce(prompt: string): Promise<LlmFit[]> {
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
  }

  async rankBatch(profile: Profile, jobs: DraftJob[]): Promise<LlmFit[]> {
    const prompt = buildPrompt(profile, jobs, agentConfig.llm.descriptionChars);
    // Each model gets up to 3 attempts; on a retired or persistently busy model, move to the next one.
    for (;;) {
      let lastErr: unknown;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          return await this.callOnce(prompt);
        } catch (err) {
          lastErr = err;
          if (isModelUnavailable(err)) break;
          console.warn(`[gemini] ${this.model} attempt ${attempt} failed: ${msg(err).slice(0, 200)}`);
          if (attempt < 3) await sleep((isOverloaded(err) ? 4000 : 2000) * attempt);
        }
      }
      const reason = isModelUnavailable(lastErr) ? 'is unavailable for this key' : isOverloaded(lastErr) ? 'is overloaded' : null;
      if (!reason || !(await this.switchModel(reason).catch(() => false))) throw lastErr;
    }
  }
}
