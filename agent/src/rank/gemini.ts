import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { agentConfig, type Profile } from '../config.js';
import type { DraftJob } from '../normalize.js';
import { buildPrompt, llmBatchSchema, type LlmFit, type LlmProvider } from './provider.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class GeminiProvider implements LlmProvider {
  readonly name: string;
  private readonly ai: GoogleGenAI;

  constructor(apiKey: string, private readonly model = agentConfig.llm.model) {
    this.ai = new GoogleGenAI({ apiKey });
    this.name = `gemini:${model}`;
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
        const parsed = llmBatchSchema.parse(JSON.parse(res.text ?? '{}'));
        return parsed.results;
      } catch (err) {
        lastErr = err;
        console.warn(`[gemini] attempt ${attempt} failed: ${(err as Error).message}`);
        await sleep(2000 * attempt * attempt);
      }
    }
    throw lastErr;
  }
}
