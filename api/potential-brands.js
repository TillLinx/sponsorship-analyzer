import { applyGuards, errorBody } from "./guard.js";
import { readEnv } from "./env.js";
import { callModel, extractJson, ModelError } from "./model.js";
import { brandReviewPrompt, discoverBrandActions, normalizeBrandReview } from "./discoverBrandsCore.js";
import { normalizePotentialBrands, pickCandidateBrands, potentialBrandsPrompt } from "./potentialBrandsCore.js";

const REVIEW_CHUNK_SIZE = 30;
const MAX_REVIEW_ITEMS = 90;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json(errorBody("invalid_input", "Method not allowed"));
  }
  if (!applyGuards(req, res)) return;

  const discovery = await discoverBrandActions();
  let items = discovery.items;
  let reviewSource = "none";
  const reviewedIds = new Set();

  if (items.length > 0 && readEnv("BAILIAN_API_KEY")) {
    const targets = items.slice(0, MAX_REVIEW_ITEMS);
    const chunks = [];
    for (let i = 0; i < targets.length; i += REVIEW_CHUNK_SIZE) {
      chunks.push(targets.slice(i, i + REVIEW_CHUNK_SIZE));
    }

    const settled = await Promise.allSettled(
      chunks.map((chunk) =>
        callModel({
          messages: [
            {
              role: "system",
              content: "你只返回可解析 JSON，不返回 markdown。只做整理，不补充标题之外的事实。",
            },
            { role: "user", content: brandReviewPrompt(chunk) },
          ],
          maxTokens: 2200,
          temperature: 0.1,
        })
      )
    );

    let successes = 0;
    let timedOut = false;
    settled.forEach((result, index) => {
      if (result.status !== "fulfilled") {
        if (result.reason instanceof ModelError && result.reason.code === "model_timeout") timedOut = true;
        return;
      }
      try {
        items = normalizeBrandReview(extractJson(result.value), items);
        for (const item of chunks[index]) reviewedIds.add(item.id);
        successes += 1;
      } catch {
        // skip malformed chunk output
      }
    });

    reviewSource = successes === chunks.length ? "model" : successes > 0 ? "partial" : timedOut ? "timeout" : "error";
  }

  const candidates = pickCandidateBrands(items);
  let results = [];
  let analysisSource = "none";

  if (candidates.length > 0 && readEnv("BAILIAN_API_KEY")) {
    try {
      const content = await callModel({
        messages: [
          { role: "system", content: "你只输出可解析 JSON，不返回 markdown。不得补充输入之外的任何事实。" },
          { role: "user", content: potentialBrandsPrompt(candidates) },
        ],
        maxTokens: 1800,
        temperature: 0.2,
      });
      results = normalizePotentialBrands(extractJson(content), candidates);
      analysisSource = "model";
    } catch (error) {
      analysisSource = error instanceof ModelError && error.code === "model_timeout" ? "timeout" : "error";
      results = normalizePotentialBrands({ results: [] }, candidates);
    }
  } else if (candidates.length > 0) {
    results = normalizePotentialBrands({ results: [] }, candidates);
  }

  const brands = new Set(items.filter((item) => item.brand).map((item) => item.brand));

  return res.status(200).json({
    generatedAt: discovery.generatedAt,
    sourceStatus: discovery.sourceStatus,
    degraded: discovery.degraded,
    reviewSource,
    analysisSource,
    itemCount: items.length,
    brandCount: brands.size,
    results,
  });
}
