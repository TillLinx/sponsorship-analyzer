export const SOURCES = [
  {
    key: "digitaling",
    name: "数英",
    url: "https://www.digitaling.com/articles",
    baseUrl: "https://www.digitaling.com",
    pattern: /digitaling\.com\/articles\/\d+\.html/i,
  },
  {
    key: "adquan",
    name: "广告门",
    url: "https://www.adquan.com/",
    baseUrl: "https://www.adquan.com",
    pattern: /adquan\.com\/article\/\d+/i,
  },
  {
    key: "socialbeta",
    name: "SocialBeta",
    url: "https://socialbeta.com/",
    baseUrl: "https://socialbeta.com",
    pattern: /socialbeta\.com\/campaign\/\d+/i,
  },
  {
    key: "meihua",
    name: "梅花网",
    url: "https://www.meihua.info/",
    baseUrl: "https://www.meihua.info",
    pattern: /meihua\.info\/(?:shots|article)\/\d+/i,
  },
];

export const ACTION_TYPES = ["代言", "新品", "联名", "campaign", "出海", "门店", "其他"];

const MAX_ITEMS_PER_SOURCE = 40;
const FETCH_TIMEOUT_MS = 8000;
const TITLE_MIN_LENGTH = 4;
const DATE_WINDOW_CHARS = 900;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}

function cleanTitle(html) {
  return decodeEntities(String(html || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function absoluteUrl(href, baseUrl) {
  const value = String(href || "").trim();
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  if (value.startsWith("/")) return `${baseUrl}${value}`;
  return "";
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function collectDateMatches(text, now) {
  const matches = [];
  let match;

  const fullPattern = /(20\d{2})[-/.年]\s*(\d{1,2})[-/.月]\s*(\d{1,2})/g;
  while ((match = fullPattern.exec(text)) !== null) {
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      matches.push({
        date: `${match[1]}-${pad2(month)}-${pad2(day)}`,
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }

  const monthDayPattern = /(\d{1,2})月(\d{1,2})日/g;
  while ((match = monthDayPattern.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (matches.some((item) => start < item.end && end > item.start)) continue;
    const month = Number(match[1]);
    const day = Number(match[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      matches.push({
        date: `${now.getFullYear()}-${pad2(month)}-${pad2(day)}`,
        start,
        end,
      });
    }
  }

  return matches.sort((a, b) => a.start - b.start);
}

function extractDateNear(html, start, end, now) {
  const forwardStart = end;
  const forwardMatches = collectDateMatches(html.slice(forwardStart, forwardStart + DATE_WINDOW_CHARS), now);
  const backwardStart = Math.max(0, start - DATE_WINDOW_CHARS);
  const backwardMatches = collectDateMatches(html.slice(backwardStart, start), now);

  let best = null;
  if (forwardMatches.length > 0) {
    best = { date: forwardMatches[0].date, distance: forwardMatches[0].start };
  }
  if (backwardMatches.length > 0) {
    const last = backwardMatches[backwardMatches.length - 1];
    const distance = start - (backwardStart + last.end);
    if (!best || distance < best.distance) best = { date: last.date, distance };
  }
  return best ? best.date : null;
}

export function parseListPage(html, source, { now = new Date() } = {}) {
  const items = [];
  const seen = new Set();
  const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = anchorPattern.exec(String(html || ""))) !== null) {
    const url = absoluteUrl(match[1], source.baseUrl);
    if (!url || !source.pattern.test(url)) continue;
    if (seen.has(url)) continue;

    const title = cleanTitle(match[2]);
    if (title.length < TITLE_MIN_LENGTH) continue;

    seen.add(url);
    items.push({
      title,
      url,
      publishedAt: extractDateNear(String(html || ""), match.index, match.index + match[0].length, now),
    });
    if (items.length >= MAX_ITEMS_PER_SOURCE) break;
  }

  return items;
}

export async function fetchSource(source, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || new Date();
  const timeoutMs = options.timeoutMs || FETCH_TIMEOUT_MS;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(source.url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        Referer: `${source.baseUrl}/`,
      },
      signal: controller.signal,
    });
    const html = await response.text();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const items = parseListPage(html, source, { now });
    const ok = items.length > 0;

    return {
      items,
      status: {
        key: source.key,
        name: source.name,
        url: source.url,
        ok,
        itemCount: items.length,
        elapsedMs: Date.now() - startedAt,
        ...(ok ? {} : { error: "解析到 0 条（页面结构变更或反爬）" }),
      },
    };
  } catch (error) {
    return {
      items: [],
      status: {
        key: source.key,
        name: source.name,
        url: source.url,
        ok: false,
        itemCount: 0,
        elapsedMs: Date.now() - startedAt,
        error: error?.name === "AbortError" ? "抓取超时" : String(error?.message || error),
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverBrandActions(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const sources = options.sources || SOURCES;

  const settled = await Promise.all(
    sources.map((source) =>
      fetchSource(source, { fetchImpl: options.fetchImpl, now, timeoutMs: options.timeoutMs })
    )
  );

  const sourceStatus = settled.map((result) => result.status);
  const merged = [];
  for (const result of settled) {
    for (const item of result.items) {
      merged.push({
        ...item,
        sourceKey: result.status.key,
        sourceName: result.status.name,
      });
    }
  }

  merged.sort((a, b) => {
    if (a.publishedAt && b.publishedAt) return a.publishedAt < b.publishedAt ? 1 : -1;
    if (a.publishedAt) return -1;
    if (b.publishedAt) return 1;
    return 0;
  });

  const items = merged.map((item, index) => ({
    id: String(index + 1),
    ...item,
    brand: null,
    actionType: null,
  }));

  return {
    generatedAt: now.toISOString(),
    sourceStatus,
    degraded: sourceStatus.every((status) => !status.ok),
    items,
  };
}

export function brandReviewPrompt(items) {
  const sample = (items || []).slice(0, 30).map((item) => ({ id: item.id, title: item.title }));
  return `下面是从营销媒体列表页抓到的标题。只做整理：为每条抽出一个品牌名和一个动作类型。不得补充标题里没有的信息。

brand 只填发起该动作的商业品牌名，使用最常见写法；媒体、代理商、行业、活动名称、人物不算品牌。判断不出品牌时填 ""。

动作类型只能是：代言、新品、联名、campaign、出海、门店、其他。

严格只输出 JSON：
{"items":[{"id":"1","brand":"品牌名","actionType":"campaign"}]}

标题：
${JSON.stringify(sample, null, 1)}`;
}

export function normalizeBrandReview(value, items) {
  const entries = Array.isArray(value?.items) ? value.items : [];
  const byId = new Map();
  for (const entry of entries) {
    const id = String(entry?.id ?? "").trim();
    if (id) byId.set(id, entry);
  }

  return (items || []).map((item) => {
    const entry = byId.get(String(item.id));
    if (!entry) return { ...item };
    const brand = String(entry.brand || "").trim().slice(0, 40);
    if (!brand) return { ...item };
    const actionType = ACTION_TYPES.includes(entry.actionType) ? entry.actionType : "其他";
    return { ...item, brand, actionType };
  });
}
