import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JobsFile, RunInfo, RunsFile } from '../../shared/types';
import { FilterBar } from './components/FilterBar';
import { JobCard } from './components/JobCard';
import { Pipeline } from './components/Pipeline';
import { cx } from './components/ui';
import { loadData } from './lib/data';
import { applyFilters, filtersFromUrl, filtersToUrl, type Filters, type Tab } from './lib/filters';
import { istString, relativeTime } from './lib/format';
import { PIPELINE, useSeenSnapshot, useTracker } from './lib/tracker';

const PAGE = 40;

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('ajh:theme', dark ? 'dark' : 'light');
  }, [dark]);
  return [dark, setDark] as const;
}

function RunBanner({ run }: { run?: RunInfo }) {
  if (!run || run.status === 'ok') {
    return run?.notes.length ? (
      <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-400">{run.notes.join(' ')}</p>
    ) : null;
  }
  const tone =
    run.status === 'fixture'
      ? 'bg-sky-50 text-sky-900 ring-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-900'
      : 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-900';
  const title = { fixture: 'Sample data', 'budget-skip': 'Scrape skipped to stay in budget', 'scrape-failed': 'Last scrape failed', ok: '' }[run.status];
  return (
    <div role="status" className={cx('rounded-lg px-4 py-3 text-sm ring-1', tone)}>
      <strong>{title}.</strong> {run.notes.join(' ')}
      {run.status !== 'fixture' && ' Showing the jobs collected on earlier days.'}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800" title={hint}>
      <div className="text-2xl font-bold tabular-nums">{value}</div>
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
    </div>
  );
}

export function App() {
  const [data, setData] = useState<{ jobs: JobsFile; runs: RunsFile } | null>(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<Filters>(filtersFromUrl);
  const [focus, setFocus] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [dark, setDark] = useTheme();
  const { tracker, setStatus, moveEntry, setNote, removeEntry, exportJson, importJson } = useTracker();
  const searchRef = useRef<HTMLInputElement>(null);
  const cardRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    loadData()
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => filtersToUrl(filters), [filters]);
  useEffect(() => {
    setFocus(0);
    setLimit(PAGE);
  }, [filters]);

  const allIds = useMemo(() => data?.jobs.jobs.map((j) => j.id) ?? null, [data]);
  const seen = useSeenSnapshot(allIds);
  const todayIds = useMemo(() => new Set(data?.jobs.todayIds ?? []), [data]);
  const jobs = data?.jobs.jobs ?? [];
  const run = data?.runs.runs[0];

  // If today's run added nothing (e.g. budget skip), open on the 30-day view instead of an empty tab.
  useEffect(() => {
    if (data && filters.tab === 'today' && todayIds.size === 0 && !new URLSearchParams(location.search).has('tab')) {
      setFilters((f) => ({ ...f, tab: 'all' }));
    }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const tabPool = useMemo(
    () => applyFilters(jobs, { ...filters, q: '', minFit: 0, types: [], regions: [], modes: [], postedDays: 0, easyOnly: false, salaryOnly: false }, { todayIds, seen, tracker }),
    [jobs, filters, todayIds, seen, tracker],
  );
  const results = useMemo(() => applyFilters(jobs, filters, { todayIds, seen, tracker }), [jobs, filters, todayIds, seen, tracker]);
  const visible = results.slice(0, limit);

  const newCount = seen ? jobs.filter((j) => !seen.has(j.id)).length : 0;
  const todayJobs = jobs.filter((j) => todayIds.has(j.id));
  const strong = todayJobs.filter((j) => j.fit.score >= 75).length;
  const productShare = todayJobs.length ? Math.round((todayJobs.filter((j) => j.companyType === 'product').length / todayJobs.length) * 100) : 0;
  const activeApps = Object.values(tracker).filter((e) => e.status === 'applied' || e.status === 'interviewing').length;

  const setTab = (tab: Tab) => setFilters((f) => ({ ...f, tab }));
  const toggleExpand = useCallback(
    (id: string) =>
      setExpanded((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    [],
  );

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) {
        if (e.key === 'Escape') el.blur();
        return;
      }
      if (filters.tab === 'pipeline') return;
      const job = visible[focus];
      const go = (i: number) => {
        const next = Math.max(0, Math.min(visible.length - 1, i));
        setFocus(next);
        cardRefs.current[next]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'j') go(focus + 1);
      else if (e.key === 'k') go(focus - 1);
      else if (!job) return;
      else if (e.key === 'Enter') toggleExpand(job.id);
      else if (e.key === 's') setStatus(job, tracker[job.id]?.status === 'saved' ? null : 'saved');
      else if (e.key === 'a') setStatus(job, tracker[job.id]?.status === 'applied' ? null : 'applied');
      else if (e.key === 'x') setStatus(job, tracker[job.id]?.status === 'hidden' ? null : 'hidden');
      else if (e.key === 'o') window.open(job.applyUrl, '_blank', 'noopener');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, focus, filters.tab, tracker, setStatus, toggleExpand]);

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'today', label: 'Today', count: todayIds.size },
    { id: 'new', label: 'New since last visit', count: newCount },
    { id: 'all', label: 'Last 30 days', count: jobs.length },
    { id: 'pipeline', label: 'My pipeline', count: Object.values(tracker).filter((e) => PIPELINE.includes(e.status)).length },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <header className="flex flex-wrap items-center gap-4 py-6">
        <div className="mr-auto">
          <h1 className="text-2xl font-bold tracking-tight">AI Job Hunter</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Backend · Full-stack · AI roles in Bengaluru, Hyderabad, Chennai, Kochi, Coimbatore and remote. Updated daily at 7:00 AM IST.
          </p>
        </div>
        <div className="text-right text-sm text-slate-600 dark:text-slate-400" title={istString(data?.jobs.generatedAt)}>
          Updated <strong className="text-slate-900 dark:text-slate-100">{relativeTime(data?.jobs.generatedAt)}</strong>
          {run?.llmModel && <div className="text-xs">ranked by {run.llmModel.replace('gemini:', '')}</div>}
        </div>
        <button
          type="button"
          onClick={() => setDark(!dark)}
          aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
          className="rounded-lg p-2 text-lg hover:bg-slate-200 dark:hover:bg-slate-800"
        >
          {dark ? '☀️' : '🌙'}
        </button>
      </header>

      {error && (
        <div role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-800 ring-1 ring-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:ring-rose-900">
          Could not load job data ({error}). If this is a fresh setup, run the daily workflow once from the Actions tab.
        </div>
      )}

      {data && (
        <div className="space-y-4">
          <RunBanner run={run} />

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Jobs today" value={todayIds.size} />
            <Stat label="New since last visit" value={newCount} />
            <Stat label="Strong fits today (75+)" value={strong} />
            <Stat label="Product companies today" value={`${productShare}%`} />
            <Stat label="Applied / interviewing" value={activeApps} hint="From your pipeline in this browser" />
          </div>

          <nav aria-label="Views" className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-current={filters.tab === t.id ? 'page' : undefined}
                className={cx(
                  '-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
                  filters.tab === t.id
                    ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                    : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100',
                )}
              >
                {t.label}
                {t.count !== undefined && <span className="ml-1.5 rounded-full bg-slate-200 px-1.5 text-xs tabular-nums dark:bg-slate-800">{t.count}</span>}
              </button>
            ))}
          </nav>

          {filters.tab === 'pipeline' ? (
            <Pipeline tracker={tracker} onMove={moveEntry} onNote={setNote} onRemove={removeEntry} onExport={exportJson} onImport={importJson} />
          ) : (
            <>
              <FilterBar ref={searchRef} filters={filters} onChange={setFilters} pool={tabPool} resultCount={results.length} />
              {results.length === 0 ? (
                <div className="rounded-xl bg-white p-10 text-center text-sm text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-800">
                  {filters.tab === 'new' ? 'Nothing new since your last visit.' : 'No jobs match these filters.'}{' '}
                  {filters.tab !== 'all' && (
                    <button type="button" onClick={() => setTab('all')} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">
                      See the last 30 days
                    </button>
                  )}
                </div>
              ) : (
                <ol className="space-y-3">
                  {visible.map((job, i) => (
                    <li key={job.id}>
                      <JobCard
                        ref={(el) => {
                          cardRefs.current[i] = el;
                        }}
                        job={job}
                        status={tracker[job.id]?.status}
                        isNew={!!seen && !seen.has(job.id)}
                        focused={i === focus}
                        expanded={expanded.has(job.id)}
                        onToggleExpand={() => toggleExpand(job.id)}
                        onStatus={(s) => setStatus(job, s)}
                        onFocus={() => setFocus(i)}
                      />
                    </li>
                  ))}
                </ol>
              )}
              {results.length > limit && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setLimit((l) => l + PAGE)}
                    className="rounded-lg bg-white px-4 py-2 text-sm font-medium ring-1 ring-slate-300 hover:bg-slate-50 dark:bg-slate-900 dark:ring-slate-700"
                  >
                    Show more ({results.length - limit} left)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {!data && !error && <p className="py-20 text-center text-sm text-slate-500">Loading jobs…</p>}

      <footer className="mt-12 space-y-1 border-t border-slate-200 pt-6 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <p>
          <strong>Resume-Fit</strong> is a skills-fit estimate (0–100) from Gemini, or from rules when marked “rules”. It is <strong>not</strong> a
          probability of getting hired. ✓ = your skills the job needs · ↗ = stretch skills to brush up.
        </p>
        <p>
          Company tags: <strong>Product</strong> = builds its own product · <strong>Service</strong> = IT services/consulting ·{' '}
          <strong>Staffing</strong> = recruiter or agency. Tags come from a name list plus LinkedIn industry and can be wrong.
        </p>
        <p>Source: public LinkedIn job search via Apify. Your pipeline and “seen” markers stay in this browser.</p>
      </footer>
    </div>
  );
}
