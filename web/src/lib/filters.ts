import type { CompanyType, Job, WorkMode } from '../../../shared/types';
import type { Tracker } from './tracker';

export type Tab = 'today' | 'new' | 'all' | 'pipeline';
export type SortKey = 'fit' | 'newest' | 'applicants' | 'salary';

export interface Filters {
  tab: Tab;
  q: string;
  minFit: number;
  types: CompanyType[];
  regions: string[];
  modes: WorkMode[];
  postedDays: number; // 0 = any
  easyOnly: boolean;
  salaryOnly: boolean;
  showHidden: boolean;
  sort: SortKey;
}

export const DEFAULT_FILTERS: Filters = {
  tab: 'today',
  q: '',
  minFit: 0,
  types: [],
  regions: [],
  modes: [],
  postedDays: 0,
  easyOnly: false,
  salaryOnly: false,
  showHidden: false,
  sort: 'fit',
};

const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : []);

/** Filters live in the URL so a view can be bookmarked or shared. */
export function filtersFromUrl(): Filters {
  const p = new URLSearchParams(window.location.search);
  const tab = p.get('tab') as Tab | null;
  const sort = p.get('sort') as SortKey | null;
  return {
    tab: tab && ['today', 'new', 'all', 'pipeline'].includes(tab) ? tab : DEFAULT_FILTERS.tab,
    q: p.get('q') ?? '',
    minFit: Number(p.get('fit') ?? 0) || 0,
    types: list(p.get('type')) as CompanyType[],
    regions: list(p.get('loc')),
    modes: list(p.get('mode')) as WorkMode[],
    postedDays: Number(p.get('posted') ?? 0) || 0,
    easyOnly: p.get('easy') === '1',
    salaryOnly: p.get('salary') === '1',
    showHidden: p.get('hidden') === '1',
    sort: sort && ['fit', 'newest', 'applicants', 'salary'].includes(sort) ? sort : 'fit',
  };
}

export function filtersToUrl(f: Filters) {
  const p = new URLSearchParams();
  if (f.tab !== DEFAULT_FILTERS.tab) p.set('tab', f.tab);
  if (f.q) p.set('q', f.q);
  if (f.minFit) p.set('fit', String(f.minFit));
  if (f.types.length) p.set('type', f.types.join(','));
  if (f.regions.length) p.set('loc', f.regions.join(','));
  if (f.modes.length) p.set('mode', f.modes.join(','));
  if (f.postedDays) p.set('posted', String(f.postedDays));
  if (f.easyOnly) p.set('easy', '1');
  if (f.salaryOnly) p.set('salary', '1');
  if (f.showHidden) p.set('hidden', '1');
  if (f.sort !== 'fit') p.set('sort', f.sort);
  const qs = p.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
}

export const activeFilterCount = (f: Filters) =>
  [f.q, f.minFit, f.types.length, f.regions.length, f.modes.length, f.postedDays, f.easyOnly, f.salaryOnly, f.showHidden].filter(Boolean).length;

/** Largest number in a salary string like "₹18,00,000 – ₹28,00,000", for sorting. */
const salaryValue = (s?: string) => {
  if (!s) return -1;
  const nums = [...s.replace(/,/g, '').matchAll(/(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : -1;
};

const ageDays = (job: Job) => {
  const t = Date.parse(job.postedAt ?? `${job.firstSeen}T00:00:00Z`);
  return (Date.now() - t) / 86_400_000;
};

export function applyFilters(jobs: Job[], f: Filters, ctx: { todayIds: Set<string>; seen: Set<string> | null; tracker: Tracker }): Job[] {
  const q = f.q.trim().toLowerCase();
  const out = jobs.filter((j) => {
    if (f.tab === 'today' && !ctx.todayIds.has(j.id)) return false;
    if (f.tab === 'new' && (!ctx.seen || ctx.seen.has(j.id))) return false;
    if (!f.showHidden && ctx.tracker[j.id]?.status === 'hidden') return false;
    if (j.fit.score < f.minFit) return false;
    if (f.types.length && !f.types.includes(j.companyType)) return false;
    if (f.regions.length && !f.regions.includes(j.region)) return false;
    if (f.modes.length && !f.modes.includes(j.workMode)) return false;
    if (f.postedDays && ageDays(j) > f.postedDays) return false;
    if (f.easyOnly && j.applyType !== 'easy') return false;
    if (f.salaryOnly && !j.salary) return false;
    if (q) {
      const hay = `${j.title} ${j.company} ${j.location} ${j.fit.matched.join(' ')} ${j.fit.stretch.join(' ')} ${j.snippet}`.toLowerCase();
      if (!q.split(/\s+/).every((t) => hay.includes(t))) return false;
    }
    return true;
  });

  const cmp: Record<SortKey, (a: Job, b: Job) => number> = {
    fit: (a, b) => b.fit.score - a.fit.score,
    newest: (a, b) => (b.postedAt ?? b.firstSeen).localeCompare(a.postedAt ?? a.firstSeen),
    applicants: (a, b) => (a.applicants ?? 9999) - (b.applicants ?? 9999),
    salary: (a, b) => salaryValue(b.salary) - salaryValue(a.salary),
  };
  return out.sort((a, b) => cmp[f.sort](a, b) || b.fit.score - a.fit.score);
}
