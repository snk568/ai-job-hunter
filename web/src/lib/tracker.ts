import { useCallback, useEffect, useState } from 'react';
import type { Job } from '../../../shared/types';

export type TrackStatus = 'saved' | 'applied' | 'interviewing' | 'offer' | 'rejected' | 'hidden';

export const STATUS_META: Record<TrackStatus, { label: string; tone: string }> = {
  saved: { label: 'Saved', tone: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200' },
  applied: { label: 'Applied', tone: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200' },
  interviewing: { label: 'Interviewing', tone: 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200' },
  offer: { label: 'Offer', tone: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200' },
  rejected: { label: 'Rejected', tone: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200' },
  hidden: { label: 'Not interested', tone: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
};
export const PIPELINE: TrackStatus[] = ['saved', 'applied', 'interviewing', 'offer', 'rejected'];

export interface TrackEntry {
  status: TrackStatus;
  updatedAt: string;
  history: { status: TrackStatus; at: string }[];
  note?: string;
  /** Snapshot so the pipeline survives after the job ages out of the 30-day window. */
  job: Pick<Job, 'id' | 'title' | 'company' | 'applyUrl' | 'jobUrl' | 'location' | 'companyType'> & { score: number };
}
export type Tracker = Record<string, TrackEntry>;

const KEY = 'ajh:tracker:v1';
const read = (): Tracker => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Tracker;
  } catch {
    return {};
  }
};

/** Job pipeline stored in this browser (no backend, no cost). Export/import moves it between devices. */
export function useTracker() {
  const [tracker, setTracker] = useState<Tracker>(read);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(tracker));
  }, [tracker]);

  // Keep several open tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => e.key === KEY && setTracker(read());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setStatus = useCallback((job: Job, status: TrackStatus | null) => {
    setTracker((t) => {
      const next = { ...t };
      if (status === null) {
        delete next[job.id];
        return next;
      }
      const now = new Date().toISOString();
      const prev = t[job.id];
      next[job.id] = {
        status,
        updatedAt: now,
        note: prev?.note,
        history: [...(prev?.history ?? []), { status, at: now }],
        job: {
          id: job.id,
          title: job.title,
          company: job.company,
          applyUrl: job.applyUrl,
          jobUrl: job.jobUrl,
          location: job.location,
          companyType: job.companyType,
          score: job.fit.score,
        },
      };
      return next;
    });
  }, []);

  const moveEntry = useCallback((id: string, status: TrackStatus) => {
    setTracker((t) => {
      const prev = t[id];
      if (!prev) return t;
      const now = new Date().toISOString();
      return { ...t, [id]: { ...prev, status, updatedAt: now, history: [...prev.history, { status, at: now }] } };
    });
  }, []);

  const setNote = useCallback((id: string, note: string) => {
    setTracker((t) => (t[id] ? { ...t, [id]: { ...t[id]!, note } } : t));
  }, []);

  const removeEntry = useCallback((id: string) => {
    setTracker((t) => {
      const next = { ...t };
      delete next[id];
      return next;
    });
  }, []);

  const exportJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(tracker, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `job-pipeline-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }, [tracker]);

  const importJson = useCallback(async (file: File) => {
    const incoming = JSON.parse(await file.text()) as Tracker;
    if (typeof incoming !== 'object' || incoming === null) throw new Error('Not a pipeline file');
    // Merge: newer update wins per job.
    setTracker((t) => {
      const next = { ...t };
      for (const [id, e] of Object.entries(incoming)) {
        if (!e?.status || !e.job) continue;
        if (!next[id] || next[id]!.updatedAt < e.updatedAt) next[id] = e;
      }
      return next;
    });
  }, []);

  return { tracker, setStatus, moveEntry, setNote, removeEntry, exportJson, importJson };
}

/** IDs present on the previous visit, so the dashboard can mark what is new since then. */
// Taken once per page load (module scope, so React StrictMode's double effects can't overwrite it).
let seenAtLoad: Set<string> | null = null;

export function useSeenSnapshot(currentIds: string[] | null): Set<string> | null {
  const [snapshot, setSnapshot] = useState<Set<string> | null>(seenAtLoad);
  useEffect(() => {
    if (!currentIds) return;
    const KEY_SEEN = 'ajh:seen:v1';
    if (!seenAtLoad) {
      let prev: string[] = [];
      try {
        prev = JSON.parse(localStorage.getItem(KEY_SEEN) ?? '[]') as string[];
      } catch {
        /* ignore */
      }
      seenAtLoad = new Set(prev);
      const merged = [...new Set([...currentIds, ...prev])].slice(0, 8000);
      localStorage.setItem(KEY_SEEN, JSON.stringify(merged));
    }
    setSnapshot(seenAtLoad);
  }, [currentIds]);
  return snapshot;
}
