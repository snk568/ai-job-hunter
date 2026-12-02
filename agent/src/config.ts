import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATA_DIR = path.join(ROOT, 'data');

/** Tunable knobs. Everything cost-related lives here. */
export const agentConfig = {
  actorId: 'cheap_scraper/linkedin-job-scraper',
  /** Hard cap on jobs scraped per day. 150 × $0.0007 ≈ $0.105. */
  maxItemsPerDay: 150,
  /** Hard cap on what one actor run may charge (pay-per-event). */
  maxChargePerRunUsd: 0.13,
  /** Skip scraping when Apify month-to-date usage is above this (free plan credit is $5). */
  apifyMonthlyBudgetUsd: 4.5,
  /** LinkedIn "posted within": r86400 = 24h. Daily runs only need the last day. */
  publishedWithin: 'r86400' as const,
  /** LinkedIn experience filter codes: 3 = Associate, 4 = Mid-Senior. */
  experienceCodes: { associate: '3', 'mid-senior': '4', 'entry-level': '2' } as Record<string, string>,
  enrichCompanyData: true,
  llm: {
    provider: 'gemini' as const,
    // If this model is retired, the agent automatically switches to the newest available flash model.
    model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    /** Only the top N new jobs (by keyword score) go to the LLM each day; the rest use the heuristic. */
    maxJobsPerDay: 60,
    batchSize: 10,
    /** Give up on the LLM for this run after this long (e.g. provider overloaded); retried next run. */
    maxMinutes: 4,
    /** How many different models to try when one is unavailable or overloaded. */
    maxModels: 3,
    descriptionChars: 1500,
  },
  /** Jobs below this heuristic score are not stored (keeps the dashboard focused and small). */
  minStoreScore: 20,
  retentionDays: 30,
  snippetChars: 280,
  descriptionStoreChars: 6000,
};

const skillSchema = z.object({ keyword: z.string(), aliases: z.array(z.string()).default([]) });
/** Whole months between a "YYYY-MM" start and `now`, in years with 2 decimals (e.g. 2024-09 → 2026-12 = 2.25). */
export function yearsSince(start: string, now = new Date()): number {
  const [y, m] = start.split('-').map(Number) as [number, number];
  const months = (now.getUTCFullYear() - y) * 12 + (now.getUTCMonth() + 1 - m);
  return Math.max(0, Math.round((months / 12) * 100) / 100);
}

const profileSchema = z
  .object({
    headline: z.string(),
    experienceStart: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'experienceStart must be YYYY-MM'),
    /** Jobs asking for more than this many years (minimum requirement) are dropped. */
    maxYearsRequired: z.number().min(0).max(30).default(3),
  summary: z.string(),
  targetTitles: z.array(z.string()).min(1),
  titleIncludeTerms: z.array(z.string()),
  titleExcludeTerms: z.array(z.string()),
  skills: z.array(skillSchema).min(1),
  stretchSkills: z.array(z.string()),
  locations: z.array(z.object({ key: z.string(), label: z.string(), query: z.string(), match: z.array(z.string()) })),
  remote: z.array(z.object({ key: z.string(), label: z.string(), query: z.string() })),
  seniority: z.array(z.string()),
  })
  .transform((p) => ({ ...p, experienceYears: yearsSince(p.experienceStart) }));
export type Profile = z.infer<typeof profileSchema>;
export type Skill = z.infer<typeof skillSchema>;

const companiesSchema = z.object({
  service: z.array(z.string()),
  staffing: z.array(z.string()),
  serviceIndustries: z.array(z.string()),
  staffingIndustries: z.array(z.string()),
});
export type CompanyLists = z.infer<typeof companiesSchema>;

const readJson = (rel: string): unknown => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

export const loadProfile = (): Profile => profileSchema.parse(readJson('profile/profile.json'));
export const loadCompanyLists = (): CompanyLists => companiesSchema.parse(readJson('config/service-companies.json'));
