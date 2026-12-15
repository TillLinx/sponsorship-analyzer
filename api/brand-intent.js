import { applyGuards, errorBody } from "./guard.js";
import { callModel, extractJson, ModelError } from "./model.js";
import { brandIntentPrompt, normalizeBrandIntent, searchBrandEvidence } from "./brandIntentCore.js";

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

  const brand = String(body.brand || "").trim().slice(0, 40);
  if (!brand) return res.status(400).json(errorBody("invalid_input", "请输入品牌名"));

  let evidence;
  try {
    evidence = await searchBrandEvidence(brand);
  } catch {
    evidence = { items: [], sourceStatus: [], degraded: true };
  }

  let content;
  try {
    content = await callModel({
      messages: [
        { role: "system", content: "你只输出可解析 JSON，不返回 markdown。只基于检索结果和输入证据，不编造。" },
        { role: "user", content: brandIntentPrompt({ brand, evidence: evidence.items }) },
      ],
      maxTokens: 1800,
      temperature: 0.2,
      timeoutMs: 42000,
      webSearch: true,
      // Bailian freshness accepts only 7/30/180/365; the prompt enforces the 90-day cutoff.
      searchOptions: { forced_search: true, freshness: 180 },
    });
  } catch (error) {
    if (error instanceof ModelError && error.code === "missing_key") {
      return res.status(500).json(errorBody("missing_key", error.message));
    }
    const code = error instanceof ModelError ? error.code : "model_failed";
    const status = code === "model_timeout" ? 504 : 502;
    return res.status(status).json(errorBody(code, error?.message || "模型调用失败"));
  }

  let value;
  try {
    value = extractJson(content);
  } catch {
    return res.status(502).json(errorBody("model_failed", "模型返回格式无法解析"));
  }

  const result = normalizeBrandIntent(value, { brand, evidence: evidence.items });
  return res.status(200).json({
    checkedAt: new Date().toISOString(),
    brand,
    result,
    evidence: evidence.items,
    sourceStatus: evidence.sourceStatus,
    degraded: evidence.degraded,
    webSearch: { requested: true, evaluateDays: 90, freshnessDays: 180 },
  });
}
