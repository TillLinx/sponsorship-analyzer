import {
  discoverFinancingLeads,
  heuristicLeadReview,
  leadReviewPrompt,
  normalizeLeadReview,
} from "./leadDiscoveryCore.js";

function extractJson(text) {
  const cleaned = String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/```json|```/g, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) throw new Error("Model returned non-JSON content");
    return JSON.parse(cleaned.slice(start, end + 1));
  }
}

export default async function handler(req, res) {
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  let body = {};
  if (req.method === "POST") {
    try {
      body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    } catch {
      return res.status(400).json({ error: "Invalid request body" });
    }
  }

  const apiKey = process.env.MINIMAX_API_KEY;
  const baseUrl = process.env.MINIMAX_BASE_URL || "https://api.minimaxi.com/v1";
  const model = process.env.MINIMAX_MODEL || "MiniMax-M3";
  const useModel = body.useModel !== false && Boolean(apiKey);

  try {
    const discovery = await discoverFinancingLeads({
      lookbackDays: body.lookbackDays,
      brandLookbackDays: body.brandLookbackDays,
      maxItemsPerSource: body.maxItemsPerSource,
    });

    let review = heuristicLeadReview(discovery.candidates);
    let reviewSource = "heuristic";
    let modelError = null;

    if (useModel && discovery.candidates.length) {
      try {
        const prompt = leadReviewPrompt(discovery);
        const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: "你只返回可解析 JSON，不返回 markdown，不编造输入之外的信息。" },
              { role: "user", content: prompt },
            ],
            max_tokens: 2200,
            temperature: 0.3,
          }),
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          modelError = {
            status: response.status,
            message: "MiniMax request failed",
          };
        } else {
          review = normalizeLeadReview(extractJson(data?.choices?.[0]?.message?.content), discovery.candidates);
          reviewSource = "model";
        }
      } catch (error) {
        modelError = {
          message: String(error?.message || error),
        };
      }
    }

    return res.status(200).json({
      generatedAt: discovery.generatedAt,
      lookbackDays: discovery.lookbackDays,
      brandLookbackDays: discovery.brandLookbackDays,
      sourceStatus: discovery.sources,
      reviewSource,
      modelError,
      summary: review.summary,
      leads: review.leads,
      candidates: discovery.candidates,
    });
  } catch {
    return res.status(500).json({ error: "Lead discovery failed" });
  }
}
