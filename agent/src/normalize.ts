import type { ApplyType, Job, WorkMode } from '../../shared/types.js';
import { agentConfig, type CompanyLists, type Profile } from './config.js';
import { classifyCompany } from './classify.js';
import type { RawJob } from './scrape/types.js';

/** A job before ranking: everything except `fit`, plus the full description. */
export type DraftJob = Omit<Job, 'fit'> & { description: string; matchedKeywords: string[] };

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * Experience asked for in free text, e.g. "3 to 5 years of experience" -> "3-5", "4+ yrs exp" -> "4+".
 * Only counts numbers tied to the word "experience" nearby, so "90 years in business" is ignored.
 * Returns every mention joined by ", " (minYears() then takes the largest lower bound).
 */
export function yearsFromText(text: string): string | undefined {
  const re = /(\d{1,2})(?:\.\d)?\s*(\+|plus)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*\+?)?\s*(?:years?|yrs?)\b/gi;
  const found: string[] = [];
  for (const m of text.matchAll(re)) {
    const lo = Number(m[1]);
    const hi = m[3] ? Number(m[3]) : undefined;
    if (lo > 15 || (hi !== undefined && (hi < lo || hi > 20))) continue;
    const before = text.slice(Math.max(0, m.index - 40), m.index).toLowerCase();
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 60).toLowerCase();
    if (!/experience|\bexp\b/.test(before + ' ' + after)) continue;
    found.push(hi !== undefined ? `${lo}-${hi}` : `${lo}+`);
  }
  return found.length ? [...new Set(found)].join(', ') : undefined;
}

export function jobIdFrom(raw: RawJob): string | null {
  if (raw.jobId) return String(raw.jobId);
  const m = raw.jobUrl?.match(/(\d{8,})/);
  return m?.[1] ?? null;
}

export function detectWorkMode(raw: RawJob): WorkMode {
  const text = `${raw.location ?? ''} ${raw.jobTitle ?? ''}`.toLowerCase();
  if (/\bremote\b|work from home|\bwfh\b/.test(text)) return 'remote';
  if (/\bhybrid\b/.test(text)) return 'hybrid';
  const desc = (raw.jobDescription ?? '').toLowerCase();
  if (/\b(fully remote|100% remote|remote[- ]first|work from anywhere)\b/.test(desc)) return 'remote';
  if (/\bhybrid\b/.test(desc)) return 'hybrid';
  if (/\b(on[- ]?site|work from office|in[- ]office)\b/.test(desc)) return 'onsite';
  return 'unknown';
}

/** Map a job's location text to a profile region key. */
export function detectRegion(raw: RawJob, workMode: WorkMode, profile: Profile): string {
  const loc = (raw.location ?? '').toLowerCase();
  const city = profile.locations.find((l) => l.match.some((m) => loc.includes(m)));
  const inIndia = /\bindia\b/.test(loc) || !!city; // \b so "Indiana"/"Indianapolis" don't count
  if (city && workMode !== 'remote') return city.key;
  if (workMode === 'remote' || /\bremote\b/.test(loc)) return inIndia ? 'remote-india' : 'remote-worldwide';
  // City searches are geo-limited to the five target cities, so a job anywhere else can only have come
  // from a remote-only (f_WT=2) search, even when LinkedIn shows a city instead of "Remote".
  if (workMode === 'unknown') return inIndia ? 'remote-india' : 'remote-worldwide';
  return 'other';
}

/** Jobs found only through the remote-only searches are remote even if the text doesn't say so. */
export const impliedWorkMode = (region: string, mode: WorkMode): WorkMode =>
  mode === 'unknown' && region.startsWith('remote-') ? 'remote' : mode;

export function parseApplicants(text: string | null | undefined): number | undefined {
  if (!text) return undefined;
  const m = text.replace(/,/g, '').match(/(\d+)/);
  return m ? Number(m[1]) : undefined;
}

const applyTypeOf = (t: string | null | undefined): ApplyType =>
  t === 'EASY_APPLY' ? 'easy' : t === 'EXTERNAL' ? 'external' : 'unknown';

export function formatSalary(info: string[] | undefined): string | undefined {
  if (!info || info.length === 0) return undefined;
  return info.filter(Boolean).map((s) => s.replace(/\.00(?=\D*$)/, '')).join(' – ') || undefined;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Use the actor's keyword score when present; otherwise compute the same thing locally. */
export function keywordMatch(raw: RawJob, description: string, profile: Profile): { keywordScore: number; matchedKeywords: string[] } {
  if (typeof raw.keywordMatchScorePercentage === 'number') {
    return { keywordScore: Math.round(raw.keywordMatchScorePercentage), matchedKeywords: raw.matchedKeywords ?? [] };
  }
  const text = description.toLowerCase();
  const matched = profile.skills
    .filter((s) => [s.keyword, ...s.aliases].some((t) => new RegExp(`(^|[^a-z0-9])${escapeRe(t.toLowerCase())}([^a-z0-9]|$)`).test(text)))
    .map((s) => s.keyword);
  return { keywordScore: Math.round((matched.length / profile.skills.length) * 100), matchedKeywords: matched };
}

/** Same whole-word rule the actor applies; re-applied locally as a safety net. */
export const isExcludedTitle = (title: string, terms: string[]) =>
  terms.some((t) => new RegExp(`(^|[^a-z0-9])${escapeRe(t.toLowerCase())}([^a-z0-9]|$)`).test(title.toLowerCase()));

export function normalizeJob(raw: RawJob, profile: Profile, lists: CompanyLists, day: string): DraftJob | null {
  const id = jobIdFrom(raw);
  const title = clean(raw.jobTitle);
  const company = clean(raw.companyName);
  const jobUrl = raw.jobUrl ?? (id ? `https://www.linkedin.com/jobs/view/${id}` : '');
  if (!id || !title || !company || !jobUrl) return null;

  const description = clean(raw.jobDescription).slice(0, agentConfig.descriptionStoreChars);
  const textMode = detectWorkMode(raw);
  const region = detectRegion(raw, textMode, profile);
  const workMode = impliedWorkMode(region, textMode);
  const applicantsText = clean(raw.applicationsCount) || undefined;
  const years = raw.yearsOfExperience?.map((y) => y.years).filter(Boolean);

  return {
    id,
    title,
    company,
    companyLogo: raw.companyLogo ?? undefined,
    companyUrl: raw.companyUrl ?? undefined,
    companyType: classifyCompany(company, raw.companyIndustry ?? undefined, lists),
    companyIndustry: raw.companyIndustry ?? undefined,
    companySize: raw.companyEmployeeCountRange ?? undefined,
    location: clean(raw.location) || 'Not specified',
    region,
    workMode,
    seniority: raw.experienceLevel ?? undefined,
    contractType: raw.contractType ?? undefined,
    salary: formatSalary(raw.salaryInfo),
    applicants: parseApplicants(applicantsText),
    applicantsText,
    postedAt: raw.publishedAt ?? undefined,
    jobUrl,
    applyUrl: raw.applyUrl || jobUrl,
    applyType: applyTypeOf(raw.applyType),
    yearsRequired: years && years.length ? years.join(', ') : yearsFromText(description),
    snippet: description.slice(0, agentConfig.snippetChars),
    description,
    descDay: day,
    ...keywordMatch(raw, description, profile),
    firstSeen: day,
    lastSeen: day,
  };
}
