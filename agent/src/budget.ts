export interface ApifyUsage {
  monthUsageUsd: number;
  monthLimitUsd?: number;
}

/** Reads month-to-date Apify spend so the agent can stop before going past the free credit. */
export async function getApifyUsage(token: string): Promise<ApifyUsage | null> {
  try {
    const res = await fetch('https://api.apify.com/v2/users/me/limits', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      console.warn(`[budget] could not read Apify limits: HTTP ${res.status}`);
      return null;
    }
    const body = (await res.json()) as {
      data?: { current?: { monthlyUsageUsd?: number }; limits?: { maxMonthlyUsageUsd?: number } };
    };
    const usage = body.data?.current?.monthlyUsageUsd;
    if (typeof usage !== 'number') return null;
    return { monthUsageUsd: usage, monthLimitUsd: body.data?.limits?.maxMonthlyUsageUsd };
  } catch (err) {
    console.warn('[budget] usage check failed:', (err as Error).message);
    return null;
  }
}

/** Scrape only when we are confident the run stays under budget. */
export function canScrape(usage: ApifyUsage | null, budgetUsd: number, maxRunUsd: number): boolean {
  if (!usage) return true; // per-run maxTotalChargeUsd is still a hard cap
  return usage.monthUsageUsd + maxRunUsd <= budgetUsd;
}
