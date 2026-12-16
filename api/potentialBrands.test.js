import assert from "node:assert/strict";
import test from "node:test";

import { normalizePotentialBrands, pickCandidateBrands, potentialBrandsPrompt } from "./potentialBrandsCore.js";

const ITEMS = [
  { id: "1", title: "某行业观察", sourceName: "广告门", publishedAt: "2026-12-15", actionType: "其他", brand: "某机构", url: "https://example.com/1" },
  { id: "2", title: "瑞幸官宣代言人", sourceName: "广告门", publishedAt: "2026-12-14", actionType: "代言", brand: "瑞幸", url: "https://example.com/2" },
  { id: "3", title: "瑞幸联名新品", sourceName: "SocialBeta", publishedAt: "2026-12-13", actionType: "联名", brand: "瑞幸", url: "https://example.com/3" },
  { id: "4", title: "青岛啤酒音乐节联名", sourceName: "梅花网", publishedAt: "2026-12-12", actionType: "联名", brand: "青岛啤酒", url: "https://example.com/4" },
  { id: "5", title: "无品牌条目", sourceName: "梅花网", publishedAt: "2026-12-12", actionType: null, brand: null, url: "https://example.com/5" },
];
const NOW = new Date("2026-12-15T00:00:00Z");

test("pickCandidateBrands merges brands, scores by action weight and recency, caps items", () => {
  const candidates = pickCandidateBrands([...ITEMS, ...Array.from({ length: 6 }, (_, i) => ({
    id: String(10 + i), title: `新品${i}`, sourceName: "广告门", publishedAt: `2026-12-0${i + 1}`, actionType: "新品", brand: `品牌${i}`, url: `https://example.com/${i}`,
  }))], { maxBrands: 3, now: NOW });
  assert.equal(candidates.length, 3);
  assert.equal(candidates[0].brand, "瑞幸");
  assert.equal(candidates[0].items.length, 2);
  assert.equal(candidates[1].brand, "青岛啤酒");
  assert.equal(candidates[2].brand, "品牌5");
});

test("pickCandidateBrands decays old actions below recent activity", () => {
  const items = [
    { id: "1", title: "旧代言", sourceName: "广告门", publishedAt: "2026-11-01", actionType: "代言", brand: "旧代言品牌", url: "https://example.com/1" },
    { id: "2", title: "今日 campaign 一", sourceName: "数英", publishedAt: "2026-12-15", actionType: "campaign", brand: "活跃品牌", url: "https://example.com/2" },
    { id: "3", title: "今日 campaign 二", sourceName: "数英", publishedAt: "2026-12-15", actionType: "campaign", brand: "活跃品牌", url: "https://example.com/3" },
  ];
  const candidates = pickCandidateBrands(items, { now: NOW });
  assert.equal(candidates[0].brand, "活跃品牌");
  assert.equal(candidates[1].brand, "旧代言品牌");
});

test("pickCandidateBrands merges brand name variants", () => {
  const items = [
    { id: "1", title: "a", sourceName: "数英", publishedAt: "2026-12-14", actionType: "代言", brand: "瑞幸咖啡", url: "https://example.com/1" },
    { id: "2", title: "b", sourceName: "SocialBeta", publishedAt: "2026-12-13", actionType: "联名", brand: "瑞幸", url: "https://example.com/2" },
    { id: "3", title: "c", sourceName: "广告门", publishedAt: "2026-12-12", actionType: "联名", brand: "瑞幸咖啡", url: "https://example.com/3" },
  ];
  const candidates = pickCandidateBrands(items, { now: NOW });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].brand, "瑞幸咖啡");
  assert.equal(candidates[0].items.length, 3);
  assert.equal(candidates[0].items.every((item) => item.brand === "瑞幸咖啡"), true);
});

test("pickCandidateBrands counts a cross-source duplicate action once", () => {
  const items = [
    { id: "1", title: "瑞幸官宣刘亦菲为品牌代言人", sourceName: "数英", publishedAt: "2026-12-15", actionType: "代言", brand: "瑞幸", url: "https://example.com/a" },
    { id: "2", title: "瑞幸官宣刘亦菲为品牌代言人", sourceName: "SocialBeta", publishedAt: "2026-12-15", actionType: "代言", brand: "瑞幸", url: "https://example.com/b" },
    { id: "3", title: "某竞品发布冬季新品系列", sourceName: "数英", publishedAt: "2026-12-14", actionType: "campaign", brand: "竞品", url: "https://example.com/c" },
    { id: "4", title: "某竞品开启线下快闪活动", sourceName: "数英", publishedAt: "2026-12-14", actionType: "campaign", brand: "竞品", url: "https://example.com/d" },
  ];
  const candidates = pickCandidateBrands(items, { now: NOW });
  const luckin = candidates.find((candidate) => candidate.brand === "瑞幸");
  assert.equal(luckin.items.length, 1);
  assert.equal(candidates[0].brand, "竞品");
});

test("potentialBrandsPrompt includes candidate ids, titles and tier rules", () => {
  const candidates = pickCandidateBrands(ITEMS, { now: NOW });
  const prompt = potentialBrandsPrompt(candidates);
  assert.match(prompt, /瑞幸官宣代言人/);
  assert.match(prompt, /"id":"c1"/);
  assert.match(prompt, /优先联系/);
  assert.match(prompt, /非品牌方/);
});

test("normalizePotentialBrands matches by id, downgrades thin or uncited 优先联系 and resolves evidence", () => {
  const candidates = pickCandidateBrands(ITEMS, { now: NOW });
  const value = {
    results: [
      { id: "c1", tier: "优先联系", category: "咖啡饮品", whyNow: "近期代言动作", angle: "音乐节联名", evidenceIds: ["2", "3"] },
      { id: "c2", tier: "优先联系", category: "啤酒", whyNow: "无引用", angle: "冠名", evidenceIds: ["999"] },
      { id: "c3", tier: "暂缓", category: "行业机构", whyNow: "非品牌方", angle: "", evidenceIds: [] },
    ],
  };
  const results = normalizePotentialBrands(value, candidates);
  const luckin = results.find((result) => result.brand === "瑞幸");
  assert.equal(luckin.tier, "优先联系");
  assert.equal(luckin.evidence.length, 2);
  assert.equal(luckin.evidence[0].title, "瑞幸官宣代言人");
  assert.deepEqual(luckin.evidenceIds, ["1", "2"]);
  const beer = results.find((result) => result.brand === "青岛啤酒");
  assert.equal(beer.tier, "观察");
  const agency = results.find((result) => result.brand === "某机构");
  assert.equal(agency.tier, "暂缓");
  assert.equal(results[0].tier, "优先联系");
  assert.equal(results[results.length - 1].tier, "暂缓");
});

test("normalizePotentialBrands downgrades 优先联系 backed by only one cited action", () => {
  const candidates = pickCandidateBrands(ITEMS, { now: NOW });
  const results = normalizePotentialBrands(
    { results: [{ id: "c1", tier: "优先联系", category: "咖啡饮品", whyNow: "单条动作", angle: "联名", evidenceIds: ["2"] }] },
    candidates
  );
  const luckin = results.find((result) => result.brand === "瑞幸");
  assert.equal(luckin.tier, "观察");
  assert.equal(luckin.evidence.length, 1);
});

test("normalizePotentialBrands forces non-brand entities to 暂缓 even when the model says 优先联系", () => {
  const candidates = pickCandidateBrands(
    [{ id: "1", title: "某广告公司案例", sourceName: "数英", publishedAt: "2026-12-15", actionType: "campaign", brand: "某广告公司", url: "https://example.com/1" }],
    { now: NOW }
  );
  const results = normalizePotentialBrands(
    { results: [{ id: "c1", tier: "优先联系", category: "营销服务", whyNow: "近期活动", angle: "联名", evidenceIds: ["1"] }] },
    candidates
  );
  assert.equal(results[0].tier, "暂缓");
  assert.equal(results[0].whyNow, "非品牌方");
});

test("normalizePotentialBrands degrades gracefully without model output", () => {
  const candidates = pickCandidateBrands(ITEMS, { now: NOW });
  const results = normalizePotentialBrands({}, candidates);
  const regular = results.filter((result) => result.brand !== "某机构");
  assert.equal(regular.every((result) => result.tier === "观察"), true);
  assert.ok(regular.every((result) => result.whyNow.includes("模型未返回")));
  assert.ok(regular.every((result) => result.evidence.length > 0));
  const agency = results.find((result) => result.brand === "某机构");
  assert.equal(agency.tier, "暂缓");
  assert.equal(agency.whyNow, "非品牌方");
});
