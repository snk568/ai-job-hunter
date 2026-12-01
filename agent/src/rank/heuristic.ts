import type { Fit, WorkAuth } from '../../../shared/types.js';
import type { Profile } from '../config.js';
import type { DraftJob } from '../normalize.js';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasTerm = (text: string, term: string) => new RegExp(`(^|[^a-z0-9])${escape(term.toLowerCase())}([^a-z0-9]|$)`).test(text);

/** Smallest number of years a posting asks for, e.g. "3+, 2-5" -> 2. */
export function minYears(yearsRequired: string | undefined): number | undefined {
  if (!yearsRequired) return undefined;
  const nums = [...yearsRequired.matchAll(/(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])).filter((n) => n < 30);
  return nums.length ? Math.min(...nums) : undefined;
}

const RESTRICTED_PATTERNS = [
  /\b(must|should) (be )?(based|located|reside|residing) in (the )?(us|usa|united states|uk|canada|europe|eu|australia|germany)\b/,
  /\b(us|u\.s\.) citizens?( only)?\b/,
  /\bauthori[sz]ed to work in (the )?(us|usa|united states|uk|canada|eu)\b/,
  /\b(no|not able to|unable to|cannot|can't|will not) (offer |provide )?(visa )?sponsor/,
  /\bsecurity clearance\b/,
  /\b(only|exclusively) (open to|hiring in|accepting) (candidates|applicants)? ?(from|in) /,
];
const OPEN_PATTERNS = [/\b(work from anywhere|anywhere in the world|globally remote|remote[- ]global|any timezone|all countries)\b/, /\bindia\b/];

export function detectWorkAuth(job: Pick<DraftJob, 'region' | 'description'>): WorkAuth {
  if (job.region !== 'remote-worldwide') return 'n/a';
  const d = job.description.toLowerCase();
  if (RESTRICTED_PATTERNS.some((r) => r.test(d))) return 'restricted';
  if (OPEN_PATTERNS.some((r) => r.test(d))) return 'open';
  return 'not-stated';
}

export function heuristicFit(job: DraftJob, profile: Profile): Fit {
  const desc = job.description.toLowerCase();
  const title = job.title.toLowerCase();
  const notes: string[] = [];
  const watch: string[] = [];

  // A typical role lists 5–8 core skills, so 7 matched skills earns the full skills component.
  const matchedCount = job.matchedKeywords.length || Math.round((job.keywordScore / 100) * profile.skills.length);
  let score = Math.min(1, matchedCount / 7) * 55;

  const titleHit = ['backend', 'back end', 'full stack', 'fullstack', 'software', 'sde', 'node', 'ai', 'genai', 'llm', 'web']
    .some((t) => hasTerm(title, t));
  if (titleHit) {
    score += 20;
    notes.push('title matches your target roles');
  } else {
    watch.push('title is outside your usual target roles');
  }

  const yrs = minYears(job.yearsRequired);
  if (yrs === undefined) score += 8;
  else if (yrs <= profile.experienceYears + 1) {
    score += 15;
    notes.push(`asks for ${job.yearsRequired} yrs — within reach`);
  } else if (yrs <= profile.experienceYears + 2) {
    score += 5;
    watch.push(`asks for ${job.yearsRequired} yrs (slight stretch)`);
  } else {
    score -= 12;
    watch.push(`asks for ${job.yearsRequired} yrs — well above your ~${Math.floor(profile.experienceYears)} yrs`);
  }

  if (/associate|mid-senior/i.test(job.seniority ?? '')) score += 5;

  const matched = job.matchedKeywords.length
    ? job.matchedKeywords
    : profile.skills.filter((s) => [s.keyword, ...s.aliases].some((t) => hasTerm(desc, t))).map((s) => s.keyword);
  const stretch = profile.stretchSkills.filter((s) => hasTerm(desc, s));
  if (stretch.length) watch.push(`also wants ${stretch.slice(0, 3).join(', ')}`);

  const workAuth = detectWorkAuth(job);
  if (workAuth === 'restricted') {
    score -= 25;
    watch.push('remote role looks restricted to another country');
  }
  if (job.companyType === 'staffing') watch.push('posted by a staffing agency');
  if (job.description.length < 400) watch.push('thin job description');

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  return {
    score: finalScore,
    matched,
    stretch,
    why: notes.length
      ? `${matched.length} of your skills appear (${matched.slice(0, 4).join(', ') || 'few'}); ${notes.join('; ')}.`
      : `${matched.length} of your skills appear in the description.`,
    watchOut: watch.join('; ') || 'Nothing obvious.',
    workAuth,
    source: 'heuristic',
  };
}
