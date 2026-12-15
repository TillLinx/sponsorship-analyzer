const CAPS = {
  name: 60,
  short: 40,
  long: 300,
  exclusiveItem: 20,
  maxExclusives: 10,
  brand: 40,
  maxCandidates: 8,
  maxEvidence: 6,
  reason: 200,
  maxReasons: 3,
};

export const TIERS = ["值得接触", "观察", "排除", "证据不足"];
const TIER_RANK = { 值得接触: 0, 观察: 1, 排除: 2, 证据不足: 3 };
const LEVELS = ["高", "中", "低"];
const MODEL_TIERS = ["值得接触", "观察", "排除"];

function clip(value, max) {
  return String(value ?? "").trim().slice(0, max);
}

export function normalizeProfile(input = {}) {
  const rawExclusives = Array.isArray(input.exclusives)
    ? input.exclusives
    : String(input.exclusives || "").split(/[,，、]/);

  return {
    name: clip(input.name, CAPS.name),
    type: clip(input.type, CAPS.short),
    city: clip(input.city, CAPS.short),
    schedule: clip(input.schedule, CAPS.short),
    audience: clip(input.audience, CAPS.long),
    scale: clip(input.scale, CAPS.long),
    rights: clip(input.rights, CAPS.long),
    exclusives: rawExclusives
      .map((item) => clip(item, CAPS.exclusiveItem))
      .filter(Boolean)
      .slice(0, CAPS.maxExclusives),
  };
}

export function validateAssessRequest(body = {}) {
  const profile = normalizeProfile(body.profile);
  if (!profile.name) return { error: "缺少项目名" };

  const rawCandidates = Array.isArray(body.candidates) ? body.candidates : [];
  if (rawCandidates.length === 0) return { error: "至少需要一个候选品牌" };
  if (rawCandidates.length > CAPS.maxCandidates) {
    return { error: `候选品牌最多 ${CAPS.maxCandidates} 个` };
  }

  const candidates = [];
  for (const raw of rawCandidates) {
    const brand = clip(raw?.brand, CAPS.brand);
    if (!brand) return { error: "品牌名不能为空" };

    const rawEvidence = Array.isArray(raw?.evidence) ? raw.evidence.slice(0, CAPS.maxEvidence) : [];
    const evidence = rawEvidence
      .map((item) => ({
        title: clip(item?.title, 200),
        url: clip(item?.url, 500),
        sourceName: clip(item?.sourceName, 40),
        publishedAt: item?.publishedAt ? clip(item.publishedAt, 20) : null,
      }))
      .filter((item) => item.title && item.url)
      .map((item, index) => ({ idx: String(index + 1), ...item }));

    candidates.push({ brand, evidence });
  }

  const cooperated = (Array.isArray(body.cooperated) ? body.cooperated : [])
    .map((item) => clip(item, CAPS.brand))
    .filter(Boolean)
    .slice(0, 200);

  return { profile, candidates, cooperated };
}

export function timingLevel(evidence, now = new Date()) {
  const dates = (evidence || [])
    .map((item) => (item?.publishedAt ? new Date(item.publishedAt) : null))
    .filter((date) => date && !Number.isNaN(date.getTime()));
  if (!dates.length) return "未知";

  const newest = Math.max(...dates.map((date) => date.getTime()));
  const days = (now.getTime() - newest) / 86400000;
  return days <= 7 ? "近期" : "偏旧";
}

export function matchesExclusive(category, exclusives) {
  const normalizedCategory = String(category || "").trim().toLowerCase();
  if (!normalizedCategory) return null;
  for (const word of exclusives || []) {
    const normalizedWord = String(word || "").trim().toLowerCase();
    if (!normalizedWord) continue;
    if (normalizedCategory.includes(normalizedWord) || normalizedWord.includes(normalizedCategory)) {
      return word;
    }
  }
  return null;
}

export function isCooperated(brand, cooperated) {
  const target = String(brand || "").trim().toLowerCase();
  if (!target) return false;
  return (cooperated || []).some((item) => String(item || "").trim().toLowerCase() === target);
}

function normalizeLevel(value) {
  const level = clip(value?.level, 4);
  return LEVELS.includes(level) ? level : "未知";
}

function normalizeOutreach(value) {
  if (!value || typeof value !== "object") return null;
  const outreach = {
    wechat: clip(value.wechat, 220),
    emailSubject: clip(value.emailSubject, 40),
    emailBody: clip(value.emailBody, 360),
    referral: clip(value.referral, 220),
  };
  return Object.values(outreach).some(Boolean) ? outreach : null;
}

export function assessPrompt({ profile, candidates }) {
  const profileForPrompt = {};
  for (const [key, value] of Object.entries(profile || {})) {
    const empty = Array.isArray(value) ? value.length === 0 : !String(value ?? "").trim();
    profileForPrompt[key] = empty ? "未填" : value;
  }

  const payload = {
    profile: profileForPrompt,
    candidates: candidates.map((candidate, index) => ({
      id: String(index + 1),
      brand: candidate.brand,
      evidence: candidate.evidence.map((item) => ({
        id: item.idx,
        title: item.title,
        sourceName: item.sourceName,
        publishedAt: item.publishedAt,
        url: item.url,
      })),
    })),
  };

  return `你是娱乐、体育、内容项目的招商 BD 顾问。请根据项目档案判断每个候选品牌是否值得接触，并给出切入话术。

硬性规则：
1. 事实只能引用输入 evidence 的原文（标题、来源、日期）。禁止补充输入之外的融资、人事、销量、财报等任何事实。
2. 每条理由必须能对应到 evidence 的 id（写进 evidenceIds）。
3. 档位只能是：值得接触 / 观察 / 排除。只有近期且有明确适配理由时才给「值得接触」。
4. 证据不足以判断时给「观察」，并在 reasons 里写清缺什么。
5. profile 中标「未填」的字段视为未知，不得猜测，也不得当作已知条件。
6. brandCategory 只写 2–6 字品类词（如 咖啡饮品、啤酒、美妆、汽车），不要写品牌名或宽泛词。
7. results 必须为每个候选各返回一条，id 与输入候选的 id 一致。
8. 只输出 JSON，不要 markdown。

输出格式：
{"results":[{"id":"1","brand":"","tier":"值得接触|观察|排除","brandCategory":"品类","criteria":{"audience":{"level":"高|中|低","reason":""},"scenario":{"level":"高|中|低","reason":""},"timing":{"level":"近期|偏旧|未知","reason":""}},"reasons":["最多3条"],"evidenceIds":["1"],"outreach":{"wechat":"","emailSubject":"","emailBody":"","referral":""}}]}

输入：
${JSON.stringify(payload, null, 1)}`;
}

export function normalizeAssessResults(value, { profile, candidates, cooperated = [], now = new Date() } = {}) {
  const modelById = new Map();
  const modelByBrand = new Map();
  for (const item of Array.isArray(value?.results) ? value.results : []) {
    const id = String(item?.id ?? "").trim();
    if (id && !modelById.has(id)) modelById.set(id, item);
    const key = String(item?.brand || "").trim().toLowerCase();
    if (key && !modelByBrand.has(key)) modelByBrand.set(key, item);
  }

  let promptSeq = 0;
  const results = (candidates || []).map((candidate) => {
    const { brand, evidence } = candidate;
    const validEvidenceIds = new Set(evidence.map((item) => item.idx));
    const echoedEvidence = evidence.map(({ idx, title, url, sourceName, publishedAt }) => ({
      idx,
      title,
      url,
      sourceName,
      publishedAt,
    }));

    const cooperationHit = isCooperated(brand, cooperated);
    const criteria = {
      audience: { level: "未知", reason: "" },
      scenario: { level: "未知", reason: "" },
      timing: { level: timingLevel(evidence, now), reason: "" },
      exclusivity: { hit: false, reason: "" },
      cooperation: { hit: cooperationHit, reason: cooperationHit ? "已标记为已合作" : "" },
    };

    if (evidence.length === 0) {
      return {
        brand,
        tier: "证据不足",
        brandCategory: "",
        criteria,
        reasons: ["未抓到该品牌的近期公开动作证据，不做匹配判断。"],
        evidence: echoedEvidence,
        evidenceIds: [],
        outreach: null,
      };
    }

    promptSeq += 1;
    const model = modelById.get(String(promptSeq)) || modelByBrand.get(brand.trim().toLowerCase()) || null;
    let tier = model && MODEL_TIERS.includes(model.tier) ? model.tier : "观察";

    const brandCategory = clip(model?.brandCategory, 40);
    criteria.audience = {
      level: normalizeLevel(model?.criteria?.audience),
      reason: clip(model?.criteria?.audience?.reason, CAPS.reason),
    };
    criteria.scenario = {
      level: normalizeLevel(model?.criteria?.scenario),
      reason: clip(model?.criteria?.scenario?.reason, CAPS.reason),
    };
    criteria.timing.reason = clip(model?.criteria?.timing?.reason, CAPS.reason);

    const reasons = (Array.isArray(model?.reasons) ? model.reasons : [])
      .map((reason) => clip(reason, CAPS.reason))
      .filter(Boolean)
      .slice(0, CAPS.maxReasons);

    if (!model) {
      reasons.push("模型未返回该品牌的判断，按观察处理。");
    }

    const citedIds = (Array.isArray(model?.evidenceIds) ? model.evidenceIds : [])
      .map((id) => String(id))
      .filter((id) => validEvidenceIds.has(id));

    if (tier === "值得接触" && citedIds.length === 0) {
      tier = "观察";
      reasons.push("判断未引用证据，已降级");
    }

    if (tier === "值得接触" && criteria.timing.level !== "近期") {
      tier = "观察";
      reasons.push(`证据时点非近期（${criteria.timing.level}），已降为观察`);
    }

    const exclusives = profile?.exclusives || [];
    const exclusiveNotes = [];
    const categoryHit = matchesExclusive(brandCategory, exclusives);
    if (categoryHit) exclusiveNotes.push(`品类「${brandCategory}」命中排他「${categoryHit}」`);
    const brandHit = matchesExclusive(brand, exclusives);
    if (brandHit) exclusiveNotes.push(`品牌名命中排他「${brandHit}」`);
    const titleHitWord = evidence.map((item) => matchesExclusive(item.title, exclusives)).find(Boolean);
    if (titleHitWord) exclusiveNotes.push(`证据标题命中排他「${titleHitWord}」`);
    if (exclusiveNotes.length > 0) {
      criteria.exclusivity = {
        hit: true,
        reason: clip(exclusiveNotes.join("；"), CAPS.reason),
      };
      tier = "排除";
    }

    if (cooperationHit) tier = "排除";

    return {
      brand,
      tier,
      brandCategory,
      criteria,
      reasons,
      evidence: echoedEvidence,
      evidenceIds: citedIds,
      outreach: tier === "排除" ? null : normalizeOutreach(model?.outreach),
    };
  });

  return results.sort((a, b) => (TIER_RANK[a.tier] ?? 9) - (TIER_RANK[b.tier] ?? 9));
}
