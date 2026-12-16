import { readEnv } from "./env.js";
import { callModel, extractJson, ModelError } from "./model.js";
import { brandReviewPrompt, discoverBrandActions, normalizeBrandReview } from "./discoverBrandsCore.js";

export async function discoverAndReviewBrands({ maxReviewItems = 90, chunkSize = 30 } = {}) {
  const discovery = await discoverBrandActions();
  let items = discovery.items;
  let reviewSource = "none";

  if (items.length > 0 && readEnv("BAILIAN_API_KEY")) {
    const targets = items.slice(0, maxReviewItems);
    const chunks = [];
    for (let i = 0; i < targets.length; i += chunkSize) {
      chunks.push(targets.slice(i, i + chunkSize));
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
    settled.forEach((result) => {
      if (result.status !== "fulfilled") {
        if (result.reason instanceof ModelError && result.reason.code === "model_timeout") timedOut = true;
        return;
      }
      try {
        items = normalizeBrandReview(extractJson(result.value), items);
        successes += 1;
      } catch {
        // skip malformed chunk output
      }
    });

    reviewSource = successes === chunks.length ? "model" : successes > 0 ? "partial" : timedOut ? "timeout" : "error";
  }

  return { discovery, items, reviewSource };
}
