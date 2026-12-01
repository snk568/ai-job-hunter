import type { CompanyType, Job, WorkAuth, WorkMode } from '../../../shared/types';

export const REGION_LABELS: Record<string, string> = {
  bengaluru: 'Bengaluru',
  hyderabad: 'Hyderabad',
  chennai: 'Chennai',
  kochi: 'Kochi',
  coimbatore: 'Coimbatore',
  'remote-india': 'Remote · India',
  'remote-worldwide': 'Remote · Worldwide',
  other: 'Other (on-site/hybrid elsewhere)',
};

export const COMPANY_TYPE: Record<CompanyType, { label: string; tone: string }> = {
  product: { label: 'Product', tone: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-400/30' },
  service: { label: 'Service', tone: 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-400/30' },
  staffing: { label: 'Staffing', tone: 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-400/30' },
};

export const WORK_MODE: Record<WorkMode, string> = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site', unknown: 'Mode n/a' };

export const WORK_AUTH: Record<Exclude<WorkAuth, 'n/a'>, { label: string; tone: string; hint: string }> = {
  open: { label: 'Open to India', tone: 'text-emerald-700 dark:text-emerald-300', hint: 'Posting says it hires globally or in India.' },
  restricted: { label: 'Country-restricted', tone: 'text-rose-700 dark:text-rose-300', hint: 'Posting limits candidates to another country or rules out sponsorship.' },
  'not-stated': { label: 'Eligibility not stated', tone: 'text-amber-700 dark:text-amber-300', hint: 'Check where they can hire before applying.' },
};

export function fitTier(score: number) {
  if (score >= 75) return { label: 'Strong fit', bar: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-300' };
  if (score >= 60) return { label: 'Good fit', bar: 'bg-indigo-500', text: 'text-indigo-700 dark:text-indigo-300' };
  if (score >= 40) return { label: 'Partial fit', bar: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-300' };
  return { label: 'Weak fit', bar: 'bg-slate-400', text: 'text-slate-600 dark:text-slate-400' };
}

export function competition(job: Job) {
  if (job.applicants === undefined) return null;
  if (job.applicants < 25) return { label: `${job.applicantsText ?? job.applicants}`, tone: 'text-emerald-700 dark:text-emerald-300', level: 'Low competition' };
  if (job.applicants < 100) return { label: `${job.applicantsText ?? job.applicants}`, tone: 'text-amber-700 dark:text-amber-300', level: 'Medium competition' };
  return { label: `${job.applicantsText ?? job.applicants}`, tone: 'text-rose-700 dark:text-rose-300', level: 'High competition' };
}

export function relativeDays(iso: string | undefined): string {
  if (!iso) return '';
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return '1 day ago';
  if (days < 30) return `${days} days ago`;
  return `${Math.floor(days / 30)} mo ago`;
}

export function relativeTime(iso: string | undefined): string {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export const istString = (iso: string | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST'
    : '';
