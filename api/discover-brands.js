import { applyGuards, errorBody } from "./guard.js";
import { brandReviewPrompt, discoverBrandActions, normalizeBrandReview } from "./discoverBrandsCore.js";
import { callModel, extractJson, ModelError } from "./model.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json(errorBody("invalid_input", "Method not allowed"));
  }
  if (!applyGuards(req, res)) return;

  const discovery = await discoverBrandActions();
  let reviewSource = "none";
  let items = discovery.items;

  if (items.length > 0 && process.env.MINIMAX_API_KEY) {
    try {
      const content = await callModel({
        messages: [
          {
            role: "system",
            content: "你只返回可解析 JSON，不返回 markdown。只做整理，不补充标题之外的事实。",
          },
          { role: "user", content: brandReviewPrompt(items) },
        ],
        maxTokens: 2200,
        temperature: 0.1,
      });
      items = normalizeBrandReview(extractJson(content), items);
      reviewSource = "model";
    } catch (error) {
      reviewSource = error instanceof ModelError && error.code === "model_timeout" ? "timeout" : "error";
    }
  }

  return res.status(200).json({
    generatedAt: discovery.generatedAt,
    sourceStatus: discovery.sourceStatus,
    degraded: discovery.degraded,
    reviewSource,
    items,
  });
}
