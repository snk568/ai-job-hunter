import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { RunInfo, RunStatus } from '../../shared/types.js';
import { getApifyUsage, canScrape, type ApifyUsage } from './budget.js';
import { agentConfig, DATA_DIR, loadCompanyLists, loadProfile, ROOT } from './config.js';
import { isExcludedTitle, normalizeJob, type DraftJob } from './normalize.js';
import { createProvider, rankJobs } from './rank/index.js';
import { scrapeJobs } from './scrape/apify.js';
import { buildSearches } from './scrape/searches.js';
import type { RawJob } from './scrape/types.js';
import { istDay, Store } from './store.js';

interface Args {
  fixture: boolean;
  dataDir: string;
}

function parseArgs(argv: string[]): Args {
  const dataIdx = argv.indexOf('--data-dir');
  return {
    fixture: argv.includes('--fixture'),
    dataDir: dataIdx >= 0 && argv[dataIdx + 1] ? path.resolve(argv[dataIdx + 1]!) : DATA_DIR,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const profile = loadProfile();
  const lists = loadCompanyLists();
  const store = new Store(args.dataDir);
  const now = new Date();
  const day = istDay(now);
  const notes: string[] = [];
  let status: RunStatus = 'ok';
  let usage: ApifyUsage | null = null;
  let raw: RawJob[] = [];

  if (args.fixture) {
    status = 'fixture';
    raw = JSON.parse(readFileSync(path.join(ROOT, 'agent/test/fixtures/apify-sample.json'), 'utf8')) as RawJob[];
    notes.push('Sample data (fixture run): not real postings.');
  } else {
    const token = process.env.APIFY_TOKEN;
    if (!token) throw new Error('APIFY_TOKEN is not set. Add it as a repository secret (or in .env for local runs).');
    usage = await getApifyUsage(token);
    if (usage) console.log(`[budget] Apify month-to-date: $${usage.monthUsageUsd.toFixed(2)}`);
    if (!canScrape(usage, agentConfig.apifyMonthlyBudgetUsd, agentConfig.maxChargePerRunUsd)) {
      status = 'budget-skip';
      notes.push(`Skipped scraping: Apify usage $${usage?.monthUsageUsd.toFixed(2)} is near the $${agentConfig.apifyMonthlyBudgetUsd} monthly budget.`);
    } else {
      try {
        raw = await scrapeJobs(token, profile, buildSearches(profile, day));
      } catch (err) {
        status = 'scrape-failed';
        notes.push(`Scrape failed: ${(err as Error).message.slice(0, 200)}`);
      }
    }
  }

  const drafts = raw
    .filter((r) => r.dynamicFilterMatch !== false)
    .map((r) => normalizeJob(r, profile, lists, day))
    .filter((d): d is DraftJob => d !== null)
    .filter((d) => !isExcludedTitle(d.title, profile.titleExcludeTerms));

  const existing = store.loadJobs();
  const { fresh, reseen } = store.splitNew(drafts, existing);
  console.log(`[agent] scraped=${raw.length} usable=${drafts.length} new=${fresh.length} seen-before=${reseen.length}`);

  const provider = args.fixture ? null : createProvider();
  const ranked = await rankJobs(fresh, profile, provider);
  notes.push(...ranked.notes);

  const saved = raw.length || status === 'fixture'
    ? store.save(existing, fresh, ranked.fits, reseen, day, now.toISOString())
    : store.saveUnchanged(existing, now.toISOString());

  const run: RunInfo = {
    at: now.toISOString(),
    status,
    scraped: raw.length,
    newJobs: fresh.filter((f) => saved.todayIds.includes(f.id)).length,
    llmRanked: ranked.llmRanked,
    heuristicRanked: ranked.heuristicRanked,
    llmModel: provider?.name,
    apifyMonthUsageUsd: usage?.monthUsageUsd,
    apifyMonthLimitUsd: usage?.monthLimitUsd,
    notes,
  };
  store.appendRun(run);
  console.log(`[agent] done: status=${status} stored=${saved.jobs.length} today=${saved.todayIds.length} llm=${ranked.llmRanked}`);
  for (const n of notes) console.log(`[agent] note: ${n}`);
  // A failed scrape still writes a run record (so the dashboard shows it) but fails the workflow so GitHub emails you.
  if (status === 'scrape-failed') process.exitCode = 1;
}

main().catch((err) => {
  console.error('[agent] fatal:', err);
  process.exit(1);
});
