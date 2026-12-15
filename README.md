# Sponsorship Analyzer

给 IP 方（找赞助的人）用的赞助线索工具：填一次项目档案 → 扫描营销媒体的品牌动作 → 按判据给出带证据的接触名单 → 导出可转发的报告。

前端是 React + Vite，后端是 Vercel Serverless Function（Node ESM），模型走阿里云百炼 OpenAI-compatible chat completions（Token Plan 端点，默认模型 DeepSeek-V4.1-Flash-1214）。

设计与决策记录：`docs/specs/2026-12-15-sponsor-lead-v1-design.md`。界面契约：`docs/DESIGN.md`。

## Project Map

- `sponsorship_analyzer.jsx`: main UI — three-step flow (profile → find brands → results), text/HTML report export, access-code gate.
- `src/main.jsx`: React entry.
- `src/styles.css`: design tokens and full UI styles (neutral grays, verdict colors only).
- `api/discover-brands.js` + `api/discoverBrandsCore.js`: scan 数英 / 广告门 / SocialBeta / 梅花网 list pages for recent brand actions; source health; model pass that extracts brand + action type.
- `api/assess.js` + `api/assessCore.js`: validate request, evaluate candidates against the project profile (5 criteria, hard exclusivity veto, 4 tiers), evidence-citation rules.
- `api/model.js`: shared Bailian model caller with timeout and classified errors.
- `api/guard.js`: access code, per-IP rate limit, error body helper.
- `docs/DESIGN.md`: UI contract (flow, palette, type scale, signature verdict slip).
- `docs/specs/`, `docs/plans/`: design spec and implementation plan.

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

### POST /api/discover-brands

Fetches four marketing-press list pages (数英、广告门、SocialBeta、梅花网), parses article links + nearby dates, then asks the model to extract `brand` and `actionType` (`代言|新品|联名|campaign|出海|门店|其他`) for up to 30 titles.

Response:

```json
{
  "generatedAt": "2026-12-15T00:00:00.000Z",
  "sourceStatus": [{ "key": "digitaling", "name": "数英", "ok": true, "itemCount": 30 }],
  "degraded": false,
  "reviewSource": "model",
  "items": [{ "id": "1", "title": "", "url": "", "sourceName": "", "publishedAt": "2026-12-14", "brand": "瑞幸", "actionType": "代言", "reviewed": true }]
}
```

`reviewed` marks items a model batch actually processed; the UI separates unreviewed titles (beyond the 60-item cap or failed batches) from reviewed ones with no brand.

Source health rule: a source is `ok` only when HTTP 200 **and** at least one item parsed. HTTP 200 with 0 items is reported as an error (`解析到 0 条（页面结构变更或反爬）`), never as "no opportunities". If every source fails, `degraded: true`.

### POST /api/assess

Request: `{ profile, candidates: [{ brand, evidence: [{ title, url, sourceName, publishedAt }] }], cooperated: ["已合作品牌"] }`

- profile fields: `name` (required, ≤60), `type/city/schedule` (≤40), `audience/scale/rights` (≤300), `exclusives` (array or comma-separated, ≤10 items).
- up to 8 candidates; up to 6 evidence items each.

Rules enforced server-side after the model pass:

- no evidence → tier `证据不足`, model not called, no outreach
- brand category, brand name, or evidence title hits an exclusive → tier `排除` (hard veto)
- brand in `cooperated` → tier `排除`
- tier `值得接触` without a valid cited evidence id → downgraded to `观察` with reason `判断未引用证据，已降级`
- tier `值得接触` without at least one evidence date within 7 days → downgraded to `观察`
- model result is matched by candidate `id` (brand-name fallback); missing or mismatched output becomes `观察` with an explicit reason, not a fabricated `中` rating

Tiers: `值得接触 / 观察 / 排除 / 证据不足`. Facts are always echoed from the input evidence; the model only judges match and writes outreach.

Response: `{ assessedAt, results: [{ brand, tier, brandCategory, criteria, reasons, evidence, evidenceIds, outreach }] }`.

## Deploy

Vercel settings: Framework `Vite`, Build Command `npm run build`, Output Directory `dist`.

1. Add or update environment variables in Vercel Project Settings (`BAILIAN_API_KEY`, `ACCESS_CODE`).
2. Run `npm run build` locally before deploying.
3. Deploy with `npx vercel --prod --yes`, or push to Git if connected.

## Verification Checklist

Before calling an iteration done:

- `npm test` passes (node --test).
- `npm run build` passes.
- If API changed: smoke `/api/discover-brands` (sourceStatus ok + items > 0) and `/api/assess`.
- If UI changed: open dev server, run profile → scan → assess → export once.
