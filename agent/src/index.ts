import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { JobsFile, RunInfo, RunStatus } from '../../shared/types.js';
import { getApifyUsage, canScrape, type ApifyUsage } from './budget.js';
import { agentConfig, DATA_DIR, loadCompanyLists, loadProfile, ROOT } from './config.js';
import { detectRegion, impliedWorkMode, isExcludedTitle, normalizeJob, yearsFromText, type DraftJob } from './normalize.js';
import { heuristicFit, isTooSenior } from './rank/heuristic.js';
import type { Profile } from './config.js';
import { createProvider, rankJobs } from './rank/index.js';
import { scrapeJobs } from './scrape/apify.js';
import { buildSearches } from './scrape/searches.js';
import type { RawJob } from './scrape/types.js';
import { istDay, shiftDay, Store } from './store.js';

interface Args {
  fixture: boolean;
  /** Skip Apify; only re-rank stored jobs that missed AI scoring. */
  noScrape: boolean;
  /** Exit without doing anything if today's (IST) scrape already succeeded. Used by the backup schedule. */
  skipIfDone: boolean;
  dataDir: string;
}

function parseArgs(argv: string[]): Args {
  const dataIdx = argv.indexOf('--data-dir');
  return {
    fixture: argv.includes('--fixture'),
    noScrape: argv.includes('--no-scrape'),
    skipIfDone: argv.includes('--skip-if-done'),
    dataDir: dataIdx >= 0 && argv[dataIdx + 1] ? path.resolve(argv[dataIdx + 1]!) : DATA_DIR,
  };
}

function refreshStored(file: JobsFile, profile: Profile, store: Store): { file: JobsFile; removed: number } {
  const jobs = file.jobs.map((j) => {
    const region = detectRegion({ location: j.location, jobTitle: j.title }, j.workMode, profile);
    const workMode = impliedWorkMode(region, j.workMode);
    const description = store.loadDescription(j.descDay, j.id) || j.snippet;
    const moved = { ...j, region, workMode, yearsRequired: j.yearsRequired ?? yearsFromText(description) };
    if (j.fit.source !== 'heuristic') return moved;
    const draft: DraftJob = { ...moved, description, matchedKeywords: j.fit.matched };
    return { ...moved, fit: heuristicFit(draft, profile) };
  });
  // Drop stored jobs above the experience limit (e.g. after the limit was introduced or lowered).
  const kept = jobs.filter((j) => !isTooSenior(j, profile));
  const keptIds = new Set(kept.map((j) => j.id));
  return {
    file: { ...file, jobs: kept.sort((a, b) => b.fit.score - a.fit.score), todayIds: file.todayIds.filter((id) => keptIds.has(id)) },
    removed: jobs.length - kept.length,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const profile = loadProfile();
  const lists = loadCompanyLists();
  const store = new Store(args.dataDir);
  const now = new Date();
  const day = istDay(now);
  if (args.skipIfDone && store.scrapedOn(day)) {
    console.log(`[agent] today's (${day} IST) scrape already succeeded; backup run has nothing to do.`);
    return;
  }
  const notes: string[] = [];
  let status: RunStatus = 'ok';
  let usage: ApifyUsage | null = null;
  let raw: RawJob[] = [];

  if (args.fixture) {
    status = 'fixture';
    raw = JSON.parse(readFileSync(path.join(ROOT, 'agent/test/fixtures/apify-sample.json'), 'utf8')) as RawJob[];
    notes.push('Sample data (fixture run): not real postings.');
  } else if (args.noScrape) {
    notes.push('Re-rank only run: no new scraping.');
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

  const usable = raw
    .filter((r) => r.dynamicFilterMatch !== false)
    .map((r) => normalizeJob(r, profile, lists, day))
    .filter((d): d is DraftJob => d !== null)
    .filter((d) => !isExcludedTitle(d.title, profile.titleExcludeTerms));
  const drafts = usable.filter((d) => !isTooSenior(d, profile));
  const tooSenior = usable.length - drafts.length;
  if (tooSenior) notes.push(`Hid ${tooSenior} job(s) asking for more than ${profile.maxYearsRequired} years of experience (or Senior titles with no years stated).`);

  // Re-apply the current location, experience and rule-scoring logic to stored jobs, so fixes reach old data too.
  const { file: existing, removed } = refreshStored(store.loadJobs(), profile, store);
  if (removed) notes.push(`Removed ${removed} stored job(s) above the ${profile.maxYearsRequired}-year experience limit.`);
  const { fresh, reseen } = store.splitNew(drafts, existing);
  console.log(`[agent] scraped=${raw.length} usable=${usable.length} too-senior=${tooSenior} new=${fresh.length} seen-before=${reseen.length}`);

  const provider = args.fixture ? null : createProvider();
  const ranked = await rankJobs(fresh, profile, provider);
  notes.push(...ranked.notes);

  let saved = raw.length || status === 'fixture'
    ? store.save(existing, fresh, ranked.fits, reseen, day, now.toISOString())
    : store.saveUnchanged(existing, now.toISOString(), args.noScrape);

  // Catch-up: spend any unused daily LLM quota on recent jobs that only got rule-based scores
  // (e.g. because the LLM was down on an earlier run). Costs no Apify credit.
  const spare = agentConfig.llm.maxJobsPerDay - ranked.llmRanked;
  let caughtUp = 0;
  if (provider && spare > 0) {
    const since = shiftDay(day, -2);
    const pending = saved.jobs
      .filter((j) => j.fit.source === 'heuristic' && j.lastSeen >= since)
      .slice(0, spare)
      .map((j): DraftJob => ({ ...j, description: store.loadDescription(j.descDay, j.id) || j.snippet, matchedKeywords: j.fit.matched }));
    if (pending.length) {
      console.log(`[agent] catch-up: re-ranking ${pending.length} stored jobs with ${provider.name}`);
      const re = await rankJobs(pending, profile, provider);
      notes.push(...re.notes);
      saved = store.updateFits(saved, re.fits);
      caughtUp = re.llmRanked;
      if (caughtUp) notes.push(`AI re-ranked ${caughtUp} earlier job(s) that had rule-based scores.`);
    }
  }

  const run: RunInfo = {
    at: now.toISOString(),
    status,
    scraped: raw.length,
    newJobs: fresh.filter((f) => saved.todayIds.includes(f.id)).length,
    llmRanked: ranked.llmRanked + caughtUp,
    heuristicRanked: ranked.heuristicRanked,
    llmModel: ranked.llmRanked + caughtUp > 0 ? provider?.name : undefined,
    apifyMonthUsageUsd: usage?.monthUsageUsd,
    apifyMonthLimitUsd: usage?.monthLimitUsd,
    notes,
  };
  store.appendRun(run);
  console.log(`[agent] done: status=${status} stored=${saved.jobs.length} today=${saved.todayIds.length} llm=${run.llmRanked}`);
  for (const n of notes) console.log(`[agent] note: ${n}`);
  // A failed scrape still writes a run record (so the dashboard shows it) but fails the workflow so GitHub emails you.
  if (status === 'scrape-failed') process.exitCode = 1;
}

main().catch((err) => {
  console.error('[agent] fatal:', err);
  process.exit(1);
});
