const MAX_CANDIDATE_BRANDS = 10;
const MAX_ITEMS_PER_BRAND = 4;
const TIER_ORDER = { 优先联系: 0, 观察: 1, 暂缓: 2 };
const DAY_MS = 86400000;
const ACTION_WEIGHTS = { 代言: 7, 联名: 6, 新品: 5, campaign: 4, 出海: 3, 门店: 2, 其他: 1 };
const NON_BRAND_NAMES = ["数英", "广告门", "socialbeta", "梅花网"];
const NON_BRAND_SUFFIX = /(广告公司|广告代理|代理商|公关公司|营销机构|传媒|媒体|周刊|日报|时报|新闻网|研究院|研究所|协会|榜单|机构)$/;

export function brandKey(value) {
  return String(value || "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

export function looksLikeNonBrand(value) {
  const key = brandKey(value);
  if (!key) return false;
  if (NON_BRAND_NAMES.some((name) => key.includes(name))) return true;
  return NON_BRAND_SUFFIX.test(key);
}

function recencyWeight(publishedAt, now) {
  if (!publishedAt) return 0.5;
  const time = Date.parse(publishedAt);
  if (!Number.isFinite(time)) return 0.5;
  const days = (now.getTime() - time) / DAY_MS;
  if (days <= 7) return 1;
  if (days <= 14) return 0.7;
  if (days <= 30) return 0.4;
  return 0.2;
}

function normalizeUrlKey(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const path = url.pathname.replace(/\/+$/, "");
    return `${host}${path}`;
  } catch {
    return "";
  }
}

function normalizeTitleKey(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function titleBigrams(value) {
  const grams = new Set();
  for (let i = 0; i < value.length - 1; i += 1) grams.add(value.slice(i, i + 2));
  return grams;
}

function similarTitles(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length < 8 || b.length < 8) return false;
  const gramsA = titleBigrams(a);
  const gramsB = titleBigrams(b);
  if (gramsA.size === 0 || gramsB.size === 0) return false;
  let shared = 0;
  for (const gram of gramsA) if (gramsB.has(gram)) shared += 1;
  return shared / (gramsA.size + gramsB.size - shared) >= 0.75;
}

export function dedupeBrandItems(items = []) {
  const kept = [];
  const urls = new Set();
  const titles = [];
  for (const item of items) {
    const urlKey = normalizeUrlKey(item?.url);
    const titleKey = normalizeTitleKey(item?.title);
    if (urlKey && urls.has(urlKey)) continue;
    if (titleKey && titles.some((previous) => similarTitles(previous, titleKey))) continue;
    if (urlKey) urls.add(urlKey);
    if (titleKey) titles.push(titleKey);
    kept.push(item);
  }
  return kept;
}

function sortByDateDesc(items) {
  return [...items].sort((a, b) => {
    if (a.publishedAt && b.publishedAt) {
      if (a.publishedAt === b.publishedAt) return 0;
      return a.publishedAt < b.publishedAt ? 1 : -1;
    }
    if (a.publishedAt) return -1;
    if (b.publishedAt) return 1;
    return 0;
  });
}

function groupBrandItems(items) {
  const rawGroups = new Map();
  for (const item of items || []) {
    const display = String(item.brand || "").trim();
    const key = brandKey(display);
    if (!key) continue;
    if (!rawGroups.has(key)) rawGroups.set(key, { variants: new Map(), items: [] });
    const group = rawGroups.get(key);
    group.variants.set(display, (group.variants.get(display) || 0) + 1);
    group.items.push(item);
  }

  const groups = new Map();
  const sortedKeys = [...rawGroups.keys()].sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  for (const key of sortedKeys) {
    const group = rawGroups.get(key);
    let targetKey = null;
    for (const existingKey of groups.keys()) {
      if (existingKey.length >= 2 && key.length - existingKey.length <= 4 && key.startsWith(existingKey)) {
        if (!targetKey || existingKey.length > targetKey.length) targetKey = existingKey;
      }
    }
    const target = targetKey ? groups.get(targetKey) : null;
    if (target) {
      for (const [name, count] of group.variants) {
        target.variants.set(name, (target.variants.get(name) || 0) + count);
      }
      target.items.push(...group.items);
    } else {
      groups.set(key, { variants: new Map(group.variants), items: [...group.items] });
    }
  }

  return [...groups.values()].map((group) => {
    const brand = [...group.variants.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
    const sorted = sortByDateDesc(dedupeBrandItems(group.items));
    return {
      brand,
      items: sorted.map((item) => ({ ...item, brand })),
    };
  });
}

function scoreItems(items, now) {
  return items.slice(0, MAX_ITEMS_PER_BRAND).reduce((sum, item) => {
    const weight = ACTION_WEIGHTS[item.actionType] ?? ACTION_WEIGHTS.其他;
    return sum + weight * recencyWeight(item.publishedAt, now);
  }, 0);
}

export function pickCandidateBrands(items = [], { maxBrands = MAX_CANDIDATE_BRANDS, now = new Date() } = {}) {
  const reference = now instanceof Date ? now : new Date();
  const ranked = groupBrandItems(items).map((group) => ({
    brand: group.brand,
    items: group.items,
    score: scoreItems(group.items, reference),
    dated: group.items.some((item) => item.publishedAt) ? 0 : 1,
    latest: group.items.find((item) => item.publishedAt)?.publishedAt || "",
  }));

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.dated !== b.dated) return a.dated - b.dated;
    if (a.latest !== b.latest) return a.latest < b.latest ? 1 : -1;
    return 0;
  });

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
3. tier 只能是：优先联系 / 观察 / 暂缓；「优先联系」必须在 evidenceIds 里引用至少 2 条该品牌的动作证据，且动作有分量（代言 / 联名 / 新品 / 大型 campaign）；只有 1 条证据、或只有门店与常规上新类弱动作的，填「观察」。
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
      whyNow: nonBrand ? "非品牌方" : clip(model?.whyNow, 160) || (model ? "" : "模型未返回该品牌的判断。"),
      angle: clip(model?.angle, 160),
      evidence,
      evidenceIds: evidence.map((item) => item.idx),
    };
  });

  return results.sort((a, b) => (TIER_ORDER[a.tier] ?? 9) - (TIER_ORDER[b.tier] ?? 9));
}
