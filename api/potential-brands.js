import { applyGuards, errorBody } from "./guard.js";
import { readEnv } from "./env.js";
import { callModel, extractJson, ModelError } from "./model.js";
import { discoverAndReviewBrands } from "./brandDiscovery.js";
import { normalizePotentialBrands, pickCandidateBrands, potentialBrandsPrompt } from "./potentialBrandsCore.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json(errorBody("invalid_input", "Method not allowed"));
  }
  if (!applyGuards(req, res)) return;

  const { discovery, items, reviewSource } = await discoverAndReviewBrands();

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
