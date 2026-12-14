import { applyGuards, errorBody } from "./guard.js";
import { assessPrompt, normalizeAssessResults, validateAssessRequest } from "./assessCore.js";
import { callModel, extractJson, ModelError } from "./model.js";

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

  const validated = validateAssessRequest(body);
  if (validated.error) {
    return res.status(400).json(errorBody("invalid_input", validated.error));
  }

  const { profile, candidates, cooperated } = validated;
  const withEvidence = candidates.filter((candidate) => candidate.evidence.length > 0);

  let modelValue = null;
  if (withEvidence.length > 0) {
    if (!process.env.MINIMAX_API_KEY) {
      return res.status(500).json(errorBody("missing_key", "MINIMAX_API_KEY 未配置"));
    }
    try {
      const content = await callModel({
        messages: [
          {
            role: "system",
            content: "你只输出可解析 JSON，不返回 markdown。不得补充输入之外的任何事实。",
          },
          { role: "user", content: assessPrompt({ profile, candidates: withEvidence }) },
        ],
        maxTokens: 3000,
        temperature: 0.2,
      });
      modelValue = extractJson(content);
    } catch (error) {
      const code = error instanceof ModelError ? error.code : "model_failed";
      const status = code === "model_timeout" ? 504 : code === "missing_key" ? 500 : 502;
      return res.status(status).json(errorBody(code, error?.message || "模型调用失败"));
    }
  }

  const results = normalizeAssessResults(modelValue, { profile, candidates, cooperated });
  return res.status(200).json({ assessedAt: new Date().toISOString(), results });
}
