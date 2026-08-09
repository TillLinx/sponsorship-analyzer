# Sponsorship Analyzer

品牌赞助就绪度分析工具。前端是 React + Vite，后端接口是 Vercel Serverless Function，模型调用走 MiniMax OpenAI-compatible chat completions。

Production URL:

- https://sponsorship-analyzer.vercel.app

## Project Map

- `sponsorship_analyzer.jsx`: main app UI, analysis form, lead discovery popover, result view, local favorites drawer.
- `src/main.jsx`: React entry, imports app and global CSS.
- `src/styles.css`: global tokens, typography, base input/button styles.
- `api/analyze.js`: server API, MiniMax request, prompt, JSON parsing and result normalization.
- `api/discover-leads.js`: server API for recent financing lead discovery and optional MiniMax review.
- `api/leadDiscoveryCore.js`: RSS fetching, financing extraction, heuristic lead scoring, model review prompt, and response normalization.
- `public/logo.svg`: page logo and SVG favicon.
- `public/apple-touch-icon.png`: iOS Safari home-screen icon.
- `public/icon-192.png` and `public/icon-512.png`: PWA manifest icons.
- `public/manifest.webmanifest`: PWA metadata.

## Local Development

```bash
npm install
npm run dev
```

Open the local URL shown by Vite.

For local API testing, create `.env.local` from `.env.example` and add a real key. Do not commit real keys.

## Environment Variables

Required:

- `MINIMAX_API_KEY`: MiniMax API key.

Optional:

- `MINIMAX_BASE_URL`: defaults to `https://api.minimaxi.com/v1`.
- `MINIMAX_MODEL`: defaults to `MiniMax-M3`.

The browser calls `/api/analyze` for single-brand analysis and `/api/discover-leads` for recent financing lead discovery. The key is read inside serverless API files and is not exposed to frontend JavaScript.

## Lead Discovery

The intelligent lead popover calls:

```text
POST /api/discover-leads
```

Default request body from the frontend:

```json
{
  "lookbackDays": 3,
  "brandLookbackDays": 14,
  "maxItemsPerSource": 40,
  "useModel": true
}
```

The backend fetches 36Kr and Huxiu RSS feeds, extracts recent financing events, scores sponsor-fit heuristically, and uses MiniMax for final review when `MINIMAX_API_KEY` is available. Without a model key or when model review fails, the endpoint returns deterministic heuristic results with `reviewSource: "heuristic"`.

Detailed implementation notes and the latest handoff record are in `LEAD_DISCOVERY.md`.

## Deploy

Vercel settings:

- Framework Preset: `Vite`
- Build Command: `npm run build`
- Output Directory: `dist`

Deploy flow:

1. Add or update environment variables in Vercel Project Settings.
2. Run `npm run build` locally before deploying.
3. Deploy with `npx vercel --prod --yes`, or push to Git if the project is connected to a repository.

## Common Iterations

Change page layout:

- Edit `sponsorship_analyzer.jsx`.
- Keep major layout styles near the component-level `<style>` block.
- Keep global tokens and base controls in `src/styles.css`.

Change model instructions:

- Edit `promptFor(company)` in `api/analyze.js`.
- Keep the required JSON shape stable unless the frontend is updated at the same time.
- After changing JSON fields, also update `normalizeResult`.

Add a new result field:

1. Add the field to the prompt JSON in `api/analyze.js`.
2. Normalize it in `normalizeResult`.
3. Render it in `sponsorship_analyzer.jsx`.
4. Run `npm run build`.

Change logo or PWA icon:

- Update `public/logo.svg` for the page header and favicon.
- Regenerate `public/apple-touch-icon.png`, `public/icon-192.png`, and `public/icon-512.png` for mobile/PWA.
- iOS may cache old home-screen icons. Delete the old home-screen shortcut and add it again after deployment.

## Verification Checklist

Before calling an iteration done:

- `npm run build` passes.
- `https://sponsorship-analyzer.vercel.app/` returns 200 after deploy.
- If API or prompt changed, test `/api/analyze` with a sample brand.
- If lead discovery changed, test `/api/discover-leads` and check the popover renders summary, source status, links, and lead actions.
- If PWA assets changed, check `/apple-touch-icon.png` and `/manifest.webmanifest` return 200.
