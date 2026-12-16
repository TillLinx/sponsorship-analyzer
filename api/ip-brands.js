import { applyGuards, errorBody } from "./guard.js";
import { readEnv } from "./env.js";
import { callModel, extractJson, ModelError } from "./model.js";
import { discoverAndReviewBrands } from "./brandDiscovery.js";
import { ipBrandsPrompt, normalizeIpBrands } from "./ipBrandsCore.js";
import { pickCandidateBrands } from "./potentialBrandsCore.js";

const MAX_IP_CHARS = 600;
const MAX_IP_CANDIDATE_BRANDS = 20;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json(errorBody("invalid_input", "Method not allowed"));
  }
  if (!applyGuards(req, res)) return;

  let body;
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  } catch {
    return res.status(400).json(errorBody("invalid_input", "请求体不是合法 JSON"));
  }

  const ip = String(body.ip || "").trim().slice(0, MAX_IP_CHARS);
  if (ip.length < 2) {
    return res.status(400).json(errorBody("invalid_input", "请描述你的 IP（类型、受众、时间或想要的合作形式）"));
  }

  const { discovery, items, reviewSource } = await discoverAndReviewBrands();
  const candidates = pickCandidateBrands(items, { maxBrands: MAX_IP_CANDIDATE_BRANDS });
  let results = [];
  let analysisSource = "none";

  if (candidates.length > 0 && readEnv("BAILIAN_API_KEY")) {
    try {
      const content = await callModel({
        messages: [
          { role: "system", content: "你只输出可解析 JSON，不返回 markdown。不得补充输入之外的任何事实。" },
          { role: "user", content: ipBrandsPrompt(ip, candidates) },
        ],
        maxTokens: 2600,
        temperature: 0.2,
      });
      results = normalizeIpBrands(extractJson(content), candidates);
      analysisSource = "model";
    } catch (error) {
      analysisSource = error instanceof ModelError && error.code === "model_timeout" ? "timeout" : "error";
      results = normalizeIpBrands({ results: [] }, candidates);
    }
  } else if (candidates.length > 0) {
    results = normalizeIpBrands({ results: [] }, candidates);
  }

  const brands = new Set(items.filter((item) => item.brand).map((item) => item.brand));

  return res.status(200).json({
    generatedAt: discovery.generatedAt,
    ip,
    sourceStatus: discovery.sourceStatus,
    degraded: discovery.degraded,
    reviewSource,
    analysisSource,
    itemCount: items.length,
    brandCount: brands.size,
    results,
  });
}
