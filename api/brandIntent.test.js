import assert from "node:assert/strict";
import test from "node:test";

import {
  brandIntentPrompt,
  normalizeBrandIntent,
  parseDigitalingSearch,
  parseRelativeDate,
  parseSocialBetaSearch,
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

test("brandIntentPrompt includes scoring anchors and the scoreBasis rule", () => {
  const prompt = brandIntentPrompt({ brand: "瑞幸", evidence: [], now: NOW });
  assert.match(prompt, /分档锚点/);
  assert.match(prompt, /scoreBasis/);
  assert.match(prompt, /1 条依据最高 8 分/);
});

test("normalizeBrandIntent maps mid and low scores", () => {
  const mid = normalizeBrandIntent({ desireScore: 5, signals: [{ content: "零散动作" }] }, { brand: "A", now: NOW });
  const low = normalizeBrandIntent({ desireScore: 2, outreach: null, signals: [{ content: "少量动作" }] }, { brand: "B", now: NOW });
  assert.equal(mid.desireLevel, "中");
  assert.equal(low.desireLevel, "低");
  assert.equal(low.outreach, null);
});
