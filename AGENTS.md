# AGENTS.md — Sponsorship Analyzer

## What this is

Sponsorship intelligence tool for three lines only:

1. **查品牌** — input one brand → judge its current sponsorship desire (1–10) from recent public marketing actions, with signals, judgment basis, approach and outreach scripts.
2. **品牌雷达** — pull the four marketing-press sources → extract brands and actions → rank and analyze which brands are potential sponsors (`优先联系 / 观察 / 暂缓`).
3. **IP 找品牌** — input an IP description (2–600 chars) → same four-source crawl/review → top 20 active candidates → model matches them against the IP (audience/category/scenario fit + recent activity) with `whyFit` + `angle` and the same `优先联系 / 观察 / 暂缓` tiers.

Design spec history: `docs/specs/2026-12-15-sponsor-lead-v1-design.md` (superseded product shape), `docs/DESIGN.md` (current UI contract).
UI design contract: `docs/DESIGN.md`. Before any frontend change, read it together with the in-house design baseline `C:\Users\Admin\Documents\Personal-System\knowledge\ai\design-system.md` and taste ledger `C:\Users\Admin\Documents\Personal-System\knowledge\ai\design-taste.md`. Do not load external design skills such as `frontend-design`. Reference taste canvas: `taste/google-search` (Google search, dark) — read its `:root` values and header rules before UI work; borrow grammar, never copy its skin (`docs/DESIGN.md` stays the contract).

## Hard Invariants

- **Facts come only from crawl or web search.** Never invent funding, headcount, sales, URLs or sources. Fields with no evidence are written `未查到`. Signals without a confirmed URL leave `url` empty. Each signal is marked `verified: true` only when its URL matches a crawled site-evidence item and its content matches that item's title (rule below); unmatched signals are shown as `未核验`. Bailian compatible-mode returns no citation metadata, so web-search results cannot be server-verified.
- **Source health = HTTP 200 AND parsed items > 0.** A source that returns 0 items is `ok: false` with a reason, never "no opportunities". All sources failing → `degraded: true`.
- **Line 1 web search is grounded**: Bailian chat completions with `enable_search: true`, `search_options.forced_search: true`, `freshness: 180`, `enable_thinking: false`. Bailian only accepts freshness 7/30/180/365; the prompt enforces the 90-day cutoff explicitly. The UI shows search as "已请求" (neutral dot), not as a verified green source.
- **Evidence level governs scoring and counts signals only, never site item count**: `充足` = ≥2 verified signals, or ≥1 verified plus ≥2 unverified; `有限` = any other non-empty signal set; `不足` = 0 signals (site items alone are not signals; placeholder not-found notes such as 未查到/暂无 are dropped during normalization and never count as signals). When `不足`, `desireScore` is `null` and `desireLevel` is `不足` — no 1–10 score is issued; the result also carries no generated pitch (`approach` is empty and `outreach` is `null`). Signal dates must be valid YYYY-MM-DD within the 90-day window: older signals are dropped, invalid/future dates are cleared. A signal is `verified: true` only when its URL matches a crawled evidence item (site search or Google News resolved item) AND its content shares a non-stopword 2-gram with that item's title. The score is capped by the number of cited basis signals (`scoreBasis`, 1-based indexes into `signals`): 1 basis → max 8, 2 → max 9, 3+ → 10; missing or invalid `scoreBasis` falls back to all signals. Signal type `招聘` is supporting evidence only: when every basis signal is `招聘`, the score is capped at 6. The prompt carries the band anchors. The score is a proxy inferred from public marketing activity, never a confirmed sponsorship budget.
- **Line 2 citation rule**: `优先联系` must cite at least two valid evidence ids of that brand (a single action is not a pattern); otherwise downgraded to `观察`. Non-brand entities (agencies, media, industry bodies) → `暂缓`, enforced both by prompt and a server-side name/suffix check (`looksLikeNonBrand`). Brand-name variants are merged (width/case/whitespace, prefix variants); cross-source duplicate actions of the same brand (same URL key, same normalized title, or bigram Jaccard ≥ 0.75) count once; candidate ranking uses action weight × recency decay. The IP matching line (`/api/ip-brands`) applies the same citation and non-brand rules to match the same candidate pool (top 20) against the IP description; its result field is `whyFit`.
- **Tiers**: potential brands `优先联系 / 观察 / 暂缓`; brand desire levels `高 / 中 / 低` derived server-side from `desireScore` (7–10 / 4–6 / 1–3), plus `不足` when evidence is insufficient.
- **Access gate**: `ACCESS_CODE` env → header `x-access-code`, compared after NFKC, whitespace strip and lowercase so case/space/full-width typos still pass. Rate limit 20/min/IP. Input caps live in `api/brandIntentCore.js` and `api/potentialBrandsCore.js`.
- **Errors are classified**: `invalid_input` 400, `unauthorized` 401, `rate_limited` 429, `model_timeout` 504, `model_failed` 502, `missing_key` 500.
- **Timeouts**: crawl 8–9s/source, Google News evidence 8s, brand-intent model 42s (web search), potential-brands / ip-brands review and analysis 25s, frontend fetch 58s + cancel.
- **No server-side user data.** Access code, recent brand searches and follow-up outcome markers (`sponsorship-analyzer:outcomes`) live in browser localStorage. No accounts, no CRM, no auto outreach.

## Scope Notes

- Old product shape (project profile → 5-criteria assess → export report) is retired (git history `21a0a1b` and earlier).
- Old RSS financing feeds: 36Kr feed is anti-bot dead; 虎嗅/钛媒体 RSS are alive but low-density and not wired into line 2.
- Brand search evidence: SocialBeta site search + 数英 site search + Google News RSS (query = brand, top 8 items within 90 days, two-step decode from the Google redirect link to the original article URL; failures only mark the source `ok: false` and never fail the request) + Bailian web search. Site evidence older than 90 days is dropped before it reaches the prompt or the rail. 数英 blocks Vercel's egress IPs at the domain level (HTTP 403 on every path, header changes don't help), so when its site search fails the server falls back to a Google News site query (`site:digitaling.com <brand>`, top 6 rows, same decode) and reports `fallback: "google-news"` on the 数英 source status. Google News decoding depends on Google's internal batchexecute endpoint, so it can silently drop to fewer items — the source status shows the count.
- List-source parsing is per-site (no proximity date guessing): 数英 `h3` link + `label.v_m` date; SocialBeta `div.tit` + `div.date` with `div.hdtitle` day-header fallback; 广告门 `div.article_1` cards (`article_2_p` title + `article_1_fu` date); 梅花网 embedded `__NEXT_DATA__` (`homeStore.shotsData.list`, `gmtPublishStr`).
- P2 probe results (2026-12-16): Google News RSS works from Vercel (RSS 200 in ~0.6s, 2-step link decode resolved the original host) and is now wired as the third brand-evidence source; 梅花网 search page returns 200 but results are client-rendered (empty SSR state, needs API reverse-engineering); 广告门 `/search/?kw=` returns 404 on GET; job boards: BOSS/猎聘/51job return JS shells (0 hits), 智联 SSR readable but noise is third-party delivery/outsourced posts, 职友集 SSR readable (company pages) — recruitment signals currently ride on model web search only, with type `招聘` capped as supporting evidence.
- Mainland-China domain reachability is deliberately not handled (user decision 2026-12-15).

## Verification

- `npm test` — node --test (api/brandIntent.test.js, potentialBrands.test.js, discoverBrands.test.js, guard.test.js, model.test.js). Must stay green.
- `npm run build` — vite build.
- Live smoke: `POST /api/brand-intent {brand:"瑞幸"}` → `result.desireScore` 1–10, signals/sourceStatus present; `POST /api/potential-brands {}` → `results` non-empty, tiers valid; `POST /api/ip-brands {ip:"城市青年骑行节，18–30 岁，找冠名"}` → `results` non-empty, tiers valid.

## Conventions

- Node ESM (`"type": "module"`). API files are Vercel serverless handlers (default export `handler(req, res)`); the same handlers run on Cloudflare Pages through `functions/api/*` (`_adapter.js` maps the Pages `onRequest` context to `req`/`res` and injects env). Read env through `api/env.js` `readEnv(name)`, never `process.env` directly.
- `api/*Core.js` = pure/testable logic; `api/<name>.js` = thin handler + model call. `functions/api/*` = Cloudflare Pages adapters only.
- Keep secrets in `.env.local` / `.dev.vars` / Vercel or Cloudflare env; never commit `BAILIAN_API_KEY`.
- Git commits: repo has no configured identity — use `git -c user.name="TillLinx" -c user.email="TillLinx@users.noreply.github.com" commit ...`. Never write git config.
