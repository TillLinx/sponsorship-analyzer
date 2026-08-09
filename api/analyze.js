function promptFor(company) {
  return `你是一个娱乐行业招商顾问，帮助 BD 评估品牌的赞助就绪度。分析「${company}」这家公司。

请基于你已有的公开商业知识、品牌常识和合理行业判断进行分析。不要因为无法实时联网或信息不完整就拒绝分析；如果信息不足，请给出保守但可执行的 BD 假设，并在风险提示里说明不确定性。

严格只输出以下 JSON，不包含任何其他文字或 markdown 标记：
{
  "score": 数字1到10（10=极度就绪），
  "scoreLabel": "一句话评分理由，15字以内",
  "signals": [
    {"type": "融资|人事|品牌|产品", "content": "具体信号描述，30字以内"}
  ],
  "brandStrategy": "品牌当前战略方向，1到2句",
  "targetAudience": "目标消费人群画像，1到2句",
  "timing": "为什么现在是接触好时机，1到2句",
  "approach": "BD切入角度和话术建议，2到3句，具体可操作",
  "redFlags": "潜在风险点，1句，无明显风险就写：暂无明显风险",
  "outreach": {
    "wechat": "微信开场白，80到140字。必须结合该品牌最关键的阶段、动作、人群或品类机会，不要使用通用套话",
    "emailSubject": "邮件标题，20字以内，突出该品牌的具体合作切入点",
    "emailBody": "邮件正文，120到220字。必须提到该品牌的具体 key point、推荐合作方向和一个轻量下一步",
    "referral": "转介绍话术，60到120字。用于请朋友引荐该品牌市场/品牌/商务负责人"
  }
}`;
}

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

function limitString(value, fallback, maxLength) {
  const text = String(value || "").trim();
  return (text || fallback).slice(0, maxLength);
}

function normalizeOutreach(value, approach) {
  const source = value && typeof value === "object" ? value : {};
  const fallbackApproach = limitString(approach, "先用轻量合作资源测试品牌方意向", 120);

  return {
    wechat: limitString(
      source.wechat,
      `你好，我关注到你们品牌近期的动作，感觉可以从「${fallbackApproach}」切入做一次轻量合作尝试，方便简单交流一下吗？`,
      220
    ),
    emailSubject: limitString(source.emailSubject, "一个品牌合作切入想法", 40),
    emailBody: limitString(
      source.emailBody,
      `你好，我关注到你们品牌近期可能存在新的传播或增长窗口。结合目前判断，我建议可以从「${fallbackApproach}」切入，先设计一个轻量合作思路供你参考。如果方便，我可以发一版简短方案。`,
      360
    ),
    referral: limitString(
      source.referral,
      `我最近在看这个品牌，感觉可以从「${fallbackApproach}」切入聊合作。如果你认识他们市场、品牌或商务负责人，方便帮我引荐一下吗？`,
      220
    ),
  };
}

export function normalizeResult(value = {}) {
  const score = Number(value.score);
  const approach = String(value.approach || "暂无切入建议");

  return {
    score: Number.isFinite(score) ? Math.max(1, Math.min(10, Math.round(score))) : 1,
    scoreLabel: limitString(value.scoreLabel, "暂无评分理由", 40),
    signals: Array.isArray(value.signals)
      ? value.signals.slice(0, 6).map((signal) => ({
          type: limitString(signal.type, "品牌", 8),
          content: limitString(signal.content, "", 80),
        }))
      : [],
    brandStrategy: limitString(value.brandStrategy, "暂无品牌战略信息", 360),
    targetAudience: limitString(value.targetAudience, "暂无目标人群信息", 360),
    timing: limitString(value.timing, "暂无时机判断", 360),
    approach,
    redFlags: limitString(value.redFlags, "暂无明显风险", 240),
    outreach: normalizeOutreach(value.outreach, approach),
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.MINIMAX_API_KEY;
  const baseUrl = process.env.MINIMAX_BASE_URL || "https://api.minimaxi.com/v1";
  const model = process.env.MINIMAX_MODEL || "MiniMax-M3";

  if (!apiKey) {
    return res.status(500).json({ error: "Missing MINIMAX_API_KEY" });
  }

  let body = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  } catch {
    return res.status(400).json({ error: "Invalid request body" });
  }

  const company = String(body.company || "").trim();

  if (!company) {
    return res.status(400).json({ error: "Missing company" });
  }

  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "你只返回可解析 JSON，不返回 markdown。所有外联话术必须围绕具体品牌 key point，不要套用泛化模板。" },
          { role: "user", content: promptFor(company) },
        ],
        max_tokens: 1800,
        temperature: 0.4,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({ error: "MiniMax request failed" });
    }

    const content = data?.choices?.[0]?.message?.content;
    const result = normalizeResult(extractJson(content));
    return res.status(200).json({ result });
  } catch {
    return res.status(500).json({ error: "Analysis failed" });
  }
}
