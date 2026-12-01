import { useRef, useState } from 'react';
import { COMPANY_TYPE, relativeDays } from '../lib/format';
import { PIPELINE, STATUS_META, type Tracker, type TrackStatus } from '../lib/tracker';
import { Badge, Button, cx } from './ui';

interface Props {
  tracker: Tracker;
  onMove: (id: string, s: TrackStatus) => void;
  onNote: (id: string, note: string) => void;
  onRemove: (id: string) => void;
  onExport: () => void;
  onImport: (f: File) => Promise<void>;
}

/** Kanban of tracked applications. Drag a card between columns, or use the menu on each card. */
export function Pipeline({ tracker, onMove, onNote, onRemove, onExport, onImport }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState<TrackStatus | null>(null);
  const [error, setError] = useState('');
  const entries = Object.values(tracker);
  const hiddenCount = entries.filter((e) => e.status === 'hidden').length;

  return (
    <section aria-label="My pipeline" className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-slate-600 dark:text-slate-400">
          Saved in this browser only. Export to back it up or move it to another device.
          {hiddenCount > 0 && ` ${hiddenCount} job${hiddenCount > 1 ? 's' : ''} marked not interested.`}
        </p>
        <Button onClick={onExport}>Export JSON</Button>
        <Button onClick={() => fileRef.current?.click()}>Import JSON</Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              setError('');
              await onImport(file);
            } catch (err) {
              setError(`Import failed: ${(err as Error).message}`);
            }
            e.target.value = '';
          }}
        />
      </div>
      {error && <p className="text-sm text-rose-600">{error}</p>}

      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
        {PIPELINE.map((col) => {
          const items = entries.filter((e) => e.status === col).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          return (
            <div
              key={col}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(col);
              }}
              onDragLeave={() => setDragOver(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                const id = e.dataTransfer.getData('text/plain');
                if (id) onMove(id, col);
              }}
              className={cx(
                'flex min-h-40 flex-col gap-2 rounded-xl bg-slate-100 p-3 transition-colors dark:bg-slate-900/60',
                dragOver === col && 'bg-indigo-50 ring-2 ring-indigo-400 dark:bg-indigo-950/40',
              )}
            >
              <h3 className="flex items-center justify-between text-sm font-semibold">
                <span className={cx('rounded-md px-2 py-0.5', STATUS_META[col].tone)}>{STATUS_META[col].label}</span>
                <span className="tabular-nums text-slate-500">{items.length}</span>
              </h3>
              {items.length === 0 && <p className="py-6 text-center text-xs text-slate-500">Drag jobs here</p>}
              {items.map((e) => (
                <div
                  key={e.job.id}
                  draggable
                  onDragStart={(ev) => ev.dataTransfer.setData('text/plain', e.job.id)}
                  className="cursor-grab rounded-lg bg-white p-3 text-sm shadow-sm ring-1 ring-slate-200 active:cursor-grabbing dark:bg-slate-900 dark:ring-slate-800"
                >
                  <a href={e.job.jobUrl} target="_blank" rel="noreferrer" className="font-medium leading-snug hover:text-indigo-600 hover:underline">
                    {e.job.title}
                  </a>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                    <span>{e.job.company}</span>
                    <Badge className={COMPANY_TYPE[e.job.companyType].tone}>{COMPANY_TYPE[e.job.companyType].label}</Badge>
                    <span className="tabular-nums">Fit {e.job.score}</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500">updated {relativeDays(e.updatedAt)}</div>
                  <textarea
                    defaultValue={e.note}
                    onBlur={(ev) => onNote(e.job.id, ev.target.value)}
                    placeholder="Notes (referral, recruiter, next step…)"
                    rows={2}
                    className="mt-2 w-full resize-y rounded-md border-0 bg-slate-50 p-2 text-xs ring-1 ring-inset ring-slate-200 focus:ring-indigo-500 dark:bg-slate-950 dark:ring-slate-800"
                  />
                  <div className="mt-2 flex items-center gap-2">
                    <label className="sr-only" htmlFor={`mv-${e.job.id}`}>
                      Move to
                    </label>
                    <select
                      id={`mv-${e.job.id}`}
                      value={e.status}
                      onChange={(ev) => onMove(e.job.id, ev.target.value as TrackStatus)}
                      className="flex-1 rounded-md border-0 bg-slate-50 py-1 text-xs ring-1 ring-inset ring-slate-200 dark:bg-slate-950 dark:ring-slate-800"
                    >
                      {PIPELINE.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_META[s].label}
                        </option>
                      ))}
                    </select>
                    <button type="button" onClick={() => onRemove(e.job.id)} className="text-xs text-slate-500 hover:text-rose-600">
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}
