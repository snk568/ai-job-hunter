// Data contract shared by the agent (writer) and the dashboard (reader).
// Bump SCHEMA_VERSION when making a breaking change to these shapes.
export const SCHEMA_VERSION = 1;

export type CompanyType = 'product' | 'service' | 'staffing';
export type WorkMode = 'remote' | 'hybrid' | 'onsite' | 'unknown';
export type ApplyType = 'easy' | 'external' | 'unknown';
/** Only meaningful for remote-worldwide roles. */
export type WorkAuth = 'open' | 'restricted' | 'not-stated' | 'n/a';
export type FitSource = 'llm' | 'heuristic';

export interface Fit {
  /** 0–100 skills-fit estimate. NOT a hiring probability. */
  score: number;
  matched: string[];
  stretch: string[];
  why: string;
  watchOut: string;
  workAuth: WorkAuth;
  source: FitSource;
}

export interface Job {
  id: string;
  title: string;
  company: string;
  companyLogo?: string;
  companyUrl?: string;
  companyType: CompanyType;
  companyIndustry?: string;
  companySize?: string;
  location: string;
  /** Profile location key (e.g. "bengaluru"), "remote-india", "remote-worldwide" or "other". */
  region: string;
  workMode: WorkMode;
  seniority?: string;
  contractType?: string;
  salary?: string;
  applicants?: number;
  applicantsText?: string;
  postedAt?: string;
  jobUrl: string;
  applyUrl: string;
  applyType: ApplyType;
  yearsRequired?: string;
  /** First ~280 chars of the description; full text lives in data/desc/<descDay>.json. */
  snippet: string;
  descDay: string;
  keywordScore: number;
  fit: Fit;
  firstSeen: string;
  lastSeen: string;
}

export type RunStatus = 'ok' | 'budget-skip' | 'scrape-failed' | 'fixture';

export interface RunInfo {
  at: string;
  status: RunStatus;
  scraped: number;
  newJobs: number;
  llmRanked: number;
  heuristicRanked: number;
  llmModel?: string;
  apifyMonthUsageUsd?: number;
  apifyMonthLimitUsd?: number;
  notes: string[];
}

export interface JobsFile {
  schemaVersion: number;
  generatedAt: string;
  /** Jobs scraped in the latest run. */
  todayIds: string[];
  jobs: Job[];
}

export interface RunsFile {
  schemaVersion: number;
  runs: RunInfo[];
}

export type DescFile = Record<string, string>;
