# Lead Discovery Logic

This is the first backend-only version of the "潜在赞助企业线索发现" flow.

## Data Flow

1. Fetch RSS items from:
   - `https://36kr.com/feed`
   - `https://rss.huxiu.com`
2. Keep financing items from the last 3 days.
3. Extract company, round, amount, source, URL, and text snippets.
4. Match funding-use and industry signals.
5. Search recent Tiger Sniff items from the last 14 days for matching company mentions.
6. Score candidates with deterministic rules.
7. If `MINIMAX_API_KEY` exists, send top candidates to the model for final lead review.
8. Return explainable JSON for later frontend rendering.

Current source policy: 36氪 is the only financing source. 虎嗅 is used only as a brand/business dynamics signal source.

## API

Endpoint:

```text
GET /api/discover-leads
POST /api/discover-leads
```

Optional POST body:

```json
{
  "lookbackDays": 3,
  "brandLookbackDays": 14,
  "maxItemsPerSource": 40,
  "useModel": true
}
```

Response shape:

```json
{
  "generatedAt": "2026-06-12T00:00:00.000Z",
  "lookbackDays": 3,
  "brandLookbackDays": 14,
  "sourceStatus": [],
  "reviewSource": "model",
  "modelError": null,
  "summary": "string",
  "leads": [],
  "candidates": []
}
```

## Heuristic Score

The rule score is 1-100:

- Financing strength: amount, round, repeated events.
- Brand intent: brand building, marketing, user growth, channels, new products, overseas expansion, stores, commercialization, exposure.
- Industry fit: B2C and consumer-facing categories.
- Source confidence: multiple sources.
- Negative signals: R&D-only use, clinical work, factory/production line, supply chain, compliance, debt, low-exposure B2B categories.

Thresholds:

- `high`: 70+
- `medium`: 50-69
- `low`: below 50

## Model Prompt

The prompt is generated in `api/leadDiscoveryCore.js` by `leadReviewPrompt(...)`. It tells the model:

- Treat recent financing as a budget window, not proof of sponsorship intent.
- Raise priority when funding use mentions brand, marketing, growth, channels, new products, overseas expansion, stores, commercialization, exposure.
- Prefer B2C companies in consumer, auto, smart hardware, food and beverage, beauty, sports and outdoor, pet and maternity, education, travel, local life, content, and entertainment.
- Lower priority when funding is mainly for R&D, clinical work, production lines, supply chain, compliance, debt, or bottom-layer technology.
- Do not invent facts, amounts, funding use, source URLs, or brand dynamics outside the input.
- Return strict JSON only.

## Handoff - 2026-06-12

Implemented:

- Backend lead discovery endpoint: `api/discover-leads.js`.
- Shared lead discovery logic: `api/leadDiscoveryCore.js`.
- Frontend floating lead discovery popover in `sponsorship_analyzer.jsx`.
- Lead discovery button now uses the same launcher base style as favorites.
- Opening the lead discovery popover triggers a fresh discovery request.
- README project map and lead discovery notes were updated.

Last successful production deployment:

- Production URL: `https://sponsorship-analyzer.vercel.app`
- Vercel inspect URL: `https://vercel.com/tilllind-s-projects/sponsorship-analyzer/65XLHhwk28KwXrAyp4Cm3TixMJz8`
- Smoke result at that time: home page returned 200, `/api/discover-leads` returned 200 with `reviewSource: "heuristic"` and zero leads.

Local-only change not yet deployed:

- `heuristicLeadReview(...)` now uses a separate empty-candidate summary:
  - Empty candidates: current financing window did not produce sponsor-fit leads.
  - Non-empty heuristic fallback: AI review was not triggered and rule scores are shown.

Important runtime behavior:

- MiniMax review only runs when `useModel` is true and the backend has at least one candidate.
- If `candidates.length === 0`, no payload is sent to MiniMax. This does not indicate a missing MiniMax API key.
- Brand analysis can still work normally while lead discovery returns heuristic empty results.

Blocked verification:

- `node --check api/leadDiscoveryCore.js` was not run after the final local-only text patch.
- `npm run build` was not run after the final local-only text patch.
- The final local-only text patch was not deployed.
- Reason: Codex approval review repeatedly returned upstream `502 Bad Gateway` for escalated command execution.

Next iteration checklist:

1. Re-run `node --check api/leadDiscoveryCore.js`.
2. Re-run `node --check api/discover-leads.js`.
3. Re-run `npm run build`.
4. Deploy with `npx vercel --prod --yes`.
5. Check `https://sponsorship-analyzer.vercel.app/`.
6. Check `/api/discover-leads` and confirm the popover shows the updated empty-candidate message.

Potential follow-ups:

- Add frontend controls for lookback window and max source items.
- Add backend diagnostics for raw financing events, candidate count, and filtered-out counts.
- Consider returning top recent financing events even when sponsor-fit score is below the lead threshold.
- Add more financing sources if 36Kr RSS produces too few candidates.
