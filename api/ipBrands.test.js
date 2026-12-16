import assert from "node:assert/strict";
import test from "node:test";

import { ipBrandsPrompt, normalizeIpBrands } from "./ipBrandsCore.js";

const CANDIDATES = [
  {
    id: "c1",
    brand: "瑞幸",
    items: [
      { id: "2", title: "瑞幸官宣代言人", url: "https://example.com/2", sourceName: "广告门", publishedAt: "2026-12-14", actionType: "代言", brand: "瑞幸" },
      { id: "3", title: "瑞幸联名新品", url: "https://example.com/3", sourceName: "SocialBeta", publishedAt: "2026-12-13", actionType: "联名", brand: "瑞幸" },
    ],
  },
  {
    id: "c2",
    brand: "某机构",
    items: [
      { id: "4", title: "某机构年度观察", url: "https://example.com/4", sourceName: "广告门", publishedAt: "2026-12-12", actionType: "其他", brand: "某机构" },
    ],
  },
];

test("ipBrandsPrompt embeds the IP, candidate items and tier rules", () => {
  const prompt = ipBrandsPrompt("9 月杭州城市青年骑行节，约 3000 人，18–30 岁", CANDIDATES);
  assert.match(prompt, /城市青年骑行节/);
  assert.match(prompt, /瑞幸官宣代言人/);
  assert.match(prompt, /"id":"c1"/);
  assert.match(prompt, /whyFit/);
  assert.match(prompt, /非品牌方/);
  assert.match(prompt, /至少 2 条/);
});

test("normalizeIpBrands keeps 优先联系 with two cited ids and resolves evidence", () => {
  const value = {
    results: [
      { id: "c1", tier: "优先联系", category: "咖啡饮品", whyFit: "年轻受众与联名活跃度契合", angle: "联名杯与现场补给站", evidenceIds: ["2", "3"] },
      { id: "c2", tier: "优先联系", category: "行业机构", whyFit: "x", angle: "", evidenceIds: ["4"] },
    ],
  };
  const results = normalizeIpBrands(value, CANDIDATES);
  const luckin = results.find((item) => item.brand === "瑞幸");
  assert.equal(luckin.tier, "优先联系");
  assert.equal(luckin.whyFit, "年轻受众与联名活跃度契合");
  assert.equal(luckin.angle, "联名杯与现场补给站");
  assert.equal(luckin.evidence.length, 2);
  assert.equal(luckin.evidence[0].title, "瑞幸官宣代言人");
  assert.deepEqual(luckin.evidenceIds, ["1", "2"]);
  const org = results.find((item) => item.brand === "某机构");
  assert.equal(org.tier, "暂缓");
  assert.equal(org.whyFit, "非品牌方");
  assert.equal(results[0].brand, "瑞幸");
});

test("normalizeIpBrands downgrades 优先联系 with fewer than two valid citations", () => {
  const results = normalizeIpBrands(
    { results: [{ id: "c1", tier: "优先联系", category: "咖啡", whyFit: "契合", angle: "联名", evidenceIds: ["2", "999"] }] },
    CANDIDATES
  );
  const luckin = results.find((item) => item.brand === "瑞幸");
  assert.equal(luckin.tier, "观察");
  assert.equal(luckin.evidence.length, 1);
  assert.equal(luckin.evidence[0].title, "瑞幸官宣代言人");
});

test("normalizeIpBrands degrades gracefully without model output", () => {
  const results = normalizeIpBrands({}, CANDIDATES);
  const luckin = results.find((item) => item.brand === "瑞幸");
  assert.equal(luckin.tier, "观察");
  assert.match(luckin.whyFit, /模型未返回/);
  assert.ok(luckin.evidence.length > 0);
  assert.equal(results.find((item) => item.brand === "某机构").tier, "暂缓");
});
