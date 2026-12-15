# Sponsorship Analyzer

赞助情报工具，只有两条线：

1. **查品牌**：输入一个品牌名 → 联网检索最近 90 天公开动作 → 判断这个品牌当前的赞助意愿（1–10），给出来源信号、判断依据、切入角度和开场话术。
2. **找潜在品牌**：拉取数英、广告门、SocialBeta、梅花网最近的品牌动作 → 自动整理品牌 → 分析哪些是值得联系的潜在赞助品牌（优先联系 / 观察 / 暂缓）。

前端是 React + Vite，后端是 Vercel Serverless Function（Node ESM），模型走阿里云百炼 OpenAI-compatible chat completions（Token Plan 端点，默认模型 DeepSeek-V4.1-Flash-1214）。

界面契约：`docs/DESIGN.md`。旧版项目档案/评估流程的 spec 与 plan 保留在 `docs/specs/`、`docs/plans/` 作历史记录。

## Project Map

- `sponsorship_analyzer.jsx`: main UI — two tabs (查品牌 / 找潜在品牌), access-code gate, recent searches.
- `src/main.jsx`: React entry.
- `src/styles.css`: design tokens and full UI styles (dark masthead, neutral base, verdict colors).
- `api/brand-intent.js` + `api/brandIntentCore.js`: line 1 — SocialBeta / 数英 site search, web search model call, normalization.
- `api/potential-brands.js` + `api/potentialBrandsCore.js` + `api/discoverBrandsCore.js`: line 2 — four-source list crawl, brand review, candidate ranking and potential-sponsor analysis.
- `api/model.js`: shared Bailian model caller with timeout, classified errors, optional web search.
- `api/guard.js`: access code, per-IP rate limit, error body helper.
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

Flow: parallel site search on SocialBeta (`/search/<brand>`) and 数英 (`/search?kw=<brand>`); then one Bailian call with web search enabled (`enable_search: true`, `forced_search: true`, `freshness: 180`, `enable_thinking: false`). Facts must come only from these sources; missing fields are `未查到`.

Response:

```json
{
  "checkedAt": "2026-12-15T09:30:00.000Z",
  "brand": "瑞幸",
  "result": {
    "brand": "瑞幸",
    "desireScore": 8,
    "desireLevel": "高",
    "scoreLabel": "高频联名 + 新品推广，营销预算活跃",
    "signals": [{ "type": "联名", "content": "", "date": "2026-12-07", "source": "SocialBeta", "url": "https://..." }],
    "brandStrategy": "", "targetAudience": "", "timing": "", "approach": "", "redFlags": "",
    "outreach": { "wechat": "", "emailSubject": "", "emailBody": "", "referral": "" }
  },
  "evidence": [{ "title": "", "url": "", "sourceName": "SocialBeta", "publishedAt": "2026-12-14" }],
  "sourceStatus": [{ "key": "socialbeta", "name": "SocialBeta", "ok": true, "itemCount": 12 }],
  "degraded": false,
  "webSearch": true
}
```

### POST /api/potential-brands

Request: `{}`.

Flow: crawl four list pages (数英 / 广告门 / SocialBeta / 梅花网) → model brand review of the newest 60 items in two batches of 30 → rank candidate brands (action priority 代言 > 联名 > 新品 > campaign > 出海 > 门店 > 其他, dedupe, top 10, up to 4 items each) → model analysis → validated results.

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

Rules enforced server-side: source `ok` only when HTTP 200 and items > 0; `优先联系` without a valid cited evidence id is downgraded to `观察`; non-brand entities should be `暂缓`; missing model output degrades to `观察` with an explicit reason.

## Deploy

Vercel settings: Framework `Vite`, Build Command `npm run build`, Output Directory `dist`; `api/*.js` maxDuration 60.

1. Add or update environment variables in Vercel Project Settings (`BAILIAN_API_KEY`, `ACCESS_CODE`).
2. Run `npm run build` locally before deploying.
3. Deploy with `npx vercel --prod --yes`, or push to Git if connected.

## Verification Checklist

- `npm test` passes (node --test).
- `npm run build` passes.
- If API changed: smoke `/api/brand-intent` (`{brand:"瑞幸"}` → score + signals + sourceStatus) and `/api/potential-brands` (results non-empty, valid tiers).
- If UI changed: browser-check both tabs at 1440 / 1024 / 390, plus check → copy, potential → "查它的赞助意愿" cross-link.
