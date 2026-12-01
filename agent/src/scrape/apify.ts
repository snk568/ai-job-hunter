import { ApifyClient } from 'apify-client';
import { agentConfig, type Profile } from '../config.js';
import type { Search } from './searches.js';
import type { RawJob } from './types.js';

export function buildActorInput(profile: Profile, searches: Search[]) {
  return {
    startUrls: searches.map((s) => ({ url: s.url })),
    maxItems: agentConfig.maxItemsPerDay,
    saveOnlyUniqueItems: true,
    enrichCompanyData: agentConfig.enrichCompanyData,
    // Title filters run before the job page is fetched, so filtered jobs are not billed.
    jobTitleInclude: profile.titleIncludeTerms,
    jobTitleExclude: profile.titleExcludeTerms,
    resumeKeywords: profile.skills.map((s) => ({ keyword: s.keyword, aliases: s.aliases })),
  };
}

export async function scrapeJobs(token: string, profile: Profile, searches: Search[]): Promise<RawJob[]> {
  const client = new ApifyClient({ token });
  const input = buildActorInput(profile, searches);
  console.log(`[apify] starting ${agentConfig.actorId}: ${searches.length} searches, maxItems=${input.maxItems}`);

  const run = await client.actor(agentConfig.actorId).call(input, {
    maxTotalChargeUsd: agentConfig.maxChargePerRunUsd,
    waitSecs: 1800,
  });
  console.log(`[apify] run ${run.id} finished: ${run.status}`);
  if (run.status !== 'SUCCEEDED') {
    throw new Error(`Apify run ${run.id} ended with status ${run.status}`);
  }

  const { items } = await client.dataset(run.defaultDatasetId).listItems({ clean: true });
  return items as RawJob[];
}
