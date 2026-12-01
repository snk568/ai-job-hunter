import type { Fit } from '../../../shared/types.js';
import { agentConfig, type Profile } from '../config.js';
import type { DraftJob } from '../normalize.js';
import { GeminiProvider } from './gemini.js';
import { detectWorkAuth, heuristicFit } from './heuristic.js';
import type { LlmFit, LlmProvider } from './provider.js';

export function createProvider(): LlmProvider | null {
  switch (agentConfig.llm.provider) {
    case 'gemini': {
      const key = process.env.GEMINI_API_KEY;
      return key ? new GeminiProvider(key) : null;
    }
    default:
      return null;
  }
}

/** Turn a raw API error (often a JSON blob) into a short human sentence for the dashboard banner. */
export function friendlyError(err: unknown): string {
  const text = String((err as Error)?.message ?? err);
  const code = text.match(/"code":\s*(\d{3})/)?.[1];
  if (code === '503' || /high demand|overloaded/i.test(text)) return 'the AI model was overloaded';
  if (code === '429' || /RESOURCE_EXHAUSTED|quota/i.test(text)) return 'the AI quota or rate limit was hit';
  if (code === '404') return 'the AI model is not available for this key';
  if (code === '401' || code === '403' || /API key/i.test(text)) return 'the AI API key was rejected';
  const inner = text.match(/"message":\s*"([^"]{1,120})/)?.[1];
  return inner ?? text.slice(0, 120);
}

export interface RankResult {
  fits: Map<string, Fit>;
  llmRanked: number;
  heuristicRanked: number;
  notes: string[];
}

const toFit = (f: LlmFit, job: DraftJob): Fit => {
  // Regex detection of country restrictions is reliable; never let the LLM mark such a job "open".
  const ruleAuth = detectWorkAuth(job);
  return {
    score: Math.round(f.score),
    matched: f.matched,
    stretch: f.stretch,
    why: f.why,
    watchOut: f.watchOut,
    workAuth: job.region !== 'remote-worldwide' ? 'n/a' : ruleAuth === 'restricted' ? 'restricted' : f.workAuth,
    source: 'llm',
  };
};

/**
 * Every job gets a heuristic fit. The most promising ones (by heuristic) are then
 * re-scored by the LLM, up to the daily cap, which keeps LLM cost tiny and predictable.
 */
export async function rankJobs(jobs: DraftJob[], profile: Profile, provider: LlmProvider | null): Promise<RankResult> {
  const fits = new Map<string, Fit>();
  for (const j of jobs) fits.set(j.id, heuristicFit(j, profile));
  const notes: string[] = [];

  if (!provider) {
    if (jobs.length) notes.push('No LLM key configured: all jobs scored with the heuristic.');
    return { fits, llmRanked: 0, heuristicRanked: jobs.length, notes };
  }

  const candidates = [...jobs]
    .filter((j) => (fits.get(j.id)?.score ?? 0) >= agentConfig.minStoreScore)
    .sort((a, b) => (fits.get(b.id)?.score ?? 0) - (fits.get(a.id)?.score ?? 0))
    .slice(0, agentConfig.llm.maxJobsPerDay);

  let llmRanked = 0;
  let consecutiveFailures = 0;
  let lastError = '';
  const started = Date.now();
  for (let i = 0; i < candidates.length; i += agentConfig.llm.batchSize) {
    if (consecutiveFailures >= 2) break; // don't burn time on a provider that is down
    if (Date.now() - started > agentConfig.llm.maxMinutes * 60_000) {
      lastError ||= `time limit of ${agentConfig.llm.maxMinutes} min reached`;
      break;
    }
    const batch = candidates.slice(i, i + agentConfig.llm.batchSize);
    try {
      const results = await provider.rankBatch(profile, batch);
      for (const r of results) {
        const job = batch.find((j) => j.id === r.id);
        if (!job) continue;
        fits.set(job.id, toFit(r, job));
        llmRanked++;
      }
      consecutiveFailures = 0;
    } catch (err) {
      consecutiveFailures++;
      lastError = friendlyError(err);
      console.warn(`[rank] LLM batch ${i / agentConfig.llm.batchSize + 1} failed: ${(err as Error).message.slice(0, 300)}`);
    }
  }
  if (lastError && llmRanked < candidates.length) {
    notes.push(`AI scoring was unavailable for some jobs (${lastError}); they show rule-based scores and will be retried on the next run.`);
  }
  return { fits, llmRanked, heuristicRanked: jobs.length - llmRanked, notes };
}
