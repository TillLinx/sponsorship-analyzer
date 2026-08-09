const DEFAULT_LOOKBACK_DAYS = 3;
const DEFAULT_BRAND_LOOKBACK_DAYS = 14;
const DEFAULT_MAX_ITEMS_PER_SOURCE = 40;
const DEFAULT_REQUEST_TIMEOUT_MS = 8000;
const SUMMARY_MAX_LENGTH = 1200;

const FINANCING_KEYWORDS = [
  "融资",
  "完成融资",
  "获得融资",
  "获融资",
  "获投",
  "天使轮",
  "Pre-A",
  "A轮",
  "B轮",
  "C轮",
  "D轮",
  "战略融资",
  "股权融资",
];

const BRAND_INTENT_KEYWORDS = [
  "品牌建设",
  "品牌升级",
  "市场推广",
  "市场投放",
  "用户增长",
  "渠道拓展",
  "渠道扩张",
  "新品",
  "新产品",
  "出海",
  "门店",
  "线下",
  "零售",
  "商业化",
  "营销",
  "广告",
  "曝光",
  "联名",
  "代言",
  "内容营销",
  "社群",
  "消费者",
  "年轻化",
  "品牌心智",
  "品类扩张",
];

const LOW_SPONSORSHIP_INTENT_KEYWORDS = [
  "技术研发",
  "研发投入",
  "临床",
  "注册审批",
  "产线建设",
  "工厂",
  "供应链",
  "偿债",
  "债务",
  "合规",
  "基础设施",
  "算法研发",
];

const CONSUMER_INDUSTRY_KEYWORDS = [
  "消费",
  "食品",
  "饮料",
  "酒",
  "咖啡",
  "茶饮",
  "餐饮",
  "美妆",
  "个护",
  "护肤",
  "服饰",
  "潮流",
  "运动",
  "户外",
  "宠物",
  "母婴",
  "文旅",
  "教育",
  "游戏",
  "内容",
  "娱乐",
  "汽车",
  "新能源车",
  "智能硬件",
  "家居",
  "零售",
  "健康管理",
];

const B2B_OR_LOW_FIT_KEYWORDS = [
  "半导体",
  "芯片",
  "工业",
  "制造",
  "医疗器械",
  "生物医药",
  "SaaS",
  "企业服务",
  "机器人",
  "材料",
  "能源设备",
];

const DEFAULT_SOURCES = [
  {
    key: "36kr-feed",
    name: "36氪",
    url: "https://36kr.com/feed",
    role: "financing",
  },
  {
    key: "huxiu",
    name: "虎嗅",
    url: "https://rss.huxiu.com",
    role: "brand",
  },
];

export function getLeadDiscoverySources() {
  return DEFAULT_SOURCES;
}

export async function discoverFinancingLeads(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const lookbackDays = clampInteger(options.lookbackDays, 1, 14, DEFAULT_LOOKBACK_DAYS);
  const brandLookbackDays = clampInteger(options.brandLookbackDays, lookbackDays, 30, DEFAULT_BRAND_LOOKBACK_DAYS);
  const maxItemsPerSource = clampInteger(options.maxItemsPerSource, 5, 100, DEFAULT_MAX_ITEMS_PER_SOURCE);
  const sources = Array.isArray(options.sources) && options.sources.length ? options.sources : getLeadDiscoverySources();

  const settledFeeds = await Promise.all(
    sources.map((source) => fetchFeedItems(source, { maxItemsPerSource, timeoutMs: options.timeoutMs }))
  );

  const sourceStatus = settledFeeds.map((result) => result.status);
  const feedItems = settledFeeds.flatMap((result) => result.items);
  const financingItems = feedItems.filter((item) => item.sourceRole === "financing");
  const brandItems = feedItems.filter((item) => item.sourceRole === "brand");

  const financingEvents = financingItems
    .filter((item) => isWithinDays(item.publishedAt, now, lookbackDays))
    .map(toFinancingEvent)
    .filter(Boolean);

  const groupedCandidates = new Map();
  for (const event of financingEvents) {
    const key = normalizeCompanyKey(event.company);
    const existing = groupedCandidates.get(key);

    if (!existing) {
      groupedCandidates.set(key, {
        company: event.company,
        events: [event],
      });
      continue;
    }

    existing.events.push(event);
  }

  const candidates = Array.from(groupedCandidates.values())
    .map((candidate) => {
      const brandMentions = findBrandMentions(brandItems, candidate.company, now, brandLookbackDays);
      return scoreCandidate({ ...candidate, brandMentions });
    })
    .filter((candidate) => candidate.score >= 35)
    .sort((a, b) => b.score - a.score)
    .slice(0, 20);

  return {
    generatedAt: now.toISOString(),
    lookbackDays,
    brandLookbackDays,
    sources: sourceStatus,
    candidates,
  };
}

export function leadReviewPrompt({ candidates, generatedAt, lookbackDays, brandLookbackDays }) {
  const compactCandidates = candidates.slice(0, 12).map((candidate) => ({
    company: candidate.company,
    heuristicScore: candidate.score,
    heuristicTier: candidate.tier,
    funding: candidate.events.map((event) => ({
      title: event.title,
      source: event.sourceName,
      publishedAt: event.publishedAt,
      amount: event.amount,
      round: event.round,
      fundingUseSignals: event.intentSignals,
      lowFitSignals: event.lowFitSignals,
      url: event.url,
    })),
    brandMentions: candidate.brandMentions.map((mention) => ({
      title: mention.title,
      source: mention.sourceName,
      publishedAt: mention.publishedAt,
      url: mention.url,
    })),
    reasons: candidate.reasons,
    risks: candidate.risks,
  }));

  return `你是娱乐、体育、内容项目的招商 BD 线索分析师。你的任务是从近期融资新闻中筛选“可能有赞助预算或品牌曝光需求”的企业。

输入数据来自 RSS 抓取和规则筛选，生成时间：${generatedAt}。
融资事件窗口：最近 ${lookbackDays} 天。
品牌/商业动态辅助窗口：最近 ${brandLookbackDays} 天。

判断标准：
1. 近期融资只代表预算窗口，不等于一定会赞助；必须结合资金用途、行业属性和品牌动作判断。
2. 明确提到品牌建设、市场推广、用户增长、渠道拓展、新品、出海、门店、商业化、营销、曝光等，赞助潜力提高。
3. 消费品牌、汽车/智能硬件、食品饮料、美妆个护、运动户外、宠物母婴、教育文旅、本地生活、内容娱乐等 B2C 企业优先。
4. 资金主要用于研发、临床、产线、供应链、合规、偿债、底层技术时，除非有明确品牌动作，否则降低优先级。
5. 不要编造没有出现在输入里的事实、金额、用途、来源链接或品牌动态。
6. 如果信息不足，给出保守判断，并把不确定性写入 risks。

严格只输出以下 JSON，不包含 markdown：
{
  "summary": "整体线索质量总结，1到2句",
  "leads": [
    {
      "company": "企业名",
      "score": 数字1到100,
      "tier": "high|medium|low",
      "sponsorshipFit": "一句话说明为什么适合或不适合赞助接触",
      "fundingUse": "根据输入判断资金可能用途；不确定就写不确定",
      "whyNow": ["现在接触的理由，最多3条"],
      "recommendedApproach": "BD切入建议，具体到权益或话术方向",
      "evidence": ["必须来自输入的证据摘要，最多4条"],
      "risks": ["不确定性或负向信号，最多3条"],
      "sourceUrls": ["来源URL"]
    }
  ]
}

候选企业数据：
${JSON.stringify(compactCandidates, null, 2)}`;
}

export function normalizeLeadReview(value, fallbackCandidates) {
  const fallbackByCompany = new Map(fallbackCandidates.map((candidate) => [normalizeCompanyKey(candidate.company), candidate]));
  const rawLeads = Array.isArray(value?.leads) ? value.leads : [];
  const leads = rawLeads
    .map((lead) => {
      const company = String(lead.company || "").trim();
      if (!company) return null;

      const fallback = fallbackByCompany.get(normalizeCompanyKey(company));
      const score = clampInteger(Number(lead.score), 1, 100, fallback?.score || 40);
      const tier = normalizeTier(lead.tier || scoreToTier(score));

      return {
        company,
        score,
        tier,
        sponsorshipFit: String(lead.sponsorshipFit || fallback?.reasons?.[0] || "暂无明确判断"),
        fundingUse: String(lead.fundingUse || "不确定"),
        whyNow: normalizeStringArray(lead.whyNow, fallback?.reasons || [], 3),
        recommendedApproach: String(lead.recommendedApproach || fallback?.recommendedApproach || "先验证品牌预算与市场推广节奏。"),
        evidence: normalizeStringArray(lead.evidence, fallback?.evidence || [], 4),
        risks: normalizeStringArray(lead.risks, fallback?.risks || [], 3),
        sourceUrls: normalizeStringArray(lead.sourceUrls, fallback?.sourceUrls || [], 6),
        heuristic: fallback || null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);

  return {
    summary: String(value?.summary || "已根据近期融资与品牌动态生成潜在线索。"),
    leads,
  };
}

export function heuristicLeadReview(candidates) {
  const hasCandidates = Array.isArray(candidates) && candidates.length > 0;

  return {
    summary: hasCandidates
      ? "AI 复核未触发，以下为规则评分结果，适合先做人工筛选。"
      : "当前融资窗口内暂未筛到符合赞助适配阈值的品牌线索，可放宽时间窗口后再试。",
    leads: candidates.map((candidate) => ({
      company: candidate.company,
      score: candidate.score,
      tier: candidate.tier,
      sponsorshipFit: candidate.reasons[0] || "近期融资带来预算窗口。",
      fundingUse: candidate.intentSignals.length ? candidate.intentSignals.join("、") : "不确定",
      whyNow: candidate.reasons.slice(0, 3),
      recommendedApproach: candidate.recommendedApproach,
      evidence: candidate.evidence.slice(0, 4),
      risks: candidate.risks.slice(0, 3),
      sourceUrls: candidate.sourceUrls,
      heuristic: candidate,
    })),
  };
}

function toFinancingEvent(item) {
  const searchableText = compactText(`${item.title} ${item.summary}`);
  if (!hasFinancingContext(searchableText)) return null;

  const company = extractCompanyName(item.title);
  if (!company) return null;

  return {
    company,
    title: item.title,
    summary: item.summary,
    url: item.url,
    sourceKey: item.sourceKey,
    sourceName: item.sourceName,
    publishedAt: item.publishedAt,
    amount: extractAmount(searchableText),
    round: extractRound(searchableText),
    intentSignals: matchedKeywords(searchableText, BRAND_INTENT_KEYWORDS),
    lowFitSignals: matchedKeywords(searchableText, LOW_SPONSORSHIP_INTENT_KEYWORDS),
    consumerSignals: matchedKeywords(searchableText, CONSUMER_INDUSTRY_KEYWORDS),
    lowIndustryFitSignals: matchedKeywords(searchableText, B2B_OR_LOW_FIT_KEYWORDS),
  };
}

function scoreCandidate(candidate) {
  const allText = compactText([
    candidate.company,
    ...candidate.events.flatMap((event) => [event.title, event.summary]),
    ...candidate.brandMentions.flatMap((mention) => [mention.title, mention.summary]),
  ].join(" "));

  const intentSignals = uniqueValues(candidate.events.flatMap((event) => event.intentSignals));
  const lowFitSignals = uniqueValues(candidate.events.flatMap((event) => event.lowFitSignals));
  const consumerSignals = uniqueValues([
    ...candidate.events.flatMap((event) => event.consumerSignals),
    ...matchedKeywords(allText, CONSUMER_INDUSTRY_KEYWORDS),
  ]);
  const lowIndustryFitSignals = uniqueValues([
    ...candidate.events.flatMap((event) => event.lowIndustryFitSignals),
    ...matchedKeywords(allText, B2B_OR_LOW_FIT_KEYWORDS),
  ]);

  const hasGrowthRound = candidate.events.some((event) => /A轮|B轮|C轮|D轮|战略融资|股权融资|Pre-A/i.test(event.round || ""));
  const hasLargeAmount = candidate.events.some((event) => /亿|千万|数千万|近亿|亿元级/i.test(event.amount || ""));
  const hasRecentBrandMention = candidate.brandMentions.length > 0;

  let score = 25;
  score += Math.min(25, candidate.events.length * 10 + (hasGrowthRound ? 8 : 0) + (hasLargeAmount ? 7 : 0));
  score += Math.min(30, intentSignals.length * 7 + (hasRecentBrandMention ? 8 : 0));
  score += Math.min(25, consumerSignals.length * 6);
  score += Math.min(10, uniqueValues(candidate.events.map((event) => event.sourceKey)).length * 4);
  score -= Math.min(25, lowFitSignals.length * 6 + lowIndustryFitSignals.length * 5);

  score = Math.max(1, Math.min(100, Math.round(score)));

  const reasons = [];
  if (hasLargeAmount) reasons.push("融资金额信号较强，可能带来新增预算窗口。");
  if (intentSignals.length) reasons.push(`资金用途出现${intentSignals.slice(0, 3).join("、")}等品牌/增长相关信号。`);
  if (consumerSignals.length) reasons.push(`行业或描述包含${consumerSignals.slice(0, 3).join("、")}等面向消费者的适配信号。`);
  if (hasRecentBrandMention) reasons.push("近期存在品牌或商业动态报道，可作为接触时机验证。");
  if (!reasons.length) reasons.push("近期融资本身提供了初步接触窗口，但需人工确认预算方向。");

  const risks = [];
  if (lowFitSignals.length) risks.push(`资金用途可能偏${lowFitSignals.slice(0, 3).join("、")}，赞助优先级需下调。`);
  if (lowIndustryFitSignals.length) risks.push(`行业包含${lowIndustryFitSignals.slice(0, 3).join("、")}等低曝光适配信号。`);
  if (!intentSignals.length) risks.push("新闻未明确提到品牌、市场或用户增长用途。");
  if (!candidate.brandMentions.length) risks.push("尚未在辅助来源中找到近期品牌动态。");

  const evidence = [
    ...candidate.events.map((event) => `${event.sourceName}: ${event.title}`),
    ...candidate.brandMentions.map((mention) => `${mention.sourceName}: ${mention.title}`),
  ];

  const sourceUrls = uniqueValues([
    ...candidate.events.map((event) => event.url),
    ...candidate.brandMentions.map((mention) => mention.url),
  ].filter(Boolean));

  return {
    ...candidate,
    score,
    tier: scoreToTier(score),
    intentSignals,
    lowFitSignals,
    consumerSignals,
    lowIndustryFitSignals,
    reasons,
    risks,
    evidence,
    sourceUrls,
    recommendedApproach: buildRecommendedApproach({ score, intentSignals, consumerSignals }),
  };
}

async function fetchFeedItems(source, options = {}) {
  const startedAt = Date.now();
  const timeoutMs = clampInteger(options.timeoutMs, 1000, 30000, DEFAULT_REQUEST_TIMEOUT_MS);
  const maxItemsPerSource = clampInteger(options.maxItemsPerSource, 5, 100, DEFAULT_MAX_ITEMS_PER_SOURCE);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(source.url, {
      headers: {
        Accept: "application/rss+xml, application/xml, text/xml, */*",
        "User-Agent": "SponsorshipAnalyzer/1.0 (+lead-discovery)",
      },
      signal: controller.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const items = parseFeed(text)
      .slice(0, maxItemsPerSource)
      .map((item) => ({
        ...item,
        sourceKey: source.key,
        sourceName: source.name,
        sourceRole: source.role,
      }));

    return {
      items,
      status: {
        key: source.key,
        name: source.name,
        url: source.url,
        role: source.role,
        ok: true,
        itemCount: items.length,
        elapsedMs: Date.now() - startedAt,
      },
    };
  } catch (error) {
    return {
      items: [],
      status: {
        key: source.key,
        name: source.name,
        url: source.url,
        role: source.role,
        ok: false,
        itemCount: 0,
        elapsedMs: Date.now() - startedAt,
        error: error?.name === "AbortError" ? "Request timed out" : String(error?.message || error),
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

function parseFeed(xml) {
  const itemBlocks = matchBlocks(xml, "item");
  const entryBlocks = matchBlocks(xml, "entry");
  const blocks = itemBlocks.length ? itemBlocks : entryBlocks;

  return blocks.map((block) => {
    const title = stripMarkup(readTag(block, "title"));
    const summary = limitText(stripMarkup(
      readTag(block, "description") ||
      readTag(block, "summary") ||
      readTag(block, "content:encoded") ||
      readTag(block, "content")
    ), SUMMARY_MAX_LENGTH);
    const link = readLink(block);
    const dateText = readTag(block, "pubDate") || readTag(block, "published") || readTag(block, "updated") || readTag(block, "dc:date");
    const parsedDate = parseDate(dateText);

    return {
      title,
      summary,
      url: link,
      publishedAt: parsedDate ? parsedDate.toISOString() : null,
    };
  }).filter((item) => item.title);
}

function matchBlocks(xml, tagName) {
  return Array.from(String(xml || "").matchAll(new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "gi")))
    .map((match) => match[1]);
}

function readTag(block, tagName) {
  const match = String(block || "").match(new RegExp(`<${escapeRegExp(tagName)}\\b[^>]*>([\\s\\S]*?)<\\/${escapeRegExp(tagName)}>`, "i"));
  if (!match) return "";
  return decodeEntities(match[1].replace(/^<!\[CDATA\[|\]\]>$/g, "").trim());
}

function readLink(block) {
  const atomHref = String(block || "").match(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/i);
  if (atomHref) return decodeEntities(atomHref[1]);
  return stripMarkup(readTag(block, "link"));
}

function stripMarkup(value) {
  return decodeEntities(String(value || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim());
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}

function parseDate(value) {
  if (!value) return null;
  const direct = new Date(value);
  if (!Number.isNaN(direct.getTime())) return direct;

  const normalized = String(value).replace(/年|月/g, "-").replace(/日/g, " ");
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isWithinDays(value, now, days) {
  if (!value) return false;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return false;

  const elapsed = now.getTime() - date.getTime();
  return elapsed >= 0 && elapsed <= days * 24 * 60 * 60 * 1000;
}

function extractCompanyName(title) {
  const cleaned = String(title || "")
    .replace(/^36氪首发[｜|:：-]?/i, "")
    .replace(/^独家[｜|:：-]?/i, "")
    .replace(/^[^｜|:：]{1,12}[｜|:：]/, "")
    .replace(/[“”]/g, '"')
    .trim();

  const quoted = cleaned.match(/[「『"]([^」』"]{2,30})[」』"]/);
  if (quoted && hasFinancingContext(cleaned)) return sanitizeCompanyName(quoted[1]);

  const patterns = [
    /([\u4e00-\u9fa5A-Za-z0-9·&（）()]{2,30})(?:宣布)?(?:完成|获得|获|斩获|再获|获投).{0,24}(?:融资|投资)/i,
    /([\u4e00-\u9fa5A-Za-z0-9·&（）()]{2,30}).{0,8}(?:完成|获得|获).{0,20}(?:天使轮|Pre-?A轮|A轮|B轮|C轮|D轮|战略融资|股权融资)/i,
  ];

  for (const pattern of patterns) {
    const match = cleaned.match(pattern);
    if (match) return sanitizeCompanyName(match[1]);
  }

  return "";
}

function sanitizeCompanyName(value) {
  return String(value || "")
    .replace(/^(近日|日前|据悉|消息称|融资快讯|首发|独家)/, "")
    .replace(/(公司|品牌)?$/, (match) => match === "品牌" ? "" : match)
    .replace(/[，,。；;：:｜|].*$/, "")
    .trim();
}

function extractRound(text) {
  const match = String(text || "").match(/(种子轮|天使轮|Pre-?A\+?轮|Pre-?B轮|A\+?轮|A轮|B\+?轮|B轮|C\+?轮|C轮|D轮|E轮|战略融资|股权融资|并购融资|IPO)/i);
  return match ? match[1] : "";
}

function extractAmount(text) {
  const match = String(text || "").match(/((?:数|近|超|约)?\d+(?:\.\d+)?(?:亿|千万|百万|万)(?:元|美元|人民币)?|数千万(?:元|美元|人民币)?|数亿元?|近亿元?|亿元级|千万级)/i);
  return match ? match[1] : "";
}

function findBrandMentions(items, company, now, days) {
  const companyKeys = companyAliases(company).map(normalizeCompanyKey).filter((key) => key.length >= 2);
  return items
    .filter((item) => isWithinDays(item.publishedAt, now, days))
    .filter((item) => {
      const haystack = normalizeCompanyKey(`${item.title} ${item.summary}`);
      return companyKeys.some((key) => haystack.includes(key));
    })
    .slice(0, 3);
}

function buildRecommendedApproach({ score, intentSignals, consumerSignals }) {
  if (score >= 70) {
    return `优先用品牌曝光、内容共创或线下触达切入，先验证${intentSignals.slice(0, 2).join("、") || "市场增长"}预算。`;
  }

  if (consumerSignals.length) {
    return `以目标人群匹配和场景曝光价值切入，先确认品牌投放节奏和决策人。`;
  }

  return "先做轻量触达，验证融资后预算用途，再决定是否进入赞助方案沟通。";
}

function matchedKeywords(text, keywords) {
  const source = String(text || "").toLowerCase();
  return uniqueValues(keywords.filter((keyword) => source.includes(keyword.toLowerCase())));
}

function hasAny(text, keywords) {
  return matchedKeywords(text, keywords).length > 0;
}

function hasFinancingContext(text) {
  const source = String(text || "");
  if (hasAny(source, FINANCING_KEYWORDS)) return true;
  return /(?:获|获得|完成|宣布完成|再获|斩获).{0,24}(?:投资|天使轮|Pre-?A\+?轮|Pre-?B轮|A\+?轮|A轮|B\+?轮|B轮|C\+?轮|C轮|D轮|E轮|战略融资|股权融资)/i.test(source);
}

function compactText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function limitText(value, maxLength) {
  const text = String(value || "");
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function normalizeStringArray(value, fallback = [], limit = 3) {
  const source = Array.isArray(value) ? value : fallback;
  return source.map((item) => String(item || "").trim()).filter(Boolean).slice(0, limit);
}

function uniqueValues(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function normalizeCompanyKey(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, "");
}

function companyAliases(company) {
  const raw = String(company || "").trim();
  const aliases = [raw];
  const descriptorMatch = raw.match(/^(?:[\u4e00-\u9fa5A-Za-z0-9·&（）()]{1,14})(?:品牌|公司|平台|服务商|企业|项目|团队)([\u4e00-\u9fa5A-Za-z0-9·&（）()]{2,24})$/);
  if (descriptorMatch) aliases.push(descriptorMatch[1]);
  return uniqueValues(aliases);
}

function normalizeTier(value) {
  const normalized = String(value || "").toLowerCase();
  return ["high", "medium", "low"].includes(normalized) ? normalized : "medium";
}

function scoreToTier(score) {
  if (score >= 70) return "high";
  if (score >= 50) return "medium";
  return "low";
}

function clampInteger(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
