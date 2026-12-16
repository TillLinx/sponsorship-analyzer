# Sponsorship Analyzer

赞助情报工具，三条线：

1. **查品牌**：输入一个品牌名 → 联网检索最近 90 天公开动作 → 判断这个品牌当前的赞助意向（1–10），给出来源信号、判断依据、切入角度和开场话术。
2. **品牌雷达**：拉取数英、广告门、SocialBeta、梅花网最近的品牌动作 → 自动整理品牌 → 分析哪些是值得联系的潜在赞助品牌（优先联系 / 观察 / 暂缓）。
3. **IP 找品牌**：输入一段 IP 描述（类型、受众、时间、想要的合作形式）→ 拉取四源最新品牌动作并整理 → 匹配有近期营销动作且受众 / 品类契合的意向品牌（优先联系 / 观察 / 暂缓），给出 whyFit、切入角度与证据。

前端是 React + Vite，后端是同一套 Node ESM handler，可部署为 Vercel Serverless Function 或 Cloudflare Pages Function（`functions/api` 适配层）；模型走阿里云百炼 OpenAI-compatible chat completions（Token Plan 端点，默认模型 DeepSeek-V4.1-Flash-1214）。

界面契约：`docs/DESIGN.md`。旧版项目档案/评估流程的 spec 与 plan 保留在 `docs/specs/`、`docs/plans/` 作历史记录。

## Project Map

- `sponsorship_analyzer.jsx`: main UI — three flows (查品牌 / 品牌雷达 / IP 找品牌), access-code gate, recent searches, local follow-up outcomes.
- `src/main.jsx`: React entry.
- `src/styles.css`: design tokens and full UI styles (dark graphite workspace, green accent, verdict colors).
- `api/brand-intent.js` + `api/brandIntentCore.js`: line 1 — SocialBeta / 数英 site search + Google News RSS evidence (90-day items, original URL resolved), web search model call, signal verification (URL + content match, 90-day date window), evidence level from signals only, normalization.
- `api/potential-brands.js` + `api/potentialBrandsCore.js` + `api/discoverBrandsCore.js`: line 2 — four-source list crawl with per-site structured parsers, brand review, candidate ranking (action weight + recency + brand-name merge + cross-source dedupe) and potential-sponsor analysis.
- `api/ip-brands.js` + `api/ipBrandsCore.js` + `api/brandDiscovery.js`: line 3 — same discovery/review pipeline, top 20 candidate brands by activity, one model call matching them against the IP description with the same citation rules (`whyFit` + `angle`).
- `api/model.js`: shared Bailian model caller with timeout, classified errors, optional web search.
- `api/guard.js`: access code, per-IP rate limit, error body helper.
- `api/env.js` + `functions/api/*` + `wrangler.toml`: Cloudflare Pages Functions adapter (maps `onRequest` to the Vercel-style handlers; env bindings via `readEnv`).
- `docs/DESIGN.md`: UI contract (two-line layout, palette, type scale, states).
- `docs/specs/`, `docs/plans/`: historical design records.

## Local Development

```bash
npm install
npm run dev
```

For local API testing, create `.env.local` from `.env.example` and add a real key.

## Environment Variables

Required:

- `BAILIAN_API_KEY`: Bailian Token Plan API key (`sk-sp-` prefix).

Optional:

- `BAILIAN_BASE_URL`: defaults to `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`.
- `BAILIAN_MODEL`: defaults to `deepseek-v4.1-flash-1214`.
- `ACCESS_CODE`: shared access code. When set, every API request must send header `x-access-code`. When unset (local dev), requests pass without a code.

## API

Both endpoints are POST-only and return `{ "error": { "code", "message" } }` on failure.

Error codes: `invalid_input` 400, `unauthorized` 401, `rate_limited` 429, `model_timeout` 504, `model_failed` 502, `missing_key` 500.

Rate limit: 20 requests / minute / IP (in-memory per serverless instance).

### POST /api/brand-intent

Request: `{ "brand": "瑞幸" }` (1–40 chars).

Flow: parallel site search on SocialBeta (`/search/<brand>`) and 数英 (`/search?kw=<brand>`), plus Google News RSS for the brand (top 8 items within 90 days, each Google redirect link decoded to the original article URL); then one Bailian call with web search enabled (`enable_search: true`, `forced_search: true`, `freshness: 180`, `enable_thinking: false`; Bailian only accepts freshness 7/30/180/365, the prompt enforces the 90-day cutoff). Site evidence dated older than 90 days is dropped before the prompt and the rail. 数英 blocks Vercel's egress IPs (HTTP 403 on every path); when its site search fails, the server falls back to a Google News site query (`site:digitaling.com <brand>`, top 6 rows, same link decode) and marks the 数英 source `fallback: "google-news"`. Facts must come only from these sources; missing fields are `未查到`. Signal types: 代言 / 新品 / 联名 / campaign / 门店 / 出海 / 融资 / 人事 / 招聘 / 其他.

Server-side post-rules: each signal is checked against the evidence URLs (site search and resolved Google News items); `verified: true` only when the URL matches a crawled item AND the signal content shares a non-stopword 2-gram with that item's title (source/date backfilled from the matched item). Signal dates must be valid YYYY-MM-DD inside the 90-day window — older signals are dropped, invalid/future dates cleared; placeholder not-found notes (未查到/暂无…) are dropped and never count as signals. `evidenceLevel` counts signals only: `充足` = ≥2 verified signals or ≥1 verified plus ≥2 unverified, `有限` = any other non-empty signal set, `不足` = 0 signals (site items alone never yield a score). When `不足`, `desireScore` is `null` and `desireLevel` is `不足` (no 1–10 score is issued), `approach` is empty and `outreach` is `null` (no generated pitch). The model returns `scoreBasis` (1-based indexes into `signals`) and the server caps the score by its length: 1 basis → max 8, 2 → max 9, 3+ → 10; missing or invalid `scoreBasis` falls back to all signals. When every basis signal has type `招聘`, the score is capped at 6 (recruiting is supporting evidence only). The prompt carries band anchors (high = multiple clear actions within 30 days; mid = sparse or weak actions; low = no verifiable actions) and asks for brand-side recruiting signals (非门店/非配送/非外包/非代理) with a URL. The `webSearch` object records that search was requested; Bailian's compatible-mode response carries no citation metadata, so search results cannot be independently verified.

Response:

```json
{
  "checkedAt": "2026-12-15T09:30:00.000Z",
  "brand": "瑞幸",
  "result": {
    "brand": "瑞幸",
    "desireScore": 8,
    "scoreBasis": [1, 2],
    "desireLevel": "高",
    "evidenceLevel": "充足",
    "scoreLabel": "高频联名 + 新品推广，营销预算活跃",
    "signals": [{ "type": "联名", "content": "", "date": "2026-12-07", "source": "SocialBeta", "url": "https://...", "verified": true }],
    "brandStrategy": "", "targetAudience": "", "timing": "", "approach": "", "redFlags": "",
    "outreach": { "wechat": "", "emailSubject": "", "emailBody": "", "referral": "" }
  },
  "evidence": [{ "title": "", "url": "", "sourceName": "SocialBeta", "publishedAt": "2026-12-14" }],
  "sourceStatus": [{ "key": "socialbeta", "name": "SocialBeta", "ok": true, "itemCount": 12 }, { "key": "digitaling", "name": "数英", "ok": true, "itemCount": 12 }, { "key": "googlenews", "name": "Google 新闻", "ok": true, "itemCount": 6 }],
  "degraded": false,
  "webSearch": { "requested": true, "evaluateDays": 90, "freshnessDays": 180 }
}
```

### POST /api/potential-brands

Request: `{}`.

Flow: crawl four list pages (数英 / 广告门 / SocialBeta / 梅花网), each with a per-site parser that reads the item's own structured date (数英 `h3` + `label.v_m`; SocialBeta `div.tit` + `div.date`, falling back to the `div.hdtitle` day header; 广告门 `article_1` card fields; 梅花网 embedded `__NEXT_DATA__` shots) → model brand review of the newest 90 items in three batches of 30 → merge brand-name variants (width/case/whitespace, prefix variants such as 瑞幸 / 瑞幸咖啡), dedupe cross-source duplicate actions (same URL key, same normalized title, or bigram Jaccard ≥ 0.75) → rank candidate brands by action weight (代言 > 联名 > 新品 > campaign > 出海 > 门店 > 其他) × recency decay (7/14/30-day steps), top 10, up to 4 items each → model analysis → validated results.

Response:

```json
{
  "generatedAt": "2026-12-15T09:35:00.000Z",
  "sourceStatus": [{ "key": "adquan", "name": "广告门", "ok": true, "itemCount": 40 }],
  "degraded": false,
  "reviewSource": "model",
  "analysisSource": "model",
  "itemCount": 106,
  "brandCount": 34,
  "results": [{
    "brand": "瑞幸", "tier": "优先联系", "category": "咖啡饮品",
    "whyNow": "", "angle": "",
    "evidence": [{ "idx": "1", "title": "", "url": "", "sourceName": "广告门", "publishedAt": "2026-12-14", "actionType": "代言" }],
    "evidenceIds": ["1"]
  }]
}
```

Rules enforced server-side: source `ok` only when HTTP 200 and items > 0; `优先联系` without at least two valid cited evidence ids is downgraded to `观察`; non-brand entities (media, agencies, industry bodies — matched by a server-side name/suffix check in addition to the model rule) are forced to `暂缓` with `whyNow: "非品牌方"`; missing model output degrades to `观察` with an explicit reason.

### POST /api/ip-brands

Request: `{ "ip": "9 月杭州城市青年骑行节，约 3000 人，18–30 岁，想找冠名和现场展位" }` (2–600 chars).

Flow: same four-source crawl + brand review as `/api/potential-brands` (`api/brandDiscovery.js`) → top 20 candidate brands by activity (up to 4 items each) → one model call that matches the candidates against the IP description: `tier` (`优先联系 / 观察 / 暂缓`), `category`, `whyFit` (why this brand may want this IP, ≤80 chars), `angle` (cooperation entry, ≤80 chars), `evidenceIds`. Same server-side rules: `优先联系` needs ≥2 valid cited evidence ids of that brand, non-brand entities forced to `暂缓` with `whyFit: "非品牌方"`, missing model output degrades to `观察`.

Response: same envelope as `/api/potential-brands` plus `ip`, with each result carrying `whyFit` instead of `whyNow`.

## Local Follow-up Loop

查品牌结果页的「跟进记录」（已联系 / 已回复 / 已合作 / 暂不联系）只写入浏览器 localStorage（`sponsorship-analyzer:outcomes`），记录当时评分与时间；首页显示汇总。数据不出本机，服务端无用户数据。

## Deploy

### Vercel

Vercel settings: Framework `Vite`, Build Command `npm run build`, Output Directory `dist`; `api/*.js` maxDuration 60.

1. Add or update environment variables in Vercel Project Settings (`BAILIAN_API_KEY`, `ACCESS_CODE`).
2. Run `npm run build` locally before deploying.
3. Deploy with `npx vercel --prod --yes`, or push to Git if connected.

### Cloudflare Pages

Same build output (`dist`) and the same handlers, wired through `functions/api/*` + `api/env.js` (`readEnv` prefers `process.env`, then the Pages binding env injected by the adapter). `wrangler.toml` sets `pages_build_output_dir = "dist"`.

1. `npm run build`, then locally `npx wrangler pages dev dist` (bindings come from `.dev.vars`, e.g. `BAILIAN_API_KEY=...`, `ACCESS_CODE=...`).
2. In the Cloudflare Pages project set `BAILIAN_API_KEY` and `ACCESS_CODE` (Settings → Environment variables).
3. Deploy with `npx wrangler pages deploy dist --project-name sponsorship-analyzer` (needs `npx wrangler login` once), or connect the Git repo.

## Verification Checklist

- `npm test` passes (node --test).
- `npm run build` passes.
- If API changed: smoke `/api/brand-intent` (`{brand:"瑞幸"}` → score + signals + sourceStatus), `/api/potential-brands` (results non-empty, valid tiers) and `/api/ip-brands` (`{ip:"城市青年骑行节，18–30 岁，找冠名"}` → results non-empty, valid tiers).
- If UI changed: browser-check both tabs at 1440 / 1024 / 390, plus the 查品牌 flow and potential → "查看赞助意向" cross-link.
