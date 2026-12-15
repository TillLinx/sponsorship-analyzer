import assert from "node:assert/strict";
import test from "node:test";

import {
  ACTION_TYPES,
  brandReviewPrompt,
  discoverBrandActions,
  fetchSource,
  normalizeBrandReview,
  parseListPage,
  SOURCES,
} from "./discoverBrandsCore.js";

const digitaling = SOURCES.find((source) => source.key === "digitaling");
const meihua = SOURCES.find((source) => source.key === "meihua");
const NOW = new Date("2026-12-15T00:00:00Z");

const digitalingHtml = `
<ul>
  <li><a href="https://www.digitaling.com/articles/111.html"><img src="x.jpg" alt="图"></a></li>
  <li><a href="https://www.digitaling.com/articles/111.html">瑞幸新品广告出圈了</a><span>2026-12-14</span></li>
  <li><a href="https://www.digitaling.com/articles/222.html">某品牌联名快闪活动记录</a><span>2026-12-10</span></li>
  <li><a href="https://www.digitaling.com/about">关于我们</a></li>
  <li><a href="https://www.digitaling.com/articles/111.html">重复链接</a></li>
</ul>`;

test("parseListPage extracts titled links with dates and skips images/nav/duplicates", () => {
  const items = parseListPage(digitalingHtml, digitaling, { now: NOW });
  assert.equal(items.length, 2);
  assert.equal(items[0].title, "瑞幸新品广告出圈了");
  assert.equal(items[0].url, "https://www.digitaling.com/articles/111.html");
  assert.equal(items[0].publishedAt, "2026-12-14");
  assert.equal(items[1].title, "某品牌联名快闪活动记录");
  assert.equal(items[1].publishedAt, "2026-12-10");
});

test("parseListPage resolves relative meihua links and month-day dates", () => {
  const html = `<a href="/shots/123" target="_blank">喜茶和许飞的灵感瞬间</a><span>12月11日</span>`;
  const items = parseListPage(html, meihua, { now: NOW });
  assert.equal(items.length, 1);
  assert.equal(items[0].url, "https://www.meihua.info/shots/123");
  assert.equal(items[0].publishedAt, "2026-12-11");
});

test("parseListPage leaves publishedAt null when no date near", () => {
  const html = `<a href="https://socialbeta.com/campaign/999">没有日期的一条品牌活动记录</a>`;
  const socialbeta = SOURCES.find((source) => source.key === "socialbeta");
  const items = parseListPage(html, socialbeta, { now: NOW });
  assert.equal(items.length, 1);
  assert.equal(items[0].publishedAt, null);
});

test("parseListPage picks the nearest date when both sides of the link carry dates", () => {
  const html = `<span>2026-12-14</span><a href="https://www.digitaling.com/articles/333.html">某品牌新品活动标题</a><div>${"x".repeat(100)}</div><span>2026-11-01</span>`;
  const items = parseListPage(html, digitaling, { now: NOW });
  assert.equal(items.length, 1);
  assert.equal(items[0].publishedAt, "2026-12-14");
});

function fakeFetch(html, status = 200) {
  return async () => ({ ok: status >= 200 && status < 300, status, text: async () => html });
}

test("fetchSource marks HTTP 200 with zero parsed items as not ok", async () => {
  const result = await fetchSource(digitaling, {
    fetchImpl: fakeFetch("<html><body>blocked</body></html>"),
    now: NOW,
  });
  assert.equal(result.status.ok, false);
  assert.equal(result.status.itemCount, 0);
  assert.match(result.status.error, /解析到 0 条/);
});

test("fetchSource marks network error as not ok", async () => {
  const result = await fetchSource(digitaling, {
    fetchImpl: async () => {
      throw new Error("boom");
    },
    now: NOW,
  });
  assert.equal(result.status.ok, false);
  assert.match(result.status.error, /boom/);
});

test("fetchSource returns ok with item count when items parse", async () => {
  const result = await fetchSource(digitaling, { fetchImpl: fakeFetch(digitalingHtml), now: NOW });
  assert.equal(result.status.ok, true);
  assert.equal(result.status.itemCount, 2);
  assert.equal(result.items.length, 2);
});

test("discoverBrandActions flags degraded when every source fails", async () => {
  const result = await discoverBrandActions({
    sources: [digitaling, meihua],
    fetchImpl: async () => {
      throw new Error("down");
    },
    now: NOW,
  });
  assert.equal(result.degraded, true);
  assert.equal(result.items.length, 0);
  assert.equal(result.sourceStatus.every((status) => status.ok === false), true);
});

test("discoverBrandActions merges items, sorts by date and assigns string ids", async () => {
  const meihuaHtml = `<a href="/shots/456">某新品首发活动现场记录</a><span>2026-12-15</span>`;
  const fetchImpl = async (url) => {
    const html = url.includes("digitaling") ? digitalingHtml : meihuaHtml;
    return { ok: true, status: 200, text: async () => html };
  };
  const result = await discoverBrandActions({ sources: [digitaling, meihua], fetchImpl, now: NOW });
  assert.equal(result.degraded, false);
  assert.equal(result.items.length, 3);
  assert.equal(result.items[0].publishedAt, "2026-12-15");
  assert.equal(result.items[0].sourceName, "梅花网");
  assert.equal(result.items[0].id, "1");
  assert.equal(result.items[1].id, "2");
  assert.equal(result.items[0].brand, null);
  assert.equal(result.items[0].actionType, null);
});

test("normalizeBrandReview applies valid entries and ignores unknown ids", () => {
  const items = [
    { id: "1", title: "a", brand: null, actionType: null },
    { id: "2", title: "b", brand: null, actionType: null },
  ];
  const value = {
    items: [
      { id: "1", brand: "瑞幸", actionType: "代言" },
      { id: "2", brand: "某品牌", actionType: "乱写" },
      { id: "9", brand: "不存在", actionType: "其他" },
    ],
  };
  const out = normalizeBrandReview(value, items);
  assert.equal(out.length, 2);
  assert.equal(out[0].brand, "瑞幸");
  assert.equal(out[0].actionType, "代言");
  assert.equal(out[1].actionType, "其他");
  assert.equal(items[0].brand, null);
});

test("brandReviewPrompt includes at most 30 titles and the whitelist", () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ id: String(i + 1), title: `标题${i + 1}` }));
  const prompt = brandReviewPrompt(items);
  assert.match(prompt, /标题30/);
  assert.doesNotMatch(prompt, /标题31/);
  for (const type of ACTION_TYPES) assert.match(prompt, new RegExp(type));
});
