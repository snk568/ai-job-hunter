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
  for (let i = 0; i < candidates.length; i += agentConfig.llm.batchSize) {
    if (consecutiveFailures >= 2) {
      notes.push(`Stopped calling the LLM after ${consecutiveFailures} failed batches; remaining jobs keep rule-based scores and will be retried next run.`);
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
      notes.push(`LLM batch ${i / agentConfig.llm.batchSize + 1} failed, kept heuristic scores: ${(err as Error).message.slice(0, 160)}`);
    }
  }
  return { fits, llmRanked, heuristicRanked: jobs.length - llmRanked, notes };
}
