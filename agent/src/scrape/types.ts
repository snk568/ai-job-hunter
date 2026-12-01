/** Subset of the cheap_scraper/linkedin-job-scraper dataset item that the agent uses. */
export interface RawJob {
  jobId?: string | null;
  jobTitle?: string | null;
  location?: string | null;
  salaryInfo?: string[];
  postedTime?: string | null;
  publishedAt?: string | null;
  searchString?: string | null;
  jobUrl?: string | null;
  companyName?: string | null;
  companyUrl?: string | null;
  companyLogo?: string | null;
  companyIndustry?: string | null;
  companyEmployeeCountRange?: string | null;
  jobDescription?: string | null;
  applicationsCount?: string | null;
  contractType?: string | null;
  experienceLevel?: string | null;
  yearsOfExperience?: { years?: string; context?: string }[];
  sector?: string | null;
  applyUrl?: string | null;
  applyType?: string | null;
  dynamicFilterMatch?: boolean;
  matchedKeywords?: string[];
  unmatchedKeywords?: string[];
  keywordMatchScorePercentage?: number | null;
}
