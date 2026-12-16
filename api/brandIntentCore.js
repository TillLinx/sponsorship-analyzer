const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";
const FETCH_TIMEOUT_MS = 9000;
const MAX_ITEMS_PER_SOURCE = 12;
const MAX_EVIDENCE_ITEMS = 20;
const MAX_GOOGLE_NEWS_ITEMS = 8;
const GOOGLE_NEWS_TIMEOUT_MS = 8000;
const GOOGLE_NEWS_CONCURRENCY = 4;
const RECRUIT_ONLY_SCORE_CEILING = 6;
const PLACEHOLDER_SIGNAL = /^(?:未查到|未发现|未检索到|查无|暂无|没有查到|没有检索到|无(?:相关|公开|可核实|近期|明显))/;

export const SIGNAL_TYPES = ["代言", "新品", "联名", "campaign", "门店", "出海", "融资", "人事", "招聘", "其他"];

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
  return decodeEntities(
    String(html || "")
      .replace(/<\/?(?:em|b|strong|span|mark)[^>]*>/gi, "")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatDate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function sortByDateDesc(items) {
  return [...items].sort((a, b) => {
    if (a.publishedAt && b.publishedAt) return a.publishedAt < b.publishedAt ? 1 : -1;
    if (a.publishedAt) return -1;
    if (b.publishedAt) return 1;
    return 0;
  });
}

export function parseRelativeDate(text, now = new Date()) {
  const raw = String(text || "").trim();
  if (!raw) return null;

  const full = raw.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (full) {
    const month = Number(full[2]);
    const day = Number(full[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${full[1]}-${pad2(month)}-${pad2(day)}`;
    }
  }

  const monthDay = raw.match(/(\d{1,2})[-/月](\d{1,2})/);
  if (monthDay) {
    const month = Number(monthDay[1]);
    const day = Number(monthDay[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      let year = now.getFullYear();
      const candidate = new Date(year, month - 1, day);
      if (candidate.getTime() > now.getTime() + 86400000) year -= 1;
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  if (/今天|刚刚/.test(raw)) return formatDate(now);
  const minutesAgo = raw.match(/(\d+)\s*分钟前/);
  if (minutesAgo) return formatDate(new Date(now.getTime() - Number(minutesAgo[1]) * 60000));
  const hoursAgo = raw.match(/(\d+)\s*小时前/);
  if (hoursAgo) return formatDate(new Date(now.getTime() - Number(hoursAgo[1]) * 3600000));
  if (/昨天/.test(raw)) return formatDate(new Date(now.getTime() - 86400000));
  if (/前天/.test(raw)) return formatDate(new Date(now.getTime() - 2 * 86400000));
  const daysAgo = raw.match(/(\d+)\s*天前/);
  if (daysAgo) return formatDate(new Date(now.getTime() - Number(daysAgo[1]) * 86400000));
  return null;
}

export function parseSocialBetaSearch(html, { now = new Date() } = {}) {
  const items = [];
  const seen = new Set();
  const liPattern = /<li[^>]*>([\s\S]*?)<\/li>/gi;
  let match;
  while ((match = liPattern.exec(String(html || ""))) !== null) {
    const chunk = match[1];
    const linkMatch = chunk.match(/href="(https:\/\/socialbeta\.com\/(?:campaign|article)\/\d+)/i);
    if (!linkMatch) continue;
    const url = linkMatch[1];
    if (seen.has(url)) continue;
    const titleMatch = chunk.match(/<div[^>]*class="[^"]*\btit\b[^"]*"[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i);
    const title = cleanTitle(titleMatch ? titleMatch[1] : "");
    if (!title || title.length < 4) continue;
    const dateMatch = chunk.match(/<div[^>]*class="[^"]*\bdate\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const publishedAt = parseRelativeDate(dateMatch ? cleanTitle(dateMatch[1]) : "", now);
    seen.add(url);
    items.push({ title, url, sourceName: "SocialBeta", publishedAt, sourceKey: "socialbeta" });
  }
  return sortByDateDesc(items).slice(0, MAX_ITEMS_PER_SOURCE);
}

export function parseDigitalingSearch(html, { now = new Date() } = {}) {
  const items = [];
  const seen = new Set();
  const liPattern = /<li[^>]*class="[^"]*\bflex\b[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
  let match;
  while ((match = liPattern.exec(String(html || ""))) !== null) {
    const chunk = match[1];
    const titleMatch = chunk.match(/<h5[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!titleMatch) continue;
    const url = titleMatch[1];
    const title = cleanTitle(titleMatch[2]);
    if (!title || seen.has(url)) continue;
    const dateMatch = chunk.match(/<span[^>]*class="[^"]*color_969[^"]*"[^>]*>\s*(20\d{2}-\d{1,2}-\d{1,2})\s*<\/span>/i);
    const publishedAt = dateMatch ? parseRelativeDate(dateMatch[1], now) : null;
    seen.add(url);
    items.push({ title, url, sourceName: "数英", publishedAt, sourceKey: "digitaling" });
  }
  return sortByDateDesc(items).slice(0, MAX_ITEMS_PER_SOURCE);
}

export const BRAND_EVIDENCE_SOURCES = [
  {
    key: "socialbeta",
    name: "SocialBeta",
    url: (brand) => `https://socialbeta.com/search/${encodeURIComponent(brand)}`,
    parse: parseSocialBetaSearch,
  },
  {
    key: "digitaling",
    name: "数英",
    url: (brand) => `https://www.digitaling.com/search?kw=${encodeURIComponent(brand)}`,
    parse: parseDigitalingSearch,
  },
];

async function fetchWithDeadline(fetchImpl, url, init, deadline) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("timeout");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), remaining);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

export function parseGoogleNewsRss(xml, { now = new Date() } = {}) {
  const cutoff = formatDate(new Date(now.getTime() - 90 * 86400000));
  const today = formatDate(now);
  const items = [];
  const blocks = String(xml || "").match(/<item>([\s\S]*?)<\/item>/g) || [];
  for (const block of blocks) {
    const rawTitle = (block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "";
    const link = (block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || "";
    const pubDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || "";
    const sourceName = decodeEntities((block.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || "").trim();
    let title = decodeEntities(rawTitle).trim();
    if (sourceName && title.endsWith(` - ${sourceName}`)) {
      title = title.slice(0, -(sourceName.length + 3)).trim();
    }
    if (!title || !link.includes("/articles/")) continue;
    const time = Date.parse(pubDate);
    if (!Number.isFinite(time)) continue;
    const publishedAt = formatDate(new Date(time));
    if (publishedAt < cutoff || publishedAt > today) continue;
    items.push({
      title,
      url: link,
      publishedAt,
      sourceName: sourceName || "Google 新闻",
      sourceKey: "googlenews",
    });
  }
  return sortByDateDesc(items);
}

export async function resolveGoogleNewsLink(link, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const deadline = options.deadline || Date.now() + 6000;
  const idMatch = String(link || "").match(/\/articles\/([^?]+)/);
  if (!idMatch) return "";
  const id = idMatch[1];
  try {
    const page = await fetchWithDeadline(
      fetchImpl,
      link,
      {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
          "Accept-Language": "zh-CN,zh;q=0.9",
        },
      },
      deadline
    );
    if (!page.ok) return "";
    const html = await page.text();
    const signature = (html.match(/data-n-a-sg="([^"]+)"/) || [])[1] || "";
    const timestamp = (html.match(/data-n-a-ts="([^"]+)"/) || [])[1] || "";
    if (!signature || !timestamp) return "";
    const inner = `["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],${JSON.stringify(id)},${timestamp},${JSON.stringify(signature)}]`;
    const body = new URLSearchParams({ "f.req": JSON.stringify([[["Fbv4je", inner]]]) }).toString();
    const response = await fetchWithDeadline(
      fetchImpl,
      "https://news.google.com/_/DotsSplashUi/data/batchexecute",
      {
        method: "POST",
        headers: {
          "User-Agent": USER_AGENT,
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body,
      },
      deadline
    );
    if (!response.ok) return "";
    const text = await response.text();
    const marker = text.indexOf("garturlres");
    if (marker === -1) return "";
    const match = text.slice(marker).match(/https?:\/\/(?:[^"\\]|\\u[0-9a-fA-F]{4})+/);
    if (!match) return "";
    return match[0].replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  } catch {
    return "";
  }
}

async function fetchGoogleNewsForQuery(query, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now instanceof Date ? options.now : new Date();
  const timeoutMs = options.timeoutMs || GOOGLE_NEWS_TIMEOUT_MS;
  const limit = options.limit || MAX_GOOGLE_NEWS_ITEMS;
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`;
  const baseStatus = {
    key: options.key || "googlenews",
    name: options.name || "Google 新闻",
    ok: false,
    itemCount: 0,
  };
  try {
    const response = await fetchWithDeadline(
      fetchImpl,
      rssUrl,
      {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/rss+xml,application/xml,text/xml,*/*;q=0.8",
          "Accept-Language": "zh-CN,zh;q=0.9",
        },
      },
      deadline
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const xml = await response.text();
    const candidates = parseGoogleNewsRss(xml, { now }).slice(0, limit);
    const resolved = await mapWithConcurrency(candidates, GOOGLE_NEWS_CONCURRENCY, async (item) => {
      const url = await resolveGoogleNewsLink(item.url, { fetchImpl, deadline });
      return url ? { ...item, url } : null;
    });
    const items = sortByDateDesc(resolved.filter(Boolean));
    const ok = items.length > 0;
    return {
      items,
      status: {
        ...baseStatus,
        ok,
        itemCount: items.length,
        elapsedMs: Date.now() - startedAt,
        ...(ok
          ? {}
          : { error: candidates.length === 0 ? "90 天内无新闻条目" : "新闻链接解析失败" }),
      },
    };
  } catch (error) {
    return {
      items: [],
      status: {
        ...baseStatus,
        elapsedMs: Date.now() - startedAt,
        error: error?.name === "AbortError" ? "抓取超时" : String(error?.message || error),
      },
    };
  }
}

export async function fetchGoogleNewsEvidence(brand, options = {}) {
  return fetchGoogleNewsForQuery(brand, options);
}

export async function searchBrandEvidence(brand, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now instanceof Date ? options.now : new Date();
  const timeoutMs = options.timeoutMs || FETCH_TIMEOUT_MS;

  const [settled, googleNews] = await Promise.all([
    Promise.all(
      BRAND_EVIDENCE_SOURCES.map(async (source) => {
        const startedAt = Date.now();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await fetchImpl(source.url(brand), {
            headers: {
              "User-Agent": USER_AGENT,
              Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
              "Accept-Language": "zh-CN,zh;q=0.9",
            },
            signal: controller.signal,
          });
          const html = await response.text();
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const items = source.parse(html, { now, brand });
          return {
            items,
            status: {
              key: source.key,
              name: source.name,
              ok: items.length > 0,
              itemCount: items.length,
              elapsedMs: Date.now() - startedAt,
              ...(items.length > 0 ? {} : { error: "未检索到相关条目" }),
            },
          };
        } catch (error) {
          return {
            items: [],
            status: {
              key: source.key,
              name: source.name,
              ok: false,
              itemCount: 0,
              elapsedMs: Date.now() - startedAt,
              error: error?.name === "AbortError" ? "抓取超时" : String(error?.message || error),
            },
          };
        } finally {
          clearTimeout(timer);
        }
      })
    ),
    fetchGoogleNewsEvidence(brand, { fetchImpl, now }),
  ]);

  const cutoffText = formatDate(new Date(now.getTime() - 90 * 86400000));
  const todayText = formatDate(now);
  const withinWindow = (item) =>
    !item.publishedAt || (item.publishedAt >= cutoffText && item.publishedAt <= todayText);

  const digitalingResult = settled.find((result) => result.status.key === "digitaling");
  if (digitalingResult && !digitalingResult.status.ok) {
    const fallback = await fetchGoogleNewsForQuery(`site:digitaling.com ${brand}`, {
      fetchImpl,
      now,
      timeoutMs: 5000,
      limit: 6,
      key: "digitaling",
      name: "数英",
    });
    if (fallback.items.length > 0) {
      digitalingResult.items = fallback.items.map((item) => ({
        ...item,
        sourceName: "数英",
        sourceKey: "digitaling",
      }));
      digitalingResult.status = {
        ...digitalingResult.status,
        ok: true,
        itemCount: digitalingResult.items.length,
        error: undefined,
        fallback: "google-news",
      };
    }
  }

  const sourceStatus = [...settled.map((result) => result.status), googleNews.status];
  const siteItems = settled.flatMap((result) => result.items).filter(withinWindow);
  const items = sortByDateDesc([...siteItems, ...googleNews.items]);
  return {
    items: items.slice(0, MAX_EVIDENCE_ITEMS),
    sourceStatus,
    degraded: sourceStatus.every((status) => !status.ok),
  };
}

export function brandIntentPrompt({ brand, evidence = [], now = new Date() }) {
  const evidenceLines = evidence.slice(0, MAX_EVIDENCE_ITEMS).map((item, index) => ({
    id: String(index + 1),
    title: item.title,
    source: item.sourceName,
    date: item.publishedAt || "",
    url: item.url,
  }));
  const cutoff = formatDate(new Date(now.getTime() - 90 * 86400000));

  return `你是娱乐/内容项目的招商顾问。请评估品牌「${brand}」当前的赞助意愿：它近期是否有主动做营销、赞助、联名、代言或新品推广的预算和动作，以及现在适不适合联系它谈合作。

信息依据：
1. 你可以联网搜索该品牌的公开营销动作。只采信 ${cutoff} 之后（近 90 天）的动作，更早的不算近期信号。
2. 下面是媒体站内与新闻检索到的近期条目（可能有缺漏）：
${JSON.stringify(evidenceLines, null, 1)}

硬性规则：
- 事实只能来自联网搜索结果或上面的条目；查不到就写「未查到」，不得编造融资、人事、销量等数据。
- 给不出确切来源 URL 的信号，url 留空，不要编 URL；source 写你能确认的来源名。引用上面条目时使用原条目的 URL；引用联网搜索结果时使用你实际检索到的文章 URL。
- 评分是「赞助意愿」的代理判断，只依据公开可见的营销活跃度推断，不代表品牌已确认有赞助预算。分档锚点：
  · 7-10 高：近 30 天有多条明确营销动作（代言/联名/新品/大 campaign），或一次大型 campaign 且持续投放；
  · 4-6 中：近 90 天有零散 1-2 条动作，或只有常规上新/门店类弱动作；
  · 1-3 低：近 90 天几乎查不到可核实动作。
- scoreBasis 列出支撑 desireScore 的 signals 序号（从 1 开始）：1 条依据最高 8 分，2 条最高 9 分，3 条及以上才可给 10 分。
- 若检索到品牌方自己在招品牌/市场/投放/跨界合作/赞助/媒介类岗位（非门店、非配送、非外包、非代理商），可作为 type 为「招聘」的信号并附岗位链接；招聘信号只作辅证，不能单独支撑 7 分以上的评分。
- 每条 signals 必须贴近赞助/营销预算判断，最多 4 条；优先引用上面带 URL 的条目。
- 检索不到任何可核实动作时，signals 返回空数组 []，不要写「未查到」占位条目。

严格只输出 JSON，不要 markdown：
{"brand":"${brand}","desireScore":1到10的整数,"scoreBasis":[1],"scoreLabel":"一句话判断，30字内","signals":[{"type":"代言|新品|联名|campaign|门店|出海|融资|人事|招聘|其他","content":"具体动作，60字内","date":"YYYY-MM-DD 或 空","source":"来源名","url":"http://... 或 空"}],"brandStrategy":"当前营销重点，1-2句","targetAudience":"目标人群，1句","timing":"为什么现在适合/不适合联系，1-2句","approach":"切入角度与话术建议，2句","redFlags":"风险或不确知信息，1句","outreach":{"wechat":"微信开场白 80-140字","emailSubject":"邮件标题 20字内","emailBody":"邮件正文 120-220字","referral":"转介绍话术 60-120字"}}`;
}

function clip(value, max) {
  return String(value ?? "").trim().slice(0, max);
}

function safeUrl(value) {
  const text = String(value || "").trim();
  return /^https?:\/\//i.test(text) ? text.slice(0, 500) : "";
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

export function evidenceLevelFor({ verifiedCount = 0, unverifiedCount = 0 } = {}) {
  const total = verifiedCount + unverifiedCount;
  if (total === 0) return "不足";
  if (verifiedCount >= 2 || (verifiedCount >= 1 && unverifiedCount >= 2)) return "充足";
  return "有限";
}

const SIGNAL_WINDOW_DAYS = 90;

const TITLE_STOP_GRAMS = new Set([
  "品牌", "营销", "广告", "联名", "代言", "新品", "合作", "活动", "发布", "推出",
  "上线", "官宣", "系列", "产品", "消费", "案例", "年度", "本周", "今日", "昨日",
  "值得", "关注", "市场", "中国", "全球", "行业", "报告", "数据", "设计", "趋势",
  "增长", "用户", "故事", "创意", "生意", "公司", "首发", "全新", "打造", "观察",
]);

function bigrams(text) {
  const normalized = String(text || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
  const grams = new Set();
  for (let i = 0; i < normalized.length - 1; i += 1) grams.add(normalized.slice(i, i + 2));
  return grams;
}

export function titleMatchesContent(title, content) {
  const contentGrams = bigrams(content);
  if (contentGrams.size === 0) return false;
  for (const gram of bigrams(title)) {
    if (TITLE_STOP_GRAMS.has(gram)) continue;
    if (contentGrams.has(gram)) return true;
  }
  return false;
}

function validIsoDate(value) {
  const match = String(value || "").trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || month < 1 || month > 12 || day < 1 || day > 31) return "";
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function normalizeOutreach(value) {
  if (!value || typeof value !== "object") return null;
  const outreach = {
    wechat: clip(value.wechat, 300),
    emailSubject: clip(value.emailSubject, 40),
    emailBody: clip(value.emailBody, 500),
    referral: clip(value.referral, 300),
  };
  return Object.values(outreach).some(Boolean) ? outreach : null;
}

export function scoreCeilingForBasis(basisCount = 0) {
  if (basisCount >= 3) return 10;
  if (basisCount === 2) return 9;
  if (basisCount === 1) return 8;
  return 0;
}

function parseScoreBasis(value, signalCount) {
  const raw = Array.isArray(value?.scoreBasis) ? value.scoreBasis : [];
  const seen = new Set();
  const indexes = [];
  for (const entry of raw) {
    const index = Number(entry);
    if (!Number.isInteger(index) || index < 1 || index > signalCount || seen.has(index)) continue;
    seen.add(index);
    indexes.push(index);
  }
  if (indexes.length === 0) {
    for (let index = 1; index <= signalCount; index += 1) indexes.push(index);
  }
  return indexes.sort((a, b) => a - b);
}

export function normalizeBrandIntent(value, { brand, evidence = [], now = new Date() } = {}) {
  const evidenceItems = Array.isArray(evidence) ? evidence : [];
  const evidenceByUrl = new Map();
  for (const item of evidenceItems) {
    const key = normalizeUrlKey(item?.url);
    if (key && !evidenceByUrl.has(key)) evidenceByUrl.set(key, item);
  }

  const rawScore = value?.desireScore;
  const numericScore = rawScore === null || rawScore === undefined || rawScore === "" ? NaN : Number(rawScore);
  const parsedScore = Number.isFinite(numericScore) ? Math.max(1, Math.min(10, Math.round(numericScore))) : null;

  const todayText = formatDate(now);
  const cutoffText = formatDate(new Date(now.getTime() - SIGNAL_WINDOW_DAYS * 86400000));

  const signals = (Array.isArray(value?.signals) ? value.signals : [])
    .map((signal) => {
      const content = clip(signal?.content, 80);
      if (!content || PLACEHOLDER_SIGNAL.test(content)) return null;

      let date = validIsoDate(signal?.date);
      if (date && date < cutoffText) return null;
      if (date && date > todayText) date = "";

      const url = safeUrl(signal?.url);
      const matched = url ? evidenceByUrl.get(normalizeUrlKey(url)) : null;
      const verified = Boolean(matched) && titleMatchesContent(matched.title, content);

      if (!date && matched?.publishedAt) {
        const matchedDate = validIsoDate(matched.publishedAt);
        if (matchedDate && matchedDate >= cutoffText && matchedDate <= todayText) date = matchedDate;
      }

      return {
        type: SIGNAL_TYPES.includes(signal?.type) ? signal.type : "其他",
        content,
        date,
        source: clip(signal?.source, 30) || clip(matched?.sourceName, 30),
        url,
        verified,
      };
    })
    .filter(Boolean)
    .slice(0, 5);

  const verifiedCount = signals.filter((signal) => signal.verified).length;
  const evidenceLevel = evidenceLevelFor({ verifiedCount, unverifiedCount: signals.length - verifiedCount });
  const insufficient = evidenceLevel === "不足";
  const scoreBasis = parseScoreBasis(value, signals.length);
  const hasNonRecruitBasis = scoreBasis.some((index) => signals[index - 1]?.type !== "招聘");
  const ceiling = hasNonRecruitBasis
    ? scoreCeilingForBasis(scoreBasis.length)
    : Math.min(scoreCeilingForBasis(scoreBasis.length), RECRUIT_ONLY_SCORE_CEILING);
  const clampedScore = parsedScore === null ? null : Math.min(parsedScore, ceiling);
  const desireScore = insufficient ? null : clampedScore;
  const desireLevel = desireScore === null ? "不足" : desireScore >= 7 ? "高" : desireScore >= 4 ? "中" : "低";

  return {
    brand: clip(brand, 40) || clip(value?.brand, 40),
    desireScore,
    scoreBasis,
    desireLevel,
    evidenceLevel,
    scoreLabel: insufficient ? "未查到可核实的近期动作" : clip(value?.scoreLabel, 60) || "未查到明确判断依据",
    signals,
    brandStrategy: clip(value?.brandStrategy, 400) || "未查到",
    targetAudience: clip(value?.targetAudience, 400) || "未查到",
    timing: clip(value?.timing, 400) || "未查到",
    approach: insufficient ? "" : clip(value?.approach, 500) || "未查到",
    redFlags: clip(value?.redFlags, 300) || "未查到",
    outreach: insufficient ? null : normalizeOutreach(value?.outreach),
  };
}
