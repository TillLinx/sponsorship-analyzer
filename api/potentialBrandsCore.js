const ACTION_PRIORITY = ["代言", "联名", "新品", "campaign", "出海", "门店", "其他"];
const MAX_CANDIDATE_BRANDS = 10;
const MAX_ITEMS_PER_BRAND = 4;
const TIER_ORDER = { 优先联系: 0, 观察: 1, 暂缓: 2 };

export function pickCandidateBrands(items = [], { maxBrands = MAX_CANDIDATE_BRANDS } = {}) {
  const byBrand = new Map();
  for (const item of items || []) {
    const brand = String(item.brand || "").trim();
    if (!brand) continue;
    if (!byBrand.has(brand)) byBrand.set(brand, []);
    byBrand.get(brand).push(item);
  }

  const ranked = [...byBrand.entries()].map(([brand, brandItems]) => {
    const sorted = [...brandItems].sort((a, b) => {
      if (a.publishedAt && b.publishedAt) return a.publishedAt < b.publishedAt ? 1 : -1;
      if (a.publishedAt) return -1;
      if (b.publishedAt) return 1;
      return 0;
    });
    const ranks = sorted.map((item) => {
      const index = ACTION_PRIORITY.indexOf(item.actionType);
      return index === -1 ? ACTION_PRIORITY.length : index;
    });
    return {
      brand,
      items: sorted,
      rank: Math.min(...ranks),
      dated: sorted.some((item) => item.publishedAt) ? 0 : 1,
    };
  });

  ranked.sort((a, b) => a.rank - b.rank || a.dated - b.dated);
  return ranked.slice(0, maxBrands).map((entry, index) => ({
    id: `c${index + 1}`,
    brand: entry.brand,
    items: entry.items.slice(0, MAX_ITEMS_PER_BRAND),
  }));
}

export function potentialBrandsPrompt(candidates = []) {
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

  return `下面是从营销媒体最近抓到的品牌动作。请判断其中哪些是值得联系的潜在赞助品牌（近期有营销动作、面向消费者、可能有赞助/联名预算）。

规则：
1. 事实只能来自输入，不得补充输入之外的融资、人事、销量等。
2. 媒体、代理商、行业机构、榜单不是品牌方：tier 填「暂缓」，whyNow 填「非品牌方」。
3. tier 只能是：优先联系 / 观察 / 暂缓；「优先联系」必须在 evidenceIds 里引用至少一条该品牌的动作 id。
4. 每个候选都要返回，id 与输入一致；只输出 JSON，不要 markdown。

输出格式：
{"results":[{"id":"c1","tier":"优先联系","category":"2-6字品类","whyNow":"为什么现在值得联系，80字内","angle":"适合的赞助/合作切入，80字内","evidenceIds":["1"]}]}

输入：
${JSON.stringify(payload)}`;
}

function clip(value, max) {
  return String(value ?? "").trim().slice(0, max);
}

export function normalizePotentialBrands(value, candidates = []) {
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
    let tier = model && Object.hasOwn(TIER_ORDER, model.tier) ? model.tier : "观察";
    if (tier === "优先联系" && citedIds.length === 0) tier = "观察";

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
      whyNow: clip(model?.whyNow, 160) || (model ? "" : "模型未返回该品牌的判断。"),
      angle: clip(model?.angle, 160),
      evidence,
      evidenceIds: evidence.map((item) => item.idx),
    };
  });

  return results.sort((a, b) => (TIER_ORDER[a.tier] ?? 9) - (TIER_ORDER[b.tier] ?? 9));
}
