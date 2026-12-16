import { parseRelativeDate } from "./brandIntentCore.js";

export const ACTION_TYPES = ["代言", "新品", "联名", "campaign", "出海", "门店", "其他"];

const MAX_ITEMS_PER_SOURCE = 40;
const FETCH_TIMEOUT_MS = 8000;
const TITLE_MIN_LENGTH = 4;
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

function pushItem(items, seen, item) {
  if (!item.title || item.title.length < TITLE_MIN_LENGTH) return;
  if (seen.has(item.url)) return;
  seen.add(item.url);
  items.push(item);
}

export function parseDigitalingList(html, { now = new Date() } = {}) {
  const items = [];
  const seen = new Set();
  const liPattern = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  let match;
  while ((match = liPattern.exec(String(html || ""))) !== null) {
    const chunk = match[1];
    const heading = chunk.match(
      /<h3\b[^>]*>\s*<a\b[^>]*href="(https:\/\/www\.digitaling\.com\/articles\/\d+\.html)"[^>]*>([\s\S]*?)<\/a>/i
    );
    if (!heading) continue;
    const dateMatch =
      chunk.match(/<label\b[^>]*class="[^"]*\bv_m\b[^"]*"[^>]*>\s*(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})\s*<\/label>/i) ||
      chunk.match(/(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})/);
    pushItem(items, seen, {
      title: cleanTitle(heading[2]),
      url: heading[1],
      publishedAt: dateMatch ? parseRelativeDate(dateMatch[1], now) : null,
      sourceName: "数英",
      sourceKey: "digitaling",
    });
    if (items.length >= MAX_ITEMS_PER_SOURCE) break;
  }
  return items;
}

function parseSocialBetaHeaderDate(text, now) {
  const clean = cleanTitle(text);
  if (!clean) return null;
  if (/今天/.test(clean)) return parseRelativeDate("今天", now);
  if (/昨天/.test(clean)) return parseRelativeDate("昨天", now);
  if (/前天/.test(clean)) return parseRelativeDate("前天", now);
  const monthDay = clean.match(/(\d{1,2})月(\d{1,2})日/);
  if (monthDay) return parseRelativeDate(`${monthDay[1]}月${monthDay[2]}日`, now);
  return null;
}

export function parseSocialBetaList(html, { now = new Date() } = {}) {
  const items = [];
  const seen = new Set();
  const tokenPattern =
    /<div\b[^>]*class="[^"]*\bhdtitle\b[^"]*"[^>]*>([\s\S]*?)<\/div>|<div\b[^>]*class="[^"]*\btit\b[^"]*"[^>]*>\s*<a\b[^>]*href="(https:\/\/socialbeta\.com\/(?:campaign|article)\/\d+)"[^>]*>([\s\S]*?)<\/a>|<div\b[^>]*class="[^"]*\bdate\b[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
  let headerDate = null;
  let pending = null;
  let pendingFallback = null;
  const finalize = () => {
    if (pending && !pending.publishedAt) pending.publishedAt = pendingFallback;
  };
  let match;
  while ((match = tokenPattern.exec(String(html || ""))) !== null) {
    if (match[1] !== undefined) {
      const parsed = parseSocialBetaHeaderDate(match[1], now);
      if (parsed) headerDate = parsed;
    } else if (match[2]) {
      finalize();
      const url = match[2];
      const title = cleanTitle(match[3]);
      if (!title || title.length < TITLE_MIN_LENGTH || seen.has(url)) {
        pending = null;
        pendingFallback = null;
        continue;
      }
      seen.add(url);
      pending = { title, url, publishedAt: null, sourceName: "SocialBeta", sourceKey: "socialbeta" };
      pendingFallback = headerDate;
      items.push(pending);
      if (items.length >= MAX_ITEMS_PER_SOURCE) break;
    } else if (pending && !pending.publishedAt) {
      const parsed = parseRelativeDate(cleanTitle(match[4]), now);
      if (parsed) pending.publishedAt = parsed;
    }
  }
  finalize();
  for (const item of items) if (!item.publishedAt) item.publishedAt = null;
  return items;
}

export function parseAdquanList(html, { now = new Date() } = {}) {
  const items = [];
  const seen = new Set();
  const segments = String(html || "")
    .split(/<div\b[^>]*class="[^"]*\barticle_1\b[^"]*"[^>]*>/i)
    .slice(1);
  for (const rawSegment of segments) {
    const segment = rawSegment.slice(0, 4000);
    const link = segment.match(/href="(https:\/\/www\.adquan\.com\/article\/\d+)"/i);
    if (!link) continue;
    const p2 = segment.match(/<p\b[^>]*class="[^"]*\barticle_2_p\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    const fu = segment.match(
      /<div\b[^>]*class="[^"]*\barticle_1_fu\b[^"]*"[^>]*>\s*<p\b[^>]*>([\s\S]*?)<\/p>\s*<p\b[^>]*>([\s\S]*?)<\/p>/i
    );
    const title = cleanTitle((p2 && p2[1]) || (fu && fu[1]) || "");
    const dateText = fu ? cleanTitle(fu[2]) : "";
    pushItem(items, seen, {
      title,
      url: link[1],
      publishedAt: parseRelativeDate(dateText, now),
      sourceName: "广告门",
      sourceKey: "adquan",
    });
    if (items.length >= MAX_ITEMS_PER_SOURCE) break;
  }
  return items;
}

export function parseMeihuaList(html, { now = new Date() } = {}) {
  const source = String(html || "");
  const start = source.indexOf("__NEXT_DATA__");
  if (start === -1) return [];
  const eq = source.indexOf("=", start);
  if (eq === -1) return [];
  let end = source.indexOf(";__NEXT_LOADED_PAGES__", eq);
  if (end === -1) end = source.indexOf("</script>", eq);
  if (end === -1) return [];

  let data;
  try {
    data = JSON.parse(source.slice(eq + 1, end).trim());
  } catch {
    return [];
  }

  const home = data?.props?.initialMobxState?.homeStore;
  const lists = [home?.shotsData?.list, home?.latestCompositionList].filter(Array.isArray);
  const items = [];
  const seen = new Set();
  for (const list of lists) {
    for (const entry of list) {
      const id = entry?.compositionId;
      const title = cleanTitle(entry?.title);
      if (!id || !title) continue;
      const rawDate =
        entry.gmtPublishStr ||
        (typeof entry.gmtPublish === "number"
          ? new Date(entry.gmtPublish + 8 * 3600000).toISOString().slice(0, 10)
          : "");
      pushItem(items, seen, {
        title,
        url: `https://www.meihua.info/shots/${id}`,
        publishedAt: parseRelativeDate(rawDate, now),
        sourceName: "梅花网",
        sourceKey: "meihua",
      });
    }
  }
  items.sort((a, b) => {
    if (a.publishedAt && b.publishedAt) return a.publishedAt < b.publishedAt ? 1 : -1;
    if (a.publishedAt) return -1;
    if (b.publishedAt) return 1;
    return 0;
  });
  return items.slice(0, MAX_ITEMS_PER_SOURCE);
}

export const SOURCES = [
  {
    key: "digitaling",
    name: "数英",
    url: "https://www.digitaling.com/articles",
    baseUrl: "https://www.digitaling.com",
    parse: parseDigitalingList,
  },
  {
    key: "adquan",
    name: "广告门",
    url: "https://www.adquan.com/",
    baseUrl: "https://www.adquan.com",
    parse: parseAdquanList,
  },
  {
    key: "socialbeta",
    name: "SocialBeta",
    url: "https://socialbeta.com/",
    baseUrl: "https://socialbeta.com",
    parse: parseSocialBetaList,
  },
  {
    key: "meihua",
    name: "梅花网",
    url: "https://www.meihua.info/",
    baseUrl: "https://www.meihua.info",
    parse: parseMeihuaList,
  },
];

export async function fetchSource(source, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now instanceof Date ? options.now : new Date();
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

    const items = source.parse(html, { now });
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
