import { forwardRef, useState } from 'react';
import type { Job } from '../../../shared/types';
import { loadDescription } from '../lib/data';
import { COMPANY_TYPE, competition, fitTier, REGION_LABELS, relativeDays, WORK_AUTH, WORK_MODE } from '../lib/format';
import { STATUS_META, type TrackStatus } from '../lib/tracker';
import { Badge, Button, cx } from './ui';

interface Props {
  job: Job;
  status?: TrackStatus;
  isNew: boolean;
  focused: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onStatus: (s: TrackStatus | null) => void;
  onFocus: () => void;
}

function Logo({ job }: { job: Job }) {
  const [broken, setBroken] = useState(false);
  if (job.companyLogo && !broken) {
    return <img src={job.companyLogo} alt="" onError={() => setBroken(true)} className="hidden size-11 shrink-0 sm:block rounded-lg bg-white object-contain ring-1 ring-slate-200 dark:ring-slate-700" />;
  }
  return (
    <div aria-hidden className="hidden size-11 shrink-0 sm:grid place-items-center rounded-lg bg-slate-100 text-lg font-semibold text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
      {job.company.charAt(0).toUpperCase()}
    </div>
  );
}

function FitMeter({ job }: { job: Job }) {
  const tier = fitTier(job.fit.score);
  return (
    <div className="hidden w-28 shrink-0 text-right sm:block" title={`Resume-Fit ${job.fit.score}/100: skills-fit estimate (${job.fit.source === 'llm' ? 'AI-scored' : 'rule-scored'}), not a hiring probability.`}>
      <div className="flex items-baseline justify-end gap-1">
        <span className={cx('text-2xl font-bold tabular-nums', tier.text)}>{job.fit.score}</span>
        <span className="text-xs text-slate-500 dark:text-slate-400">/100</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.fit.score} aria-label="Resume fit">
        <div className={cx('h-full rounded-full', tier.bar)} style={{ width: `${job.fit.score}%` }} />
      </div>
      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {tier.label}
        {job.fit.source === 'heuristic' && <span title="Scored by rules, not AI"> · rules</span>}
      </div>
    </div>
  );
}

export const JobCard = forwardRef<HTMLElement, Props>(function JobCard({ job, status, isNew, focused, expanded, onToggleExpand, onStatus, onFocus }, ref) {
  const [desc, setDesc] = useState<string | null>(null);
  const comp = competition(job);
  const auth = job.fit.workAuth !== 'n/a' ? WORK_AUTH[job.fit.workAuth] : null;

  const toggle = () => {
    if (!expanded && desc === null) loadDescription(job.descDay, job.id).then((d) => setDesc(d || job.snippet));
    onToggleExpand();
  };
  const set = (s: TrackStatus) => onStatus(status === s ? null : s);

  return (
    <article
      ref={ref}
      tabIndex={-1}
      onFocus={onFocus}
      onClick={onFocus}
      aria-label={`${job.title} at ${job.company}`}
      className={cx(
        'rounded-xl bg-white p-4 shadow-sm ring-1 transition-shadow sm:p-5 dark:bg-slate-900',
        focused ? 'ring-2 ring-indigo-500' : 'ring-slate-200 dark:ring-slate-800',
        status === 'hidden' && 'opacity-60',
      )}
    >
      <div className="flex gap-4">
        <Logo job={job} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold leading-snug">
              <a href={job.jobUrl} target="_blank" rel="noreferrer" className="hover:text-indigo-600 hover:underline dark:hover:text-indigo-400">
                {job.title}
              </a>
            </h3>
            <span className={cx('rounded-md px-1.5 py-0.5 text-xs font-bold tabular-nums ring-1 ring-inset ring-current/30 sm:hidden', fitTier(job.fit.score).text)} title="Resume-Fit (skills-fit estimate)">
              Fit {job.fit.score}
            </span>
            {isNew && <Badge className="bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-950 dark:text-indigo-300 dark:ring-indigo-400/30">New</Badge>}
            {status && <span className={cx('rounded-md px-1.5 py-0.5 text-xs font-medium', STATUS_META[status].tone)}>{STATUS_META[status].label}</span>}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
            <span className="font-medium text-slate-800 dark:text-slate-200">{job.company}</span>
            <Badge className={COMPANY_TYPE[job.companyType].tone} title={job.companyIndustry}>
              {COMPANY_TYPE[job.companyType].label}
            </Badge>
            {job.companySize && <span className="text-xs">{job.companySize}</span>}
          </div>
          <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
            <div title={job.location}>
              <dt className="sr-only">Location</dt>
              <dd>📍 {job.region === 'other' ? job.location : REGION_LABELS[job.region] ?? job.location}</dd>
            </div>
            <div>
              <dt className="sr-only">Work mode</dt>
              <dd>{WORK_MODE[job.workMode]}</dd>
            </div>
            {job.seniority && (
              <div>
                <dt className="sr-only">Seniority</dt>
                <dd>{job.seniority}</dd>
              </div>
            )}
            {job.yearsRequired && (
              <div>
                <dt className="sr-only">Experience asked</dt>
                <dd>{job.yearsRequired} yrs</dd>
              </div>
            )}
            {job.contractType && job.contractType !== 'Full-time' && (
              <div>
                <dt className="sr-only">Employment type</dt>
                <dd className="font-medium text-amber-700 dark:text-amber-300">{job.contractType}</dd>
              </div>
            )}
            {job.salary && (
              <div>
                <dt className="sr-only">Salary</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">{job.salary}</dd>
              </div>
            )}
            <div>
              <dt className="sr-only">Posted</dt>
              <dd>{relativeDays(job.postedAt ?? job.firstSeen)}</dd>
            </div>
            {comp && (
              <div title={comp.level}>
                <dt className="sr-only">Applicants</dt>
                <dd className={comp.tone}>{comp.label}</dd>
              </div>
            )}
            {auth && (
              <div title={auth.hint}>
                <dt className="sr-only">Work authorization</dt>
                <dd className={cx('font-medium', auth.tone)}>{auth.label}</dd>
              </div>
            )}
          </dl>
        </div>
        <FitMeter job={job} />
      </div>

      <div className="mt-3 space-y-1.5 text-sm sm:pl-15">
        <p>
          <span className="font-medium text-emerald-700 dark:text-emerald-400">Why it fits: </span>
          {job.fit.why}
        </p>
        <p>
          <span className="font-medium text-amber-700 dark:text-amber-400">Watch out: </span>
          {job.fit.watchOut}
        </p>
        {(job.fit.matched.length > 0 || job.fit.stretch.length > 0) && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {job.fit.matched.map((s) => (
              <span key={`m-${s}`} className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                ✓ {s}
              </span>
            ))}
            {job.fit.stretch.map((s) => (
              <span key={`s-${s}`} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                ↗ {s}
              </span>
            ))}
          </div>
        )}
      </div>

      {expanded && (
        <div className="mt-3 max-h-96 overflow-y-auto whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-700 sm:ml-15 dark:bg-slate-950 dark:text-slate-300">
          {desc ?? 'Loading description…'}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 sm:pl-15">
        <a
          href={job.applyUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          {job.applyType === 'easy' ? 'Easy Apply on LinkedIn' : job.applyType === 'external' ? 'Apply on company site' : 'Apply'} ↗
        </a>
        <Button onClick={() => set('saved')} pressed={status === 'saved'} title="Save (s)">
          {status === 'saved' ? '★ Saved' : '☆ Save'}
        </Button>
        <Button onClick={() => set('applied')} pressed={status === 'applied'} title="Mark applied (a)">
          {status === 'applied' ? '✓ Applied' : 'Mark applied'}
        </Button>
        <Button variant="ghost" onClick={toggle} title="Show description (Enter)">
          {expanded ? 'Hide details' : 'Details'}
        </Button>
        <Button variant="ghost" onClick={() => set('hidden')} title="Not interested (x)">
          {status === 'hidden' ? 'Undo hide' : 'Not interested'}
        </Button>
      </div>
    </article>
  );
});
