import assert from "node:assert/strict";
import test from "node:test";

import { buildBrandShareText, buildPotentialShareText, formatUtc8 } from "./shareText.js";

test("buildBrandShareText renders a standalone verdict card with evidence and links", () => {
  const text = buildBrandShareText({
    checkedAt: "2026-12-16T03:20:00.000Z",
    brand: "瑞幸",
    result: {
      brand: "瑞幸",
      desireScore: 9,
      desireLevel: "高",
      evidenceLevel: "充足",
      scoreLabel: "近30天多条大campaign，营销预算活跃",
      signals: [
        { type: "代言", content: "新广告出现五个刘亦菲", date: "2026-12-10", source: "数英", url: "https://example.com/a", verified: true },
        { type: "campaign", content: "联动保洁大叔拍广告", date: "2026-12-14", source: "联网搜索", url: "", verified: false },
      ],
      brandStrategy: "高频联名维持年轻化声量",
      targetAudience: "一二线城市年轻白领",
      timing: "未来 4–6 周是接触窗口",
      redFlags: "预算可能已被 IP 方占满",
      approach: "以 IP 联名延续内容切入",
      outreach: { wechat: "你好" },
    },
  });
  assert.match(text, /^赞助意愿研判 · 瑞幸/);
  assert.match(text, /数据时点：2026-12-16 11:20 \(UTC\+8\)/);
  assert.match(text, /评分：9 \/ 10 · 高意愿 · 证据充足/);
  assert.match(text, /1\. 2026-12-10｜代言｜新广告出现五个刘亦菲（数英，已核验）\n   https:\/\/example\.com\/a/);
  assert.match(text, /2\. 2026-12-14｜campaign｜联动保洁大叔拍广告（联网搜索，未核验）/);
  assert.match(text, /当前营销重点：高频联名维持年轻化声量/);
  assert.match(text, /切入角度：以 IP 联名延续内容切入/);
  assert.equal(text.includes("你好"), false);
});

test("buildBrandShareText states no-score outcome without advice when evidence is insufficient", () => {
  const text = buildBrandShareText({
    checkedAt: "2026-12-16T03:20:00.000Z",
    brand: "某品牌",
    result: { brand: "某品牌", desireScore: null, desireLevel: "不足", evidenceLevel: "不足", signals: [], approach: "", outreach: null },
  });
  assert.match(text, /评分：未出分（证据不足）/);
  assert.match(text, /未生成切入角度与话术/);
  assert.equal(text.includes("近期动作与信号"), false);
});

test("buildPotentialShareText lists tiers, evidence links and paused brands", () => {
  const text = buildPotentialShareText({
    generatedAt: "2026-12-16T03:30:00.000Z",
    itemCount: 137,
    brandCount: 46,
    sourceStatus: [
      { name: "数英", ok: true, itemCount: 30 },
      { name: "梅花网", ok: false, itemCount: 0 },
    ],
    results: [
      {
        brand: "岚图",
        tier: "优先联系",
        category: "新能源汽车",
        whyNow: "官宣全球代言人",
        angle: "代言人线下活动",
        evidence: [
          { idx: "1", title: "王一博成为岚图品牌全球代言人", url: "https://example.com/1", sourceName: "SocialBeta", publishedAt: "2026-12-15" },
          { idx: "2", title: "王一博×岚图功夫片", url: "https://example.com/2", sourceName: "广告门", publishedAt: "2026-12-14" },
        ],
      },
      { brand: "谷粒多", tier: "观察", category: "乳制品", whyNow: "单条联名", angle: "怀旧联名", evidence: [] },
      { brand: "某媒体", tier: "暂缓", category: "", whyNow: "非品牌方", angle: "", evidence: [] },
    ],
  });
  assert.match(text, /^潜在品牌扫描/);
  assert.match(text, /候选 3 个（优先联系 1 · 观察 1 · 暂缓 1）/);
  assert.match(text, /来源：数英 30 条 · 梅花网 不可用/);
  assert.match(text, /【优先联系】岚图（新能源汽车）/);
  assert.match(text, /#1 王一博成为岚图品牌全球代言人（SocialBeta · 2026-12-15）\n   https:\/\/example\.com\/1/);
  assert.match(text, /【观察】谷粒多/);
  assert.match(text, /另有 1 个暂缓（非品牌方或信号不足）：某媒体/);
});

test("buildPotentialShareText handles an empty result set", () => {
  const text = buildPotentialShareText({ generatedAt: "2026-12-16T03:30:00.000Z", itemCount: 0, brandCount: 0, results: [] });
  assert.match(text, /本次没有筛出优先联系或观察的品牌/);
});

test("formatUtc8 shifts to UTC+8", () => {
  assert.equal(formatUtc8("2026-12-16T16:30:00.000Z"), "2026-12-17 00:30 (UTC+8)");
});
