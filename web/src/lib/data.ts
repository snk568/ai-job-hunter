import type { DescFile, JobsFile, RunsFile } from '../../../shared/types';

const base = './data';

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function loadData(): Promise<{ jobs: JobsFile; runs: RunsFile }> {
  const [jobs, runs] = await Promise.all([
    getJson<JobsFile>(`${base}/jobs.json`),
    getJson<RunsFile>(`${base}/runs.json`).catch(() => ({ schemaVersion: 1, runs: [] }) as RunsFile),
  ]);
  return { jobs, runs };
}

const descCache = new Map<string, Promise<DescFile>>();

/** Full descriptions are stored one file per day and only fetched when a card is expanded. */
export function loadDescription(day: string, id: string): Promise<string> {
  if (!descCache.has(day)) descCache.set(day, getJson<DescFile>(`${base}/desc/${day}.json`).catch(() => ({})));
  return descCache.get(day)!.then((d) => d[id] ?? '');
}
