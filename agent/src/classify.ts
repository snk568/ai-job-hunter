import type { CompanyType } from '../../shared/types.js';
import type { CompanyLists } from './config.js';

const normalize = (s: string) =>
  ` ${s
    .toLowerCase()
    .replace(/[^a-z0-9&]+/g, ' ')
    .trim()} `;

const containsWord = (haystack: string, needle: string) => haystack.includes(normalize(needle));

/**
 * Tag a company as product / service / staffing.
 * Name list wins over LinkedIn industry, because many product companies list
 * "IT Services and IT Consulting" as their industry on LinkedIn.
 */
export function classifyCompany(name: string, industry: string | undefined, lists: CompanyLists): CompanyType {
  const n = normalize(name);
  if (lists.staffing.some((s) => containsWord(n, s))) return 'staffing';
  if (lists.service.some((s) => containsWord(n, s))) return 'service';
  const ind = (industry ?? '').toLowerCase().trim();
  if (ind && lists.staffingIndustries.includes(ind)) return 'staffing';
  // Industry alone is a weak signal for "service", so it only applies to the clearest outsourcing label.
  if (ind === 'outsourcing and offshoring consulting') return 'service';
  return 'product';
}
