import { forwardRef, useState } from 'react';
import type { CompanyType, Job, WorkMode } from '../../../shared/types';
import { activeFilterCount, DEFAULT_FILTERS, type Filters, type SortKey } from '../lib/filters';
import { COMPANY_TYPE, REGION_LABELS, WORK_MODE } from '../lib/format';
import { Chip, cx } from './ui';

interface Props {
  filters: Filters;
  onChange: (f: Filters) => void;
  /** Jobs in the current tab before chip filters, used for counts. */
  pool: Job[];
  resultCount: number;
}

const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
const countBy = (jobs: Job[], key: (j: Job) => string) => jobs.reduce<Record<string, number>>((m, j) => ((m[key(j)] = (m[key(j)] ?? 0) + 1), m), {});

const FIT_OPTIONS = [
  { v: 0, label: 'Any fit' },
  { v: 40, label: '40+' },
  { v: 60, label: '60+' },
  { v: 75, label: '75+ strong' },
];
const POSTED = [
  { v: 0, label: 'Any time' },
  { v: 1, label: '24 h' },
  { v: 3, label: '3 days' },
  { v: 7, label: '7 days' },
];
const SORTS: { v: SortKey; label: string }[] = [
  { v: 'fit', label: 'Best fit' },
  { v: 'newest', label: 'Newest' },
  { v: 'applicants', label: 'Least applicants' },
  { v: 'salary', label: 'Salary' },
];
const REGION_ORDER = ['bengaluru', 'hyderabad', 'chennai', 'kochi', 'coimbatore', 'remote-india', 'remote-worldwide', 'other'];

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
      <span className="w-24 shrink-0 pt-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

export const FilterBar = forwardRef<HTMLInputElement, Props>(function FilterBar({ filters: f, onChange, pool, resultCount }, searchRef) {
  // Open by default on wide screens; collapsed on phones so the jobs are visible first.
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  const set = (patch: Partial<Filters>) => onChange({ ...f, ...patch });
  const types = countBy(pool, (j) => j.companyType);
  const regions = countBy(pool, (j) => j.region);
  const modes = countBy(pool, (j) => j.workMode);
  const active = activeFilterCount(f);

  return (
    <section aria-label="Filters" className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-60 flex-1">
          <span className="sr-only">Search jobs</span>
          <input
            ref={searchRef}
            type="search"
            value={f.q}
            onChange={(e) => set({ q: e.target.value })}
            placeholder="Search title, company, skill…  ( / )"
            className="w-full rounded-lg border-0 bg-slate-100 px-3 py-2 text-sm ring-1 ring-inset ring-transparent placeholder:text-slate-500 focus:bg-white focus:ring-indigo-500 dark:bg-slate-800 dark:focus:bg-slate-900"
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-slate-500 dark:text-slate-400">Sort</span>
          <select
            value={f.sort}
            onChange={(e) => set({ sort: e.target.value as SortKey })}
            className="rounded-lg border-0 bg-slate-100 py-2 pl-3 pr-8 text-sm ring-1 ring-inset ring-transparent focus:ring-indigo-500 dark:bg-slate-800"
          >
            {SORTS.map((s) => (
              <option key={s.v} value={s.v}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Filters{active ? ` (${active})` : ''} {open ? '▴' : '▾'}
        </button>
        {active > 0 && (
          <button type="button" onClick={() => onChange({ ...DEFAULT_FILTERS, tab: f.tab, sort: f.sort })} className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">
            Clear all
          </button>
        )}
        <span className="ml-auto text-sm tabular-nums text-slate-500 dark:text-slate-400" aria-live="polite">
          {resultCount} {resultCount === 1 ? 'job' : 'jobs'}
        </span>
      </div>

      {open && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <Group label="Resume fit">
            {FIT_OPTIONS.map((o) => (
              <Chip key={o.v} active={f.minFit === o.v} onClick={() => set({ minFit: o.v })}>
                {o.label}
              </Chip>
            ))}
          </Group>
          <Group label="Company">
            {(Object.keys(COMPANY_TYPE) as CompanyType[]).map((t) => (
              <Chip key={t} active={f.types.includes(t)} onClick={() => set({ types: toggle(f.types, t) })} count={types[t] ?? 0}>
                {COMPANY_TYPE[t].label}
              </Chip>
            ))}
          </Group>
          <Group label="Location">
            {REGION_ORDER.filter((r) => regions[r] || f.regions.includes(r)).map((r) => (
              <Chip key={r} active={f.regions.includes(r)} onClick={() => set({ regions: toggle(f.regions, r) })} count={regions[r] ?? 0}>
                {REGION_LABELS[r]}
              </Chip>
            ))}
          </Group>
          <Group label="Work mode">
            {(Object.keys(WORK_MODE) as WorkMode[])
              .filter((m) => modes[m] || f.modes.includes(m))
              .map((m) => (
                <Chip key={m} active={f.modes.includes(m)} onClick={() => set({ modes: toggle(f.modes, m) })} count={modes[m] ?? 0}>
                  {WORK_MODE[m]}
                </Chip>
              ))}
          </Group>
          <Group label="Posted">
            {POSTED.map((o) => (
              <Chip key={o.v} active={f.postedDays === o.v} onClick={() => set({ postedDays: o.v })}>
                {o.label}
              </Chip>
            ))}
          </Group>
          <Group label="More">
            <Chip active={f.easyOnly} onClick={() => set({ easyOnly: !f.easyOnly })}>
              Easy Apply
            </Chip>
            <Chip active={f.salaryOnly} onClick={() => set({ salaryOnly: !f.salaryOnly })}>
              Salary listed
            </Chip>
            <Chip active={f.showHidden} onClick={() => set({ showHidden: !f.showHidden })}>
              Show hidden
            </Chip>
          </Group>
        </div>
      )}
      <p className={cx('mt-3 text-xs text-slate-500 dark:text-slate-400', !open && 'hidden')}>
        Shortcuts: <kbd>/</kbd> search · <kbd>j</kbd>/<kbd>k</kbd> move · <kbd>Enter</kbd> details · <kbd>s</kbd> save · <kbd>a</kbd> applied · <kbd>x</kbd> not interested · <kbd>o</kbd> open apply link
      </p>
    </section>
  );
});
