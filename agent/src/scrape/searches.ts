import { agentConfig, type Profile } from '../config.js';

export interface Search {
  url: string;
  title: string;
  /** Profile location key or remote key this search targets. */
  region: string;
}

const LINKEDIN_SEARCH = 'https://www.linkedin.com/jobs/search/';

/**
 * Build one public LinkedIn search URL per (title × location).
 * URL-based searches let each search carry its own filters (remote-only for the remote ones),
 * so everything fits in a single actor run (one start fee).
 */
export function buildSearches(profile: Profile, day: string): Search[] {
  const exp = profile.seniority
    .map((s) => agentConfig.experienceCodes[s])
    .filter(Boolean)
    .join(',');

  const make = (title: string, location: string, region: string, remoteOnly: boolean): Search => {
    const params = new URLSearchParams({ keywords: title, location, f_TPR: agentConfig.publishedWithin });
    if (exp) params.set('f_E', exp);
    if (remoteOnly) params.set('f_WT', '2');
    return { url: `${LINKEDIN_SEARCH}?${params.toString()}`, title, region };
  };

  const searches: Search[] = [];
  for (const title of profile.targetTitles) {
    for (const loc of profile.locations) searches.push(make(title, loc.query, loc.key, false));
    for (const rem of profile.remote) searches.push(make(title, rem.query, rem.key, true));
  }
  return rotate(searches, day);
}

/**
 * The run stops at maxItems, so searches early in the list fill up first.
 * Rotating the start point by date gives every title/location a turn at the front.
 */
export function rotate<T>(items: T[], day: string): T[] {
  if (items.length === 0) return items;
  const dayNumber = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  // Step by a prime so consecutive days do not start on neighbouring searches.
  const offset = (dayNumber * 7) % items.length;
  return [...items.slice(offset), ...items.slice(0, offset)];
}
