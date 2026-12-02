# AI Job Hunter

A daily agent that finds fresh LinkedIn job postings for backend, full-stack and AI engineering roles, scores each one against my skills with Gemini, and publishes a filterable dashboard to GitHub Pages. It runs on GitHub Actions every morning at **7:00 AM IST** (with a 9:00 AM backup), plus a free 2:00 PM IST "AI re-rank only" pass that retries Gemini scoring if the free tier was busy in the morning. No server, no database.

```
 GitHub Actions (cron 07:00 IST)
        │
        ▼
 ┌──────────────┐  42 searches (6 titles × 7 locations)   ┌───────────────────────────┐
 │  agent (TS)  │ ───────────────────────────────────────▶ │ Apify: LinkedIn Jobs actor│
 │              │ ◀─────────── ≤150 jobs / day ─────────── └───────────────────────────┘
 │ normalize    │
 │ dedupe       │  top 60 new jobs, 10 per call, JSON schema ┌──────────────┐
 │ classify     │ ─────────────────────────────────────────▶ │  Gemini API  │
 │ rank         │ ◀──────────── fit score + reasons ──────── └──────────────┘
 │ store        │
 └──────┬───────┘
        │ commits data/*.json (30-day rolling history in git)
        ▼
 Vite + React dashboard ──▶ GitHub Pages
```

## What it does

1. **Searches**: builds public LinkedIn search URLs for each target title × location (Bengaluru, Hyderabad, Chennai, Kochi, Coimbatore, Remote India, Remote Worldwide), filtered to the last 24 h and Associate / Mid-Senior level. The order rotates daily so every search gets a turn before the daily cap is reached.
2. **Scrapes** with [`cheap_scraper/linkedin-job-scraper`](https://apify.com/cheap_scraper/linkedin-job-scraper) in a single run. Title include/exclude filters run inside the actor, so irrelevant jobs are skipped before they are billed.
3. **Normalizes and dedupes** by LinkedIn job ID. Jobs seen before are not re-ranked, so they cost nothing.
4. **Classifies** each company as Product, Service or Staffing, using a name list ([config/service-companies.json](config/service-companies.json)) plus the company's LinkedIn industry.
5. **Ranks** every job with a rules-based score first. The most promising new jobs are then re-scored by Gemini with a strict prompt that returns structured JSON validated with zod. The output is a 0–100 **Resume-Fit** (a skills-fit estimate, not a hiring probability), matched and stretch skills, a "why it fits" line, a "watch out" line, and a work-authorization flag for worldwide remote roles.
6. **Stores** `data/jobs.json` (30 days), `data/runs.json` (run log) and `data/desc/<day>.json` (full descriptions, loaded only when you open a card).
7. **Publishes** the dashboard to GitHub Pages.

## Dashboard

- Tabs: **Today**, **New since last visit**, **Last 30 days**, and **My pipeline** (a kanban board: Saved → Applied → Interviewing → Offer / Rejected).
- Filters: fit tier, Product / Service / Staffing, each city, Remote India / Worldwide, work mode, posting age, Easy Apply, salary listed. Search across title, company and skills. Sort by best fit, newest, fewest applicants or salary. Filters are saved in the URL.
- Each card shows: fit meter, company type, applicant competition, salary, years asked, country-restriction flag for remote roles, matched / stretch skill chips, the full description, and the apply link.
- Pipeline and "seen" state live in your browser's localStorage. Use **Export / Import JSON** to move them between devices.
- Keyboard shortcuts: `/` search · `j`/`k` move · `Enter` details · `s` save · `a` applied · `x` not interested · `o` open the apply link.
- Light and dark themes; works on mobile.

## Cost

| Item | Daily | Monthly | Notes |
|---|---|---|---|
| Apify (150 jobs × $0.0007 + run start) | ≈ $0.11 | ≈ $3.5 | Inside Apify's free **$5/month** credit |
| GitHub Actions + Pages | 0 | 0 | Free for public repos (~3 min/day) |
| Gemini (≤ 60 jobs/day, batched, truncated) | < $0.02 | < $0.50 | Free if the key's project has no billing enabled |

Guards: a per-run `maxTotalChargeUsd` of $0.13, and a monthly budget check that skips scraping once Apify usage gets close to $4.50. When scraping is skipped, the dashboard still rebuilds from stored data and shows a banner.

## Setup

1. Add two **repository secrets** (Settings → Secrets and variables → Actions):
   - `APIFY_TOKEN`: from Apify Console → Settings → API & Integrations
   - `GEMINI_API_KEY`: from Google AI Studio
2. Settings → Pages → Source: **GitHub Actions**.
3. Actions → **Daily job hunt** → **Run workflow** to run it once now. After that it runs every day at 7:00 AM IST.

Optional: set a repository variable `GEMINI_MODEL` to pin a model (default `gemini-3.8-flash`). If the configured model is retired, the agent lists the models your key can use and switches to the newest stable Flash model automatically.

## Customize

- **Roles, skills, locations, seniority**: [profile/profile.json](profile/profile.json). This is a skills-only profile with no contact details.
- **Volume, caps, model, retention**: [agent/src/config.ts](agent/src/config.ts).
- **Another LLM** (Claude, OpenAI…): implement the `LlmProvider` interface in [agent/src/rank/provider.ts](agent/src/rank/provider.ts) and add a case in `rank/index.ts`.

## Develop locally

```bash
npm install
npm test                 # unit tests on fictional fixture data
npm run typecheck
npm run agent:fixture    # writes data/ from fixtures, no API calls
npm run dev              # dashboard at http://localhost:5173
```

For a real local run, put `APIFY_TOKEN` and `GEMINI_API_KEY` in your environment and run `npm run agent`.

## Project layout

```
agent/src/        pipeline: scrape/ (search URLs + Apify), normalize, classify, rank/ (heuristic, Gemini, provider), budget, store
agent/test/       vitest suite + fictional fixture shaped like the actor output
shared/types.ts   data contract between agent and dashboard
web/              Vite + React + Tailwind dashboard
profile/          skills-only search profile
config/           company classification lists
data/             generated daily by the bot (do not edit by hand)
```
