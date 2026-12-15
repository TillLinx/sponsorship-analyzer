# AGENTS.md — Sponsorship Analyzer

## What this is

Sponsorship intelligence tool for two lines only:

1. **查品牌** — input one brand → judge its current sponsorship desire (1–10) from recent public marketing actions, with signals, judgment basis, approach and outreach scripts.
2. **找潜在品牌** — pull the four marketing-press sources → extract brands and actions → rank and analyze which brands are potential sponsors (`优先联系 / 观察 / 暂缓`).

Design spec history: `docs/specs/2026-12-15-sponsor-lead-v1-design.md` (superseded product shape), `docs/DESIGN.md` (current UI contract).
UI design contract: `docs/DESIGN.md`. Before any frontend change, read it together with the in-house design baseline `C:\Users\Admin\Documents\Personal-System\knowledge\ai\design-system.md` and taste ledger `C:\Users\Admin\Documents\Personal-System\knowledge\ai\design-taste.md`. Do not load external design skills such as `frontend-design`.

## Hard Invariants

- **Facts come only from crawl or web search.** Never invent funding, headcount, sales, URLs or sources. Fields with no evidence are written `未查到`. Signals without a confirmed URL leave `url` empty. Each signal is marked `verified: true` only when its URL matches a crawled site-evidence item; unmatched signals are shown as `未核验`. Bailian compatible-mode returns no citation metadata, so web-search results cannot be server-verified.
- **Source health = HTTP 200 AND parsed items > 0.** A source that returns 0 items is `ok: false` with a reason, never "no opportunities". All sources failing → `degraded: true`.
- **Line 1 web search is grounded**: Bailian chat completions with `enable_search: true`, `search_options.forced_search: true`, `freshness: 180`, `enable_thinking: false`. Bailian only accepts freshness 7/30/180/365; the prompt enforces the 90-day cutoff explicitly. The UI shows search as "已请求" (neutral dot), not as a verified green source.
- **Evidence level governs scoring**: `evidenceLevel` = `充足` (≥3 signals + site items), `有限` (1–2), `不足` (0). When `不足`, `desireScore` is `null` and `desireLevel` is `不足` — no 1–10 score is issued. The score is a proxy inferred from public marketing activity, never a confirmed sponsorship budget.
- **Line 2 citation rule**: `优先联系` must cite at least one valid evidence id of that brand; otherwise downgraded to `观察`. Non-brand entities (agencies, media, industry bodies) → `暂缓`, enforced both by prompt and a server-side name/suffix check (`looksLikeNonBrand`). Brand-name variants are merged (width/case/whitespace, prefix variants); candidate ranking uses action weight × recency decay.
- **Tiers**: potential brands `优先联系 / 观察 / 暂缓`; brand desire levels `高 / 中 / 低` derived server-side from `desireScore` (7–10 / 4–6 / 1–3), plus `不足` when evidence is insufficient.
- **Access gate**: `ACCESS_CODE` env → header `x-access-code`. Rate limit 20/min/IP. Input caps live in `api/brandIntentCore.js` and `api/potentialBrandsCore.js`.
- **Errors are classified**: `invalid_input` 400, `unauthorized` 401, `rate_limited` 429, `model_timeout` 504, `model_failed` 502, `missing_key` 500.
- **Timeouts**: crawl 8–9s/source, brand-intent model 42s (web search), potential-brands review/analysis 25s, frontend fetch 58s + cancel.
- **No server-side user data.** Access code, recent brand searches and follow-up outcome markers (`sponsorship-analyzer:outcomes`) live in browser localStorage. No accounts, no CRM, no auto outreach.

## Scope Notes

- Old product shape (project profile → 5-criteria assess → export report) is retired (git history `21a0a1b` and earlier).
- Old RSS financing feeds: 36Kr feed is anti-bot dead; 虎嗅/钛媒体 RSS are alive but low-density and not wired into line 2.
- Brand search evidence: SocialBeta site search + 数英 site search (数英 may return 403 from Vercel) + Bailian web search.
- Mainland-China domain reachability is deliberately not handled (user decision 2026-12-15).

## Verification

- `npm test` — node --test (api/brandIntent.test.js, potentialBrands.test.js, discoverBrands.test.js, guard.test.js, model.test.js). Must stay green.
- `npm run build` — vite build.
- Live smoke: `POST /api/brand-intent {brand:"瑞幸"}` → `result.desireScore` 1–10, signals/sourceStatus present; `POST /api/potential-brands {}` → `results` non-empty, tiers valid.

## Conventions

- Node ESM (`"type": "module"` in package.json). API files are Vercel serverless handlers (default export `handler(req, res)`).
- `api/*Core.js` = pure/testable logic; `api/<name>.js` = thin handler + model call.
- Keep secrets in `.env.local` / Vercel env; never commit `BAILIAN_API_KEY`.
- Git commits: repo has no configured identity — use `git -c user.name="TillLinx" -c user.email="TillLinx@users.noreply.github.com" commit ...`. Never write git config.
