const FACTS = [
  ["当前营销重点", "brandStrategy"],
  ["目标人群", "targetAudience"],
  ["时机窗口", "timing"],
  ["风险与不确定", "redFlags"],
];

const TIERS = ["优先联系", "观察", "暂缓"];

function pad2(value) {
  return String(value).padStart(2, "0");
}

export function formatUtc8(iso) {
  const date = iso ? new Date(iso) : new Date();
  const shifted = new Date(date.getTime() + 8 * 3600 * 1000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())} ${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())} (UTC+8)`;
}

export function buildBrandShareText(data) {
  const result = data?.result || {};
  const lines = [`赞助意愿研判 · ${result.brand || data?.brand || ""}`.trim()];
  if (data?.checkedAt) lines.push(`数据时点：${formatUtc8(data.checkedAt)}`);

  const insufficient =
    result.desireLevel === "不足" || result.desireScore === null || result.desireScore === undefined;
  if (insufficient) {
    lines.push(`评分：未出分（证据${result.evidenceLevel || "不足"}）`);
    lines.push("近 90 天未查到可核实的公开营销动作，未生成切入角度与话术。");
    return lines.join("\n");
  }

  lines.push(`评分：${result.desireScore} / 10 · ${result.desireLevel}意愿 · 证据${result.evidenceLevel || "未评估"}`);
  if (result.scoreLabel) lines.push(`一句话判断：${result.scoreLabel}`);

  const signals = Array.isArray(result.signals) ? result.signals : [];
  lines.push("", "近期动作与信号");
  if (signals.length === 0) {
    lines.push("未查到可以确认的近期动作。");
  } else {
    signals.forEach((signal, index) => {
      const meta = [signal.source, signal.verified ? "已核验" : "未核验"].filter(Boolean).join("，");
      lines.push(
        `${index + 1}. ${signal.date || "日期未知"}｜${signal.type || "其他"}｜${signal.content}${meta ? `（${meta}）` : ""}`
      );
      if (signal.url) lines.push(`   ${signal.url}`);
    });
  }

  const facts = FACTS.map(([label, key]) => [label, result[key]]).filter(
    ([, text]) => text && text !== "未查到"
  );
  if (facts.length > 0) {
    lines.push("", "判断依据");
    for (const [label, text] of facts) lines.push(`${label}：${text}`);
  }

  if (result.approach && result.approach !== "未查到") {
    lines.push("", `切入角度：${result.approach}`);
  }

  return lines.join("\n");
}

export function buildPotentialShareText(data) {
  const results = Array.isArray(data?.results) ? data.results : [];
  const lines = ["潜在品牌扫描"];
  if (data?.generatedAt) lines.push(`扫描时点：${formatUtc8(data.generatedAt)}`);

  const countOf = (tier) => results.filter((item) => item.tier === tier).length;
  lines.push(
    `扫描 ${data?.itemCount ?? results.length} 条 · 识别 ${data?.brandCount ?? 0} 个品牌 · 候选 ${results.length} 个（${TIERS.map(
      (tier) => `${tier} ${countOf(tier)}`
    ).join(" · ")}）`
  );

  const sources = Array.isArray(data?.sourceStatus) ? data.sourceStatus : [];
  if (sources.length > 0) {
    lines.push(
      `来源：${sources
        .map((source) => (source.ok ? `${source.name} ${source.itemCount} 条` : `${source.name} 不可用`))
        .join(" · ")}`
    );
  }

  const main = results.filter((item) => item.tier !== "暂缓");
  const paused = results.filter((item) => item.tier === "暂缓");

  if (main.length === 0) lines.push("", "本次没有筛出优先联系或观察的品牌。");

  for (const item of main) {
    lines.push("", `【${item.tier}】${item.brand}${item.category ? `（${item.category}）` : ""}`);
    if (item.whyNow) lines.push(`为什么现在：${item.whyNow}`);
    if (item.angle) lines.push(`切入：${item.angle}`);
    const evidence = Array.isArray(item.evidence) ? item.evidence : [];
    evidence.forEach((entry, index) => {
      const meta = [entry.sourceName, entry.publishedAt].filter(Boolean).join(" · ");
      lines.push(`#${entry.idx || index + 1} ${entry.title}${meta ? `（${meta}）` : ""}`);
      if (entry.url) lines.push(`   ${entry.url}`);
    });
  }

  if (paused.length > 0) {
    lines.push("", `另有 ${paused.length} 个暂缓（非品牌方或信号不足）：${paused.map((item) => item.brand).join("、")}`);
  }

  return lines.join("\n");
}
