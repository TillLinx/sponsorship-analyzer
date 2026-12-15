# AGENTS.md — Sponsorship Analyzer

## What this is

IP-side sponsor lead tool: fill a project profile → scan marketing-press brand actions → get an evidence-backed contact shortlist → export a forwardable report.

Design spec: `docs/specs/2026-12-15-sponsor-lead-v1-design.md`. Plan: `docs/plans/2026-12-15-sponsor-lead-v1-plan.md`.
UI design contract: `docs/DESIGN.md` (产出契约). Before any frontend change, read it together with the in-house design baseline `C:\Users\Admin\Documents\Personal-System\knowledge\ai\design-system.md` and taste ledger `C:\Users\Admin\Documents\Personal-System\knowledge\ai\design-taste.md`. Do not load external design skills such as `frontend-design`.

## Hard Invariants

- **Facts come only from crawl.** Evidence = title + url + sourceName + publishedAt. The model only judges fit and writes outreach, citing evidence ids. It must never add facts outside the input (no funding, headcount, sales…).
- **Source health = HTTP 200 AND parsed items > 0.** A source that returns 0 items is `ok: false` with a reason, never "no opportunities". All sources failing → `degraded: true`.
- **Exclusivity is a hard veto**, not a score deduction. Cooperated brands → `排除`.
- **No citation, no recommendation.** `值得接触` needs a valid evidence id and at least one evidence dated within 7 days; otherwise downgraded to `观察`.
- **Tiers**: `值得接触 / 观察 / 排除 / 证据不足`. No numeric score.
- **Access gate**: `ACCESS_CODE` env → header `x-access-code`. Rate limit 20/min/IP. Input caps live in `api/assessCore.js`.
- **Errors are classified**: `invalid_input` 400, `unauthorized` 401, `rate_limited` 429, `model_timeout` 504, `model_failed` 502, `missing_key` 500.
- **Timeouts**: crawl 8s/source, model 25s, frontend fetch 45s + cancel.
- **No server-side user data.** Profile, cooperated brands, access code live in browser localStorage. No accounts, no CRM, no auto outreach.

## Scope Notes

- Axis B (financing-news discovery) is deferred: the 36Kr feed is anti-bot dead and reachable RSS feeds carry no financing events. Old implementation stays in git history (`b365d53`).
- Brand-side (post-campaign measurement) is a separate line, out of scope here.
- Mainland-China domain reachability is deliberately not handled (user decision 2026-12-15): friends who cannot open the URL are simply not probed.

## Verification

- `npm test` — node --test (api/assess.test.js, discoverBrands.test.js, guard.test.js, model.test.js). Must stay green.
- `npm run build` — vite build.
- Live smoke: `POST /api/discover-brands` → sourceStatus all ok, items > 0; `POST /api/assess` with an evidence-less candidate → tier `证据不足`.

## Conventions

- Node ESM (`"type": "module"` in package.json). API files are Vercel serverless handlers (default export `handler(req, res)`).
- `api/*Core.js` = pure/testable logic; `api/<name>.js` = thin handler + model call.
- Keep secrets in `.env.local` / Vercel env; never commit `BAILIAN_API_KEY`.
- Git commits: repo has no configured identity — use `git -c user.name="TillLinx" -c user.email="TillLinx@users.noreply.github.com" commit ...`. Never write git config.
