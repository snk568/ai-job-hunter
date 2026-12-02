import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SCHEMA_VERSION, type DescFile, type Fit, type Job, type JobsFile, type RunInfo, type RunsFile } from '../../shared/types.js';
import { agentConfig } from './config.js';
import type { DraftJob } from './normalize.js';

const readJson = <T>(file: string, fallback: T): T => {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : fallback;
  } catch {
    console.warn(`[store] ${file} unreadable, starting fresh`);
    return fallback;
  }
};
const writeJson = (file: string, data: unknown) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
};

export class Store {
  private readonly jobsPath: string;
  private readonly runsPath: string;
  private readonly descDir: string;

  constructor(private readonly dir: string) {
    this.jobsPath = path.join(dir, 'jobs.json');
    this.runsPath = path.join(dir, 'runs.json');
    this.descDir = path.join(dir, 'desc');
  }

  loadJobs(): JobsFile {
    return readJson<JobsFile>(this.jobsPath, { schemaVersion: SCHEMA_VERSION, generatedAt: '', todayIds: [], jobs: [] });
  }

  /** Split today's scrape into jobs never seen before (need ranking) and ones already stored. */
  splitNew(drafts: DraftJob[], existing: JobsFile): { fresh: DraftJob[]; reseen: DraftJob[] } {
    const known = new Set(existing.jobs.map((j) => j.id));
    const seen = new Set<string>();
    const fresh: DraftJob[] = [];
    const reseen: DraftJob[] = [];
    for (const d of drafts) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      (known.has(d.id) ? reseen : fresh).push(d);
    }
    return { fresh, reseen };
  }

  /** Merge, prune and write jobs.json + today's description file. Returns the stored file. */
  save(existing: JobsFile, fresh: DraftJob[], fits: Map<string, Fit>, reseen: DraftJob[], day: string, now: string): JobsFile {
    const byId = new Map(existing.jobs.map((j) => [j.id, j] as const));
    const todayIds: string[] = [];
    const descs: DescFile = readJson<DescFile>(path.join(this.descDir, `${day}.json`), {});

    for (const r of reseen) {
      const prev = byId.get(r.id);
      if (!prev) continue;
      byId.set(r.id, { ...prev, lastSeen: day, applicants: r.applicants ?? prev.applicants, applicantsText: r.applicantsText ?? prev.applicantsText });
      todayIds.push(r.id);
    }

    for (const d of fresh) {
      const fit = fits.get(d.id);
      if (!fit || fit.score < agentConfig.minStoreScore) continue;
      const { description, matchedKeywords: _m, ...rest } = d;
      byId.set(d.id, { ...rest, fit });
      descs[d.id] = description;
      todayIds.push(d.id);
    }

    const cutoff = shiftDay(day, -agentConfig.retentionDays);
    const jobs = [...byId.values()].filter((j) => j.lastSeen > cutoff).sort((a, b) => b.fit.score - a.fit.score);

    const file: JobsFile = { schemaVersion: SCHEMA_VERSION, generatedAt: now, todayIds, jobs };
    writeJson(this.jobsPath, file);
    if (Object.keys(descs).length) writeJson(path.join(this.descDir, `${day}.json`), descs);
    this.pruneDescriptions(jobs);
    return file;
  }

  /** Touch only generatedAt (used when scraping was skipped). */
  saveUnchanged(existing: JobsFile, now: string, keepToday = false): JobsFile {
    const file = { ...existing, schemaVersion: SCHEMA_VERSION, generatedAt: now, todayIds: keepToday ? existing.todayIds : [] };
    writeJson(this.jobsPath, file);
    return file;
  }

  /** Replace fits for jobs that were re-ranked by the LLM, and re-sort. */
  updateFits(file: JobsFile, fits: Map<string, Fit>): JobsFile {
    const jobs = file.jobs
      .map((j) => {
        const f = fits.get(j.id);
        return f && f.source === 'llm' ? { ...j, fit: f } : j;
      })
      .sort((a, b) => b.fit.score - a.fit.score);
    const next = { ...file, jobs };
    writeJson(this.jobsPath, next);
    return next;
  }

  loadDescription(day: string, id: string): string {
    return readJson<DescFile>(path.join(this.descDir, `${day}.json`), {})[id] ?? '';
  }

  private pruneDescriptions(jobs: Job[]) {
    if (!existsSync(this.descDir)) return;
    const liveDays = new Set(jobs.map((j) => j.descDay));
    for (const f of readdirSync(this.descDir)) {
      if (f.endsWith('.json') && !liveDays.has(f.replace('.json', ''))) rmSync(path.join(this.descDir, f));
    }
  }

  /** True if a run on this IST day actually scraped jobs. */
  scrapedOn(day: string): boolean {
    const file = readJson<RunsFile>(this.runsPath, { schemaVersion: SCHEMA_VERSION, runs: [] });
    return file.runs.some((r) => r.status === 'ok' && r.scraped > 0 && istDay(new Date(r.at)) === day);
  }

  appendRun(run: RunInfo) {
    const file = readJson<RunsFile>(this.runsPath, { schemaVersion: SCHEMA_VERSION, runs: [] });
    file.runs = [run, ...file.runs].slice(0, 60);
    file.schemaVersion = SCHEMA_VERSION;
    writeJson(this.runsPath, file);
  }
}

export function shiftDay(day: string, deltaDays: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/** Calendar day in India, since the run is scheduled for 7 AM IST. */
export function istDay(date = new Date()): string {
  return new Date(date.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}
