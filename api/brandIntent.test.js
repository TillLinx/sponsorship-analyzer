import assert from "node:assert/strict";
import test from "node:test";

import {
  brandIntentPrompt,
  normalizeBrandIntent,
  parseDigitalingSearch,
  parseGoogleNewsRss,
  parseRelativeDate,
  parseSocialBetaSearch,
  resolveGoogleNewsLink,
  searchBrandEvidence,
  titleMatchesContent,
} from "./brandIntentCore.js";

const NOW = new Date("2026-12-15T08:00:00");

test("parseRelativeDate handles relative, month-day and full dates", () => {
  assert.equal(parseRelativeDate("昨天 13:30", NOW), "2026-12-14");
  assert.equal(parseRelativeDate("前天 17:00", NOW), "2026-12-13");
  assert.equal(parseRelativeDate("3分钟前", NOW), "2026-12-15");
  assert.equal(parseRelativeDate("2小时前", NOW), "2026-12-15");
  assert.equal(parseRelativeDate("3 天前", NOW), "2026-12-12");
  assert.equal(parseRelativeDate("12-11", NOW), "2026-12-11");
  assert.equal(parseRelativeDate("2026-11-10", NOW), "2026-11-10");
  assert.equal(parseRelativeDate("", NOW), null);
});

test("parseRelativeDate rolls a month-day date back a year when it lies ahead", () => {
  const jan2 = new Date("2027-01-02T08:00:00");
  assert.equal(parseRelativeDate("12月30日", jan2), "2026-12-30");
  assert.equal(parseRelativeDate("12月16日", NOW), "2026-12-16");
});

test("parseSocialBetaSearch extracts campaign entries with relative dates", () => {
  const html = `<ul>
    <li><a class="pic" href="https://socialbeta.com/campaign/29227"><img src="x.jpg" /></a>
      <div class="con">
        <div class="tit"><a target="_blank" href="https://socialbeta.com/campaign/29227">联动沈阳保洁大叔，瑞幸也拍出老钱风了！</a></div>
        <div class="date">昨天 13:30</div>
      </div>
    </li>
    <li><a href="https://socialbeta.com/article/111558">无标题块</a></li>
  </ul>`;
  const items = parseSocialBetaSearch(html, { now: NOW });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "联动沈阳保洁大叔，瑞幸也拍出老钱风了！");
  assert.equal(items[0].url, "https://socialbeta.com/campaign/29227");
  assert.equal(items[0].publishedAt, "2026-12-14");
  assert.equal(items[0].sourceName, "SocialBeta");
});

test("parseDigitalingSearch extracts title, url and date", () => {
  const html = `<ul class="nsh_con_list">
    <li class="flex">
      <div class="flex_1 lh_24">
        <h5 class="substr_one"><a href="https://www.digitaling.com/articles/1621255.html" target="_blank">一眼劝退，<em>瑞幸</em>KPL联名杯丑到我不敢下嘴</a></h5>
        <div class="flex l_center font_12"><span class="color_969 mg_r_16">2026-11-10</span></div>
      </div>
    </li>
  </ul>`;
  const items = parseDigitalingSearch(html, { now: NOW });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "一眼劝退，瑞幸KPL联名杯丑到我不敢下嘴");
  assert.equal(items[0].url, "https://www.digitaling.com/articles/1621255.html");
  assert.equal(items[0].publishedAt, "2026-11-10");
  assert.equal(items[0].sourceName, "数英");
});

test("searchBrandEvidence isolates source failures", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("socialbeta")) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          `<li><div class="tit"><a href="https://socialbeta.com/campaign/1">瑞幸新款上市</a></div><div class="date">今天</div></li>`,
      };
    }
    throw new Error("HTTP 403");
  };
  const result = await searchBrandEvidence("瑞幸", { fetchImpl, now: NOW });
  assert.equal(result.items.length, 1);
  assert.equal(result.degraded, false);
  assert.equal(result.sourceStatus.find((status) => status.key === "socialbeta").ok, true);
  assert.equal(result.sourceStatus.find((status) => status.key === "digitaling").ok, false);
  assert.match(result.sourceStatus.find((status) => status.key === "digitaling").error, /403/);
});

test("parseGoogleNewsRss keeps recent items, strips the source suffix and drops stale or future entries", () => {
  const xml = `<rss><channel>
    <item><title>瑞幸推出新联名 - 界面新闻</title><link>https://news.google.com/rss/articles/AAA?oc=5</link><pubDate>Mon, 14 Dec 2026 02:00:00 GMT</pubDate><source url="https://www.jiemian.com">界面新闻</source></item>
    <item><title>旧闻标题 - 某媒体</title><link>https://news.google.com/rss/articles/BBB?oc=5</link><pubDate>Wed, 01 Jul 2026 07:00:00 GMT</pubDate><source url="https://x.com">某媒体</source></item>
    <item><title>未来条目 - 某媒体</title><link>https://news.google.com/rss/articles/CCC?oc=5</link><pubDate>Thu, 31 Dec 2026 07:00:00 GMT</pubDate><source url="https://x.com">某媒体</source></item>
  </channel></rss>`;
  const items = parseGoogleNewsRss(xml, { now: NOW });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "瑞幸推出新联名");
  assert.equal(items[0].sourceName, "界面新闻");
  assert.equal(items[0].publishedAt, "2026-12-14");
  assert.equal(items[0].sourceKey, "googlenews");
});

test("resolveGoogleNewsLink reads the signature and decodes the original URL", async () => {
  const calls = [];
  const decoded = `["wrb.fr","Fbv4je","[\\"garturlres\\",\\"https://example.com/news/1?x=1\\u0026y=2\\",1]"]`;
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes("/rss/articles/")) {
      return {
        ok: true,
        status: 200,
        text: async () => `<html data-n-a-sg="SIG123" data-n-a-ts="1700000000"></html>`,
      };
    }
    return { ok: true, status: 200, text: async () => decoded };
  };
  const url = await resolveGoogleNewsLink("https://news.google.com/rss/articles/ABC123?oc=5", { fetchImpl });
  assert.equal(url, "https://example.com/news/1?x=1&y=2");
  assert.equal(calls.length, 2);
  assert.match(calls[1], /batchexecute/);
});

test("searchBrandEvidence merges Google news items and reports the source", async () => {
  const rss = `<rss><channel>
    <item><title>瑞幸推出新联名 - 界面新闻</title><link>https://news.google.com/rss/articles/AAA?oc=5</link><pubDate>Mon, 14 Dec 2026 02:00:00 GMT</pubDate><source url="https://www.jiemian.com">界面新闻</source></item>
  </channel></rss>`;
  const fetchImpl = async (url) => {
    if (url.includes("socialbeta.com/search")) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          `<li><div class="tit"><a href="https://socialbeta.com/campaign/1">瑞幸新款上市</a></div><div class="date">今天</div></li>`,
      };
    }
    if (url.includes("digitaling.com/search")) throw new Error("HTTP 403");
    if (url.includes("news.google.com/rss/search")) {
      return { ok: true, status: 200, text: async () => rss };
    }
    if (url.includes("/rss/articles/")) {
      return {
        ok: true,
        status: 200,
        text: async () => `<html data-n-a-sg="SIG" data-n-a-ts="1700000000"></html>`,
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => `[\\"garturlres\\",\\"https://www.jiemian.com/article/1.html\\",1]`,
    };
  };
  const result = await searchBrandEvidence("瑞幸", { fetchImpl, now: NOW });
  const googleItem = result.items.find((item) => item.sourceKey === "googlenews");
  assert.equal(googleItem.url, "https://www.jiemian.com/article/1.html");
  assert.equal(googleItem.title, "瑞幸推出新联名");
  assert.equal(googleItem.sourceName, "界面新闻");
  const googleStatus = result.sourceStatus.find((status) => status.key === "googlenews");
  assert.equal(googleStatus.ok, true);
  assert.equal(googleStatus.itemCount, 1);
  assert.equal(result.sourceStatus.length, 3);
});

test("searchBrandEvidence falls back to a Google News site query when digitaling is blocked", async () => {
  const siteRss = `<rss><channel>
    <item><title>瑞幸联名新动作 - 数英 DIGITALING</title><link>https://news.google.com/rss/articles/SITE1?oc=5</link><pubDate>Mon, 14 Dec 2026 02:00:00 GMT</pubDate><source url="https://www.digitaling.com">数英 DIGITALING</source></item>
  </channel></rss>`;
  const fetchImpl = async (url) => {
    if (url.includes("socialbeta.com/search")) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          `<li><div class="tit"><a href="https://socialbeta.com/campaign/1">瑞幸新款上市</a></div><div class="date">今天</div></li>`,
      };
    }
    if (url.includes("digitaling.com/search")) {
      return { ok: false, status: 403, text: async () => "forbidden" };
    }
    if (url.includes("news.google.com/rss/search")) {
      const isSiteQuery = url.includes("site%3Adigitaling.com");
      return { ok: true, status: 200, text: async () => (isSiteQuery ? siteRss : "<rss><channel></channel></rss>") };
    }
    if (url.includes("/rss/articles/")) {
      return {
        ok: true,
        status: 200,
        text: async () => `<html data-n-a-sg="SIG" data-n-a-ts="1700000000"></html>`,
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => `[\\"garturlres\\",\\"https://www.digitaling.com/articles/9.html\\",1]`,
    };
  };
  const result = await searchBrandEvidence("瑞幸", { fetchImpl, now: NOW });
  const digitaling = result.sourceStatus.find((status) => status.key === "digitaling");
  assert.equal(digitaling.ok, true);
  assert.equal(digitaling.itemCount, 1);
  assert.equal(digitaling.fallback, "google-news");
  const item = result.items.find((entry) => entry.sourceKey === "digitaling");
  assert.equal(item.url, "https://www.digitaling.com/articles/9.html");
  assert.equal(item.sourceName, "数英");
});

test("searchBrandEvidence drops site evidence older than 90 days", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("socialbeta.com/search")) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          `<ul>
            <li><div class="tit"><a href="https://socialbeta.com/campaign/1">瑞幸最近的新动作</a></div><div class="date">今天</div></li>
            <li><div class="tit"><a href="https://socialbeta.com/campaign/2">瑞幸很久以前的旧动作</a></div><div class="date">2026-09-01</div></li>
          </ul>`,
      };
    }
    if (url.includes("digitaling.com/search")) {
      return { ok: false, status: 403, text: async () => "forbidden" };
    }
    if (url.includes("news.google.com/rss/search")) {
      return { ok: true, status: 200, text: async () => "<rss><channel></channel></rss>" };
    }
    throw new Error(`unexpected url ${url}`);
  };
  const result = await searchBrandEvidence("瑞幸", { fetchImpl, now: NOW });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].url, "https://socialbeta.com/campaign/1");
});

test("brandIntentPrompt embeds brand, evidence and no-fabrication rules", () => {
  const prompt = brandIntentPrompt({
    brand: "瑞幸",
    evidence: [{ title: "瑞幸联名杯", sourceName: "SocialBeta", publishedAt: "2026-12-14", url: "https://socialbeta.com/campaign/1" }],
    now: NOW,
  });
  assert.match(prompt, /瑞幸/);
  assert.match(prompt, /瑞幸联名杯/);
  assert.match(prompt, /不得编造/);
  assert.match(prompt, /desireScore/);
  assert.match(prompt, /2026-09-16/);
  assert.match(prompt, /代理判断/);
});

test("normalizeBrandIntent clamps score, derives level and sanitizes fields", () => {
  const result = normalizeBrandIntent(
    {
      desireScore: 12,
      scoreLabel: "高频联名，预算活跃",
      signals: [
        { type: "联名", content: "与 KPL 联名", date: "2026-12-01", source: "腾讯新闻", url: "https://example.com/1" },
        { type: "野路子", content: "未知类型信号", url: "javascript:alert(1)" },
        { type: "", content: "" },
      ],
      brandStrategy: "高频联名与新品",
      outreach: { wechat: "你好", emailSubject: "", emailBody: "", referral: "" },
    },
    { brand: "瑞幸", now: NOW }
  );
  assert.equal(result.brand, "瑞幸");
  assert.equal(result.desireScore, 9);
  assert.deepEqual(result.scoreBasis, [1, 2]);
  assert.equal(result.desireLevel, "高");
  assert.equal(result.evidenceLevel, "有限");
  assert.equal(result.signals.length, 2);
  assert.equal(result.signals[0].verified, false);
  assert.equal(result.signals[1].type, "其他");
  assert.equal(result.signals[1].url, "");
  assert.equal(result.targetAudience, "未查到");
  assert.equal(result.outreach.wechat, "你好");
});

test("normalizeBrandIntent verifies signal URLs against evidence and backfills metadata", () => {
  const evidence = [
    { title: "瑞幸联名杯", url: "https://socialbeta.com/campaign/29227", sourceName: "SocialBeta", publishedAt: "2026-12-14" },
  ];
  const result = normalizeBrandIntent(
    {
      desireScore: 8,
      signals: [
        { type: "联名", content: "瑞幸 × KPL 联名杯", url: "https://socialbeta.com/campaign/29227/" },
        { type: "联名", content: "某未核验动作", url: "https://example.com/news/1", source: "某媒体" },
      ],
    },
    { brand: "瑞幸", evidence, now: NOW }
  );
  assert.equal(result.evidenceLevel, "有限");
  assert.equal(result.desireScore, 8);
  assert.equal(result.desireLevel, "高");
  assert.equal(result.signals[0].verified, true);
  assert.equal(result.signals[0].source, "SocialBeta");
  assert.equal(result.signals[0].date, "2026-12-14");
  assert.equal(result.signals[1].verified, false);
  assert.equal(result.signals[1].source, "某媒体");
});

test("normalizeBrandIntent requires the signal content to match the cited evidence item", () => {
  const evidence = [
    { title: "某咖啡品牌新品发布会", url: "https://socialbeta.com/campaign/1", sourceName: "SocialBeta", publishedAt: "2026-12-14" },
  ];
  const result = normalizeBrandIntent(
    {
      desireScore: 8,
      signals: [
        { type: "联名", content: "与某运动品牌联名推出限定包装", url: "https://socialbeta.com/campaign/1" },
      ],
    },
    { brand: "某咖啡", evidence, now: NOW }
  );
  assert.equal(result.signals[0].verified, false);
  assert.equal(result.evidenceLevel, "有限");
  assert.equal(titleMatchesContent("某咖啡品牌新品发布会", "与某运动品牌联名推出限定包装"), false);
});

test("normalizeBrandIntent yields 充足 for two verified signals or one verified plus two unverified", () => {
  const evidence = [
    { title: "瑞幸联名杯上线", url: "https://socialbeta.com/campaign/1", sourceName: "SocialBeta", publishedAt: "2026-12-14" },
    { title: "瑞幸官宣新代言人", url: "https://socialbeta.com/campaign/2", sourceName: "SocialBeta", publishedAt: "2026-12-13" },
  ];
  const twoVerified = normalizeBrandIntent(
    {
      desireScore: 8,
      signals: [
        { type: "联名", content: "瑞幸联名杯上线", url: "https://socialbeta.com/campaign/1" },
        { type: "代言", content: "瑞幸官宣新代言人", url: "https://socialbeta.com/campaign/2" },
      ],
    },
    { brand: "瑞幸", evidence, now: NOW }
  );
  assert.equal(twoVerified.evidenceLevel, "充足");
  assert.equal(twoVerified.desireScore, 8);

  const oneVerifiedTwoUnverified = normalizeBrandIntent(
    {
      desireScore: 8,
      signals: [
        { type: "联名", content: "瑞幸联名杯上线", url: "https://socialbeta.com/campaign/1" },
        { type: "新品", content: "某媒体提到的新品动作", url: "https://example.com/a" },
        { type: "门店", content: "某媒体提到的新店动作", url: "https://example.com/b" },
      ],
    },
    { brand: "瑞幸", evidence, now: NOW }
  );
  assert.equal(oneVerifiedTwoUnverified.evidenceLevel, "充足");
});

test("normalizeBrandIntent suppresses score when site evidence exists but signals are empty", () => {
  const evidence = Array.from({ length: 5 }, (_, i) => ({
    title: `瑞幸出现在某周报第${i}期`,
    url: `https://socialbeta.com/article/${i}`,
    sourceName: "SocialBeta",
    publishedAt: "2026-12-14",
  }));
  const result = normalizeBrandIntent(
    { desireScore: 9, scoreLabel: "近期动作频繁", signals: [] },
    { brand: "瑞幸", evidence, now: NOW }
  );
  assert.equal(result.evidenceLevel, "不足");
  assert.equal(result.desireScore, null);
  assert.equal(result.desireLevel, "不足");
  assert.equal(result.scoreLabel, "未查到可核实的近期动作");
  assert.equal(result.approach, "");
  assert.equal(result.outreach, null);
});

test("normalizeBrandIntent treats a placeholder not-found signal as no evidence", () => {
  const result = normalizeBrandIntent(
    {
      desireScore: 1,
      scoreBasis: [1],
      scoreLabel: "近90天未查到任何可核实营销动作",
      signals: [
        {
          type: "其他",
          content: "未查到2026-09-17之后该品牌的代言、联名、新品推广等公开动作",
          date: "",
          source: "联网搜索",
          url: "",
        },
      ],
    },
    { brand: "蓝海星辰量子烘焙实验室", now: NOW }
  );
  assert.equal(result.signals.length, 0);
  assert.equal(result.evidenceLevel, "不足");
  assert.equal(result.desireScore, null);
  assert.equal(result.desireLevel, "不足");
  assert.equal(result.approach, "");
  assert.equal(result.outreach, null);
});

test("normalizeBrandIntent drops stale signals and clears invalid or future dates", () => {
  const result = normalizeBrandIntent(
    {
      desireScore: 6,
      signals: [
        { type: "联名", content: "三个月前的旧动作", date: "2026-09-10", url: "https://example.com/old" },
        { type: "新品", content: "近期的未核验动作", date: "2026-12-14", url: "https://example.com/new" },
        { type: "门店", content: "日期写坏的动作", date: "上周三", url: "https://example.com/bad" },
        { type: "代言", content: "日期在未来的动作", date: "2027-01-05", url: "https://example.com/future" },
      ],
    },
    { brand: "某品牌", now: NOW }
  );
  assert.equal(result.signals.length, 3);
  assert.equal(result.signals.some((signal) => signal.content === "三个月前的旧动作"), false);
  assert.equal(result.signals[0].date, "2026-12-14");
  assert.equal(result.signals[1].date, "");
  assert.equal(result.signals[2].date, "");
});

test("normalizeBrandIntent caps the score by the number of cited basis signals", () => {
  const signals = [
    { type: "联名", content: "信号一", url: "https://example.com/1" },
    { type: "代言", content: "信号二", url: "https://example.com/2" },
    { type: "新品", content: "信号三", url: "https://example.com/3" },
  ];
  const one = normalizeBrandIntent({ desireScore: 10, scoreBasis: [1], signals }, { brand: "A", now: NOW });
  assert.equal(one.desireScore, 8);
  assert.deepEqual(one.scoreBasis, [1]);
  const two = normalizeBrandIntent({ desireScore: 10, scoreBasis: ["1", "2"], signals }, { brand: "B", now: NOW });
  assert.equal(two.desireScore, 9);
  const three = normalizeBrandIntent({ desireScore: 10, scoreBasis: [1, 2, 3], signals }, { brand: "C", now: NOW });
  assert.equal(three.desireScore, 10);
  assert.deepEqual(three.scoreBasis, [1, 2, 3]);
  const invalid = normalizeBrandIntent({ desireScore: 10, scoreBasis: [99], signals }, { brand: "D", now: NOW });
  assert.deepEqual(invalid.scoreBasis, [1, 2, 3]);
  assert.equal(invalid.desireScore, 10);
});

test("normalizeBrandIntent keeps recruiting signals and caps a recruit-only basis at 6", () => {
  const recruitOnly = normalizeBrandIntent(
    {
      desireScore: 9,
      scoreBasis: [1],
      signals: [
        { type: "招聘", content: "在招品牌投放总监，负责跨界合作", date: "2026-12-10", url: "https://example.com/job" },
      ],
    },
    { brand: "A", now: NOW }
  );
  assert.equal(recruitOnly.signals[0].type, "招聘");
  assert.equal(recruitOnly.desireScore, 6);
  assert.equal(recruitOnly.desireLevel, "中");

  const mixed = normalizeBrandIntent(
    {
      desireScore: 10,
      scoreBasis: [1, 2, 3],
      signals: [
        { type: "联名", content: "瑞幸联名上线", date: "2026-12-10", url: "https://example.com/1" },
        { type: "招聘", content: "在招品牌投放总监", date: "2026-12-11", url: "https://example.com/2" },
        { type: "招聘", content: "在招跨界合作经理", date: "2026-12-12", url: "https://example.com/3" },
      ],
    },
    { brand: "B", now: NOW }
  );
  assert.equal(mixed.desireScore, 10);
});

test("brandIntentPrompt includes scoring anchors and the scoreBasis rule", () => {
  const prompt = brandIntentPrompt({ brand: "瑞幸", evidence: [], now: NOW });
  assert.match(prompt, /分档锚点/);
  assert.match(prompt, /scoreBasis/);
  assert.match(prompt, /1 条依据最高 8 分/);
  assert.match(prompt, /招聘/);
  assert.match(prompt, /不能单独支撑 7 分以上/);
});

test("normalizeBrandIntent maps mid and low scores", () => {
  const mid = normalizeBrandIntent({ desireScore: 5, signals: [{ content: "零散动作" }] }, { brand: "A", now: NOW });
  const low = normalizeBrandIntent({ desireScore: 2, outreach: null, signals: [{ content: "少量动作" }] }, { brand: "B", now: NOW });
  assert.equal(mid.desireLevel, "中");
  assert.equal(low.desireLevel, "低");
  assert.equal(low.outreach, null);
});
