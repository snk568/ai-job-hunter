import { z } from 'zod';
import type { Profile } from '../config.js';
import type { DraftJob } from '../normalize.js';

/** What an LLM returns for one job. Validated before it is trusted. */
export const llmFitSchema = z.object({
  id: z.string(),
  score: z.number().min(0).max(100),
  matched: z.array(z.string()).max(12),
  stretch: z.array(z.string()).max(8),
  why: z.string().max(300),
  watchOut: z.string().max(300),
  workAuth: z.enum(['open', 'restricted', 'not-stated', 'n/a']),
});
export const llmBatchSchema = z.object({ results: z.array(llmFitSchema) });
export type LlmFit = z.infer<typeof llmFitSchema>;

/**
 * Any LLM backend (Gemini today; Claude/OpenAI later) implements this one method.
 * Add a provider = add one file + one case in rank/index.ts.
 */
export interface LlmProvider {
  readonly name: string;
  rankBatch(profile: Profile, jobs: DraftJob[]): Promise<LlmFit[]>;
}

export function buildPrompt(profile: Profile, jobs: DraftJob[], descriptionChars: number): string {
  const skills = profile.skills.map((s) => `${s.keyword} (${s.aliases.join(', ')})`).join('; ');
  const jobBlocks = jobs
    .map(
      (j) =>
        `### JOB id=${j.id}\nTitle: ${j.title}\nCompany: ${j.company}\nLocation: ${j.location} (region: ${j.region}, mode: ${j.workMode})\nSeniority: ${j.seniority ?? 'n/a'} | Years asked: ${j.yearsRequired ?? 'n/a'}\nDescription: ${j.description.slice(0, descriptionChars)}`,
    )
    .join('\n\n');

  return `You are an honest technical recruiter scoring how well a candidate's SKILLS fit each job.
Score = skills-fit estimate 0-100, NOT a probability of being hired. Be strict and calibrated:
90+ near-perfect stack and level match; 70-89 strong; 50-69 partial; <50 weak or wrong domain/level.
Penalise roles needing far more experience than the candidate has, a different core stack, or a different domain.

CANDIDATE
Headline: ${profile.headline}
Experience: ${profile.experienceYears} years
Summary: ${profile.summary}
Skills: ${skills}

For each job return:
- id: the job id exactly as given
- score: integer 0-100
- matched: candidate skills the job actually needs (short names)
- stretch: skills the job needs that the candidate lacks or is weak in
- why: one sentence on why it fits (max 25 words)
- watchOut: one sentence on the main risk (max 25 words), e.g. experience gap, missing skill, contract role
- workAuth: for region "remote-worldwide" only: "restricted" if limited to a country/citizenship/no sponsorship outside India, "open" if open globally or to India, "not-stated" otherwise; use "n/a" for all other regions.

Return every job exactly once.

${jobBlocks}`;
}
