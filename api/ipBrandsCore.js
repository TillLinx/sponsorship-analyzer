import { looksLikeNonBrand } from "./potentialBrandsCore.js";

const TIER_ORDER = { 优先联系: 0, 观察: 1, 暂缓: 2 };

export function ipBrandsPrompt(ip, candidates = []) {
  const payload = candidates.map((candidate) => ({
    id: candidate.id,
    brand: candidate.brand,
    items: candidate.items.map((item) => ({
      id: String(item.id),
      title: item.title,
      sourceName: item.sourceName,
      publishedAt: item.publishedAt || "",
      actionType: item.actionType || "",
    })),
  }));

  return `你是娱乐/内容项目的招商顾问。下面是一个 IP 的简介，以及从营销媒体最近抓到的活跃品牌和他们近期的营销动作。请判断哪些品牌对这个 IP 有合作意向（有营销预算、近期在做动作，且受众、品类或使用场景与 IP 契合）。

判定标准：
- 优先联系：近期动作活跃，且品牌受众、品类或使用场景与 IP 明显契合；
- 观察：动作品类合适但近期动作不足以确认预算，或动作活跃但契合度一般；
- 暂缓：品类/受众不匹配，只有门店或常规上新类弱动作，或不是品牌方。

规则：
1. 事实只能来自输入，不得补充输入之外的融资、人事、销量等。
2. 媒体、代理商、行业机构、榜单不是品牌方：tier 填「暂缓」，whyFit 填「非品牌方」。
3. tier 只能是：优先联系 / 观察 / 暂缓；「优先联系」必须在 evidenceIds 里引用至少 2 条该品牌的动作 id。
4. 每个候选都要返回，id 与输入一致；只输出 JSON，不要 markdown。
5. whyFit 说清「品牌为什么可能想要这个 IP」（受众/场景/品类 + 近期动作），angle 说清具体的合作切入点。

输出格式：
{"results":[{"id":"c1","tier":"优先联系","category":"2-6字品类","whyFit":"为什么这个品牌可能对这个 IP 有合作意向，80字内","angle":"具体的合作切入与开场方向，80字内","evidenceIds":["12","15"]}]}

IP 简介：
${ip}

候选品牌：
${JSON.stringify(payload)}`;
}

function clip(value, max) {
  return String(value ?? "").trim().slice(0, max);
}

export function normalizeIpBrands(value, candidates = []) {
  const byId = new Map();
  const byBrand = new Map();
  for (const item of Array.isArray(value?.results) ? value.results : []) {
    const id = String(item?.id ?? "").trim();
    if (id && !byId.has(id)) byId.set(id, item);
    const key = String(item?.brand || "").trim().toLowerCase();
    if (key && !byBrand.has(key)) byBrand.set(key, item);
  }

  const results = (candidates || []).map((candidate) => {
    const model = byId.get(candidate.id) || byBrand.get(candidate.brand.toLowerCase()) || null;
    const itemIds = new Set(candidate.items.map((item) => String(item.id)));
    const citedIds = (Array.isArray(model?.evidenceIds) ? model.evidenceIds : [])
      .map((id) => String(id))
      .filter((id) => itemIds.has(id));
    const nonBrand = looksLikeNonBrand(candidate.brand);
    let tier = model && Object.hasOwn(TIER_ORDER, model.tier) ? model.tier : "观察";
    if (nonBrand) tier = "暂缓";
    else if (tier === "优先联系" && citedIds.length < 2) tier = "观察";

    const citedItems = candidate.items.filter((item) => citedIds.includes(String(item.id)));
    const evidenceSource = citedItems.length > 0 ? citedItems : candidate.items.slice(0, 2);
    const evidence = evidenceSource.slice(0, 3).map((item, index) => ({
      idx: String(index + 1),
      title: item.title,
      url: item.url,
      sourceName: item.sourceName,
      publishedAt: item.publishedAt || null,
      actionType: item.actionType || null,
    }));

    return {
      brand: candidate.brand,
      tier,
      category: clip(model?.category, 20),
      whyFit: nonBrand ? "非品牌方" : clip(model?.whyFit, 160) || (model ? "" : "模型未返回该品牌的判断。"),
      angle: clip(model?.angle, 160),
      evidence,
      evidenceIds: evidence.map((item) => item.idx),
    };
  });

  return results.sort((a, b) => (TIER_ORDER[a.tier] ?? 9) - (TIER_ORDER[b.tier] ?? 9));
}
