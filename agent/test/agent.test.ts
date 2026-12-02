import type { WorkMode } from '../../shared/types.js';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { canScrape } from '../src/budget.js';
import { classifyCompany } from '../src/classify.js';
import { loadCompanyLists, loadProfile, yearsSince } from '../src/config.js';
import { detectRegion, isExcludedTitle, normalizeJob, parseApplicants, yearsFromText, type DraftJob } from '../src/normalize.js';
import { detectWorkAuth, heuristicFit, isTooSenior, minYears } from '../src/rank/heuristic.js';
import { pickFlashModel, rankFlashModels } from '../src/rank/gemini.js';
import { rankJobs } from '../src/rank/index.js';
import { llmBatchSchema, type LlmProvider } from '../src/rank/provider.js';
import { buildActorInput } from '../src/scrape/apify.js';
import { buildSearches, rotate } from '../src/scrape/searches.js';
import type { RawJob } from '../src/scrape/types.js';
import { shiftDay, Store } from '../src/store.js';

const profile = loadProfile();
const lists = loadCompanyLists();
const fixture = JSON.parse(readFileSync(path.join(__dirname, 'fixtures/apify-sample.json'), 'utf8')) as RawJob[];
const DAY = '2026-12-01';
const drafts = () => fixture.map((r) => normalizeJob(r, profile, lists, DAY)).filter((d): d is DraftJob => d !== null);

describe('searches', () => {
  it('builds one URL per title × location with seniority, freshness and remote filters', () => {
    const s = buildSearches(profile, DAY);
    expect(s).toHaveLength(profile.targetTitles.length * (profile.locations.length + profile.remote.length));
    const remote = s.find((x) => x.region === 'remote-worldwide')!;
    expect(remote.url).toContain('f_WT=2');
    expect(remote.url).toContain('f_TPR=r86400');
    expect(remote.url).toContain('f_E=3%2C4');
    expect(s.find((x) => x.region === 'chennai')!.url).not.toContain('f_WT');
  });

  it('rotates the start point day by day but keeps every search', () => {
    const items = Array.from({ length: 42 }, (_, i) => i);
    const a = rotate(items, '2026-12-01');
    const b = rotate(items, '2026-12-02');
    expect(a[0]).not.toBe(b[0]);
    expect([...a].sort((x, y) => x - y)).toEqual(items);
  });

  it('caps cost in the actor input', () => {
    const input = buildActorInput(profile, buildSearches(profile, DAY));
    expect(input.maxItems).toBe(150);
    expect(input.resumeKeywords.length).toBe(profile.skills.length);
  });
});

describe('normalize', () => {
  it('normalizes every fixture item', () => {
    expect(drafts()).toHaveLength(fixture.length);
  });

  it('maps locations to regions', () => {
    const r = (location: string, mode: WorkMode = 'hybrid') => detectRegion({ location }, mode, profile);
    expect(r('Bangalore Urban, Karnataka, India')).toBe('bengaluru');
    expect(r('Cochin, Kerala')).toBe('kochi');
    expect(r('India (Remote)', 'remote')).toBe('remote-india');
    expect(r('United States (Remote)', 'remote')).toBe('remote-worldwide');
    // Not a target city and no work mode in the text => came from a remote-only search.
    expect(r('Pune, Maharashtra, India', 'unknown')).toBe('remote-india');
    expect(r('Indianapolis, IN', 'unknown')).toBe('remote-worldwide');
    expect(r('London Area, United Kingdom')).toBe('other'); // explicitly hybrid elsewhere
  });

  it('parses applicant counts', () => {
    expect(parseApplicants('Over 100 applicants')).toBe(100);
    expect(parseApplicants('1,234 applicants')).toBe(1234);
    expect(parseApplicants(null)).toBeUndefined();
  });

  it('excludes titles by whole word', () => {
    expect(isExcludedTitle('Tech Lead - Backend', profile.titleExcludeTerms)).toBe(true);
    expect(isExcludedTitle('Software Engineer (Leadership track)', ['lead'])).toBe(false);
  });
});

describe('classify', () => {
  it('tags service, staffing and product companies', () => {
    expect(classifyCompany('Infosys Limited', undefined, lists)).toBe('service');
    expect(classifyCompany('Tata Consultancy Services', undefined, lists)).toBe('service');
    expect(classifyCompany('TeamLease Services', undefined, lists)).toBe('staffing');
    expect(classifyCompany('Acme', 'Staffing and Recruiting', lists)).toBe('staffing');
    expect(classifyCompany('Razorpay', 'IT Services and IT Consulting', lists)).toBe('product');
    expect(classifyCompany('Sustain Labs', undefined, lists)).toBe('product'); // "ust" must not match inside a word
  });
});

describe('heuristic ranking', () => {
  it('parses minimum years', () => {
    expect(minYears('2-4')).toBe(2);
    expect(minYears('6+, 2+')).toBe(6);
    expect(minYears('2-4')).toBe(2);
    expect(minYears(undefined)).toBeUndefined();
  });

  it('ranks a Node backend role above a Java SDE-II role needing 4+ years', () => {
    const all = drafts();
    const node = all.find((d) => d.title.startsWith('Backend Engineer') && d.region !== 'remote-worldwide')!;
    const java = all.find((d) => d.title.startsWith('Software Development Engineer II'))!;
    expect(heuristicFit(node, profile).score).toBeGreaterThan(heuristicFit(java, profile).score);
  });

  it('flags country-restricted worldwide remote roles', () => {
    expect(detectWorkAuth({ region: 'remote-worldwide', description: 'Candidates must be located in the United States.' })).toBe('restricted');
    expect(detectWorkAuth({ region: 'remote-worldwide', description: 'Work from anywhere in the world.' })).toBe('open');
    expect(detectWorkAuth({ region: 'remote-worldwide', description: 'Great team.' })).toBe('not-stated');
    expect(detectWorkAuth({ region: 'chennai', description: 'US citizens only' })).toBe('n/a');
  });

  it('reads experience from the description when the field is empty', () => {
    expect(yearsFromText('We need 3 to 5 years of experience in Node.js.')).toBe('3-5');
    expect(yearsFromText('Experience: 4+ yrs building APIs')).toBe('4+');
    expect(yearsFromText('Minimum 2 years experience. 5+ years of experience preferred.')).toBe('2+, 5+');
    expect(yearsFromText('A company with 90 years of history.')).toBeUndefined();
    expect(yearsFromText('Great team, flexible hours.')).toBeUndefined();
  });

  it('hides jobs above the experience limit (3 years)', () => {
    const p = { maxYearsRequired: 3 };
    const job = (title: string, yearsRequired?: string) => ({ title, yearsRequired });
    expect(isTooSenior(job('Software Engineer', '2+'), p)).toBe(false);
    expect(isTooSenior(job('Software Engineer', '3+'), p)).toBe(false);
    expect(isTooSenior(job('Backend Engineer', '3-5'), p)).toBe(false);
    expect(isTooSenior(job('Senior Software Engineer', '3-6'), p)).toBe(false); // stated years win over the title
    expect(isTooSenior(job('Software Engineer', '4+'), p)).toBe(true);
    expect(isTooSenior(job('Full Stack Developer', '4-7'), p)).toBe(true);
    expect(isTooSenior(job('Software Engineer', '6+, 2+'), p)).toBe(true); // "2+" is one skill, 6+ is the role
    expect(isTooSenior(job('Senior Software Engineer'), p)).toBe(true); // no years stated
    expect(isTooSenior(job('Development Engineer 3'), p)).toBe(true);
    expect(isTooSenior(job('Software Engineer II'), p)).toBe(false);
    expect(isTooSenior(job('Backend Engineer'), p)).toBe(false);
    expect(profile.maxYearsRequired).toBe(3);
  });

  it('scores stay within 0-100', () => {
    for (const d of drafts()) {
      const s = heuristicFit(d, profile).score;
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(100);
    }
  });
});

describe('LLM ranking', () => {
  it('uses LLM scores, caps batches, and keeps heuristics when a batch fails', async () => {
    let calls = 0;
    const fake: LlmProvider = {
      name: 'fake',
      async rankBatch(_p, jobs) {
        calls++;
        if (calls === 2) throw new Error('quota');
        return jobs.map((j) => ({ id: j.id, score: 91, matched: ['Node.js'], stretch: [], why: 'w', watchOut: 'o', workAuth: 'open' as const }));
      },
    };
    const all = drafts();
    const res = await rankJobs(all, profile, fake);
    expect(res.llmRanked).toBeGreaterThan(0);
    expect(res.notes.some((n) => n.includes('quota'))).toBe(true);
    const llm = [...res.fits.values()].filter((f) => f.source === 'llm');
    expect(llm.every((f) => f.score === 91)).toBe(true);
    // A job the rules flag as country-restricted can never be marked "open" by the LLM.
    for (const d of all) {
      const f = res.fits.get(d.id)!;
      if (f.source === 'llm' && detectWorkAuth(d) === 'restricted') expect(f.workAuth).toBe('restricted');
      if (d.region !== 'remote-worldwide') expect(f.workAuth).toBe('n/a');
    }
  });

  it('picks the newest stable flash model when the configured one is retired', () => {
    const models = [
      { name: 'models/gemini-2.0-flash', supportedActions: ['generateContent'] },
      { name: 'models/gemini-3.8-flash-lite', supportedActions: ['generateContent'] },
      { name: 'models/gemini-3.8-flash', supportedActions: ['generateContent'] },
      { name: 'models/gemini-3.8-flash-001', supportedActions: ['generateContent'] },
      { name: 'models/gemini-4.0-flash-preview', supportedActions: ['generateContent'] },
      { name: 'models/gemini-3.8-pro', supportedActions: ['generateContent'] },
      { name: 'models/gemini-embedding-001', supportedActions: ['embedContent'] },
    ];
    expect(pickFlashModel(models)).toBe('gemini-3.8-flash');
    expect(pickFlashModel([{ name: 'models/gemini-3.8-pro' }])).toBeNull();
    // Fallback order when a model is busy: full Flash models first, then Lite.
    expect(rankFlashModels(models)).toEqual(['gemini-3.8-flash', 'gemini-3.8-flash-001', 'gemini-2.0-flash', 'gemini-3.8-flash-lite']);
  });

  it('rejects malformed LLM output', () => {
    expect(() => llmBatchSchema.parse({ results: [{ id: '1', score: 140 }] })).toThrow();
  });
});

describe('profile', () => {
  it('computes experience from the start month', () => {
    expect(yearsSince('2024-09', new Date('2026-12-01T00:00:00Z'))).toBe(2.25);
    expect(yearsSince('2024-09', new Date('2027-03-15T00:00:00Z'))).toBe(2.5);
  });

  it('does not claim skills that are not on the resume', () => {
    const claimed = profile.skills.flatMap((s) => [s.keyword, ...s.aliases].map((t) => t.toLowerCase()));
    for (const s of ['kafka', 'kubernetes', 'langchain', 'django', 'flask', 'java']) expect(claimed).not.toContain(s);
    expect(claimed).toContain('angular');
  });
});

describe('budget', () => {
  it('blocks scraping near the monthly budget', () => {
    expect(canScrape({ monthUsageUsd: 4.4 }, 4.5, 0.13)).toBe(false);
    expect(canScrape({ monthUsageUsd: 3.0 }, 4.5, 0.13)).toBe(true);
    expect(canScrape(null, 4.5, 0.13)).toBe(true);
  });
});

describe('store', () => {
  let dir = '';
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  it('dedupes across days, keeps first-seen, and prunes after 30 days', async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'ajh-'));
    const store = new Store(dir);
    const day1 = drafts();
    const r1 = await rankJobs(day1, profile, null);
    const s1 = store.splitNew(day1, store.loadJobs());
    const f1 = store.save(store.loadJobs(), s1.fresh, r1.fits, s1.reseen, DAY, `${DAY}T01:30:00Z`);
    expect(f1.jobs.length).toBeGreaterThan(0);

    const day2 = shiftDay(DAY, 1);
    const again = fixture.slice(0, 3).map((r) => normalizeJob(r, profile, lists, day2)!);
    const s2 = store.splitNew(again, store.loadJobs());
    expect(s2.fresh).toHaveLength(0);
    const f2 = store.save(store.loadJobs(), s2.fresh, new Map(), s2.reseen, day2, `${day2}T01:30:00Z`);
    const kept = f2.jobs.find((j) => j.id === again[0]!.id);
    if (kept) {
      expect(kept.firstSeen).toBe(DAY);
      expect(kept.lastSeen).toBe(day2);
    }

    // Backup-schedule guard: only a successful scrape on that IST day counts.
    expect(store.scrapedOn(DAY)).toBe(false);
    store.appendRun({ at: '2026-12-01T01:35:00Z', status: 'ok', scraped: 120, newJobs: 90, llmRanked: 0, heuristicRanked: 90, notes: [] });
    expect(store.scrapedOn(DAY)).toBe(true);
    expect(store.scrapedOn(day2)).toBe(false);

    const later = shiftDay(DAY, 40);
    const f3 = store.save(store.loadJobs(), [], new Map(), [], later, `${later}T01:30:00Z`);
    expect(f3.jobs).toHaveLength(0);
  });
});
