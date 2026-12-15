import assert from "node:assert/strict";
import test from "node:test";

import {
  assessPrompt,
  isCooperated,
  matchesExclusive,
  normalizeAssessResults,
  normalizeProfile,
  timingLevel,
  validateAssessRequest,
} from "./assessCore.js";

const NOW = new Date("2026-12-15T00:00:00Z");

const profile = normalizeProfile({
  name: "某音乐节",
  type: "音乐节",
  city: "成都",
  schedule: "2026-06",
  audience: "18-28 岁",
  scale: "2 万人",
  rights: "舞台冠名、现场展位",
  exclusives: "啤酒，饮料",
});

const candidate = {
  brand: "瑞幸",
  evidence: [
    {
      idx: "1",
      title: "瑞幸新品广告出圈了",
      url: "https://www.digitaling.com/articles/111.html",
      sourceName: "数英",
      publishedAt: "2026-12-14",
    },
  ],
};

const modelValue = {
  results: [
    {
      brand: "瑞幸",
      tier: "值得接触",
      brandCategory: "咖啡茶饮",
      criteria: {
        audience: { level: "高", reason: "年轻人群重合" },
        scenario: { level: "高", reason: "新品动作适合现场曝光" },
        timing: { level: "近期", reason: "昨天刚出稿" },
      },
      reasons: ["新品 campaign 适合联名"],
      evidenceIds: ["1"],
      outreach: { wechat: "你好", emailSubject: "想法", emailBody: "正文", referral: "引荐" },
    },
  ],
};

test("normalizeProfile caps fields and splits exclusives string", () => {
  const p = normalizeProfile({ name: "x".repeat(100), exclusives: "啤酒， 饮料、白酒" });
  assert.equal(p.name.length, 60);
  assert.deepEqual(p.exclusives, ["啤酒", "饮料", "白酒"]);
});

test("validateAssessRequest rejects missing name, empty candidates and 9 candidates", () => {
  assert.ok(validateAssessRequest({ profile: {}, candidates: [candidate] }).error);
  assert.ok(validateAssessRequest({ profile, candidates: [] }).error);
  const nine = Array.from({ length: 9 }, () => candidate);
  assert.ok(validateAssessRequest({ profile, candidates: nine }).error);
});

test("validateAssessRequest truncates brand and renumbers evidence after filtering", () => {
  const result = validateAssessRequest({
    profile,
    candidates: [
      {
        brand: "x".repeat(100),
        evidence: [
          { title: "no url" },
          { title: "ok", url: "https://a.example/1" },
          { title: "ok2", url: "https://a.example/2" },
        ],
      },
    ],
  });
  assert.equal(result.error, undefined);
  assert.equal(result.candidates[0].brand.length, 40);
  assert.equal(result.candidates[0].evidence.length, 2);
  assert.deepEqual(result.candidates[0].evidence.map((e) => e.idx), ["1", "2"]);
});

test("timingLevel maps recent, old and unknown dates", () => {
  assert.equal(timingLevel([{ publishedAt: "2026-12-15" }], NOW), "近期");
  assert.equal(timingLevel([{ publishedAt: "2026-12-05" }], NOW), "偏旧");
  assert.equal(timingLevel([{ publishedAt: null }], NOW), "未知");
  assert.equal(timingLevel([], NOW), "未知");
});

test("matchesExclusive does case-insensitive two-way substring match", () => {
  assert.equal(matchesExclusive("啤酒饮料", ["啤酒"]), "啤酒");
  assert.equal(matchesExclusive("美妆", ["啤酒", "饮料"]), null);
  assert.equal(matchesExclusive("", ["啤酒"]), null);
});

test("isCooperated matches case-insensitively", () => {
  assert.equal(isCooperated("Budweiser", ["budweiser"]), true);
  assert.equal(isCooperated("百威", ["喜力"]), false);
});

test("normalizeAssessResults keeps a valid 值得接触 result with all five criteria", () => {
  const [result] = normalizeAssessResults(modelValue, {
    profile,
    candidates: [candidate],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.tier, "值得接触");
  assert.equal(result.brandCategory, "咖啡茶饮");
  assert.deepEqual(Object.keys(result.criteria).sort(), [
    "audience",
    "cooperation",
    "exclusivity",
    "scenario",
    "timing",
  ]);
  assert.equal(result.criteria.timing.level, "近期");
  assert.equal(result.criteria.exclusivity.hit, false);
  assert.equal(result.criteria.cooperation.hit, false);
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].url, candidate.evidence[0].url);
  assert.equal(result.evidence[0].idx, "1");
  assert.deepEqual(result.evidenceIds, ["1"]);
  assert.equal(result.outreach.wechat, "你好");
});

test("normalizeAssessResults downgrades 值得接触 without valid evidenceIds", () => {
  const value = { results: [{ ...modelValue.results[0], evidenceIds: [] }] };
  const [result] = normalizeAssessResults(value, {
    profile,
    candidates: [candidate],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.tier, "观察");
  assert.ok(result.reasons.includes("判断未引用证据，已降级"));
});

test("normalizeAssessResults downgrades 值得接触 with unknown evidenceIds", () => {
  const value = { results: [{ ...modelValue.results[0], evidenceIds: ["9"] }] };
  const [result] = normalizeAssessResults(value, {
    profile,
    candidates: [candidate],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.tier, "观察");
});

test("normalizeAssessResults forces 排除 when category hits an exclusive", () => {
  const value = {
    results: [{ ...modelValue.results[0], brandCategory: "啤酒饮料", tier: "值得接触" }],
  };
  const [result] = normalizeAssessResults(value, {
    profile,
    candidates: [candidate],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.tier, "排除");
  assert.equal(result.criteria.exclusivity.hit, true);
  assert.match(result.criteria.exclusivity.reason, /啤酒/);
  assert.equal(result.outreach, null);
});

test("normalizeAssessResults forces 排除 for cooperated brands", () => {
  const [result] = normalizeAssessResults(modelValue, {
    profile,
    candidates: [candidate],
    cooperated: ["瑞幸"],
    now: NOW,
  });
  assert.equal(result.tier, "排除");
  assert.equal(result.criteria.cooperation.hit, true);
});

test("normalizeAssessResults marks evidence-less candidates as 证据不足 and ignores model output", () => {
  const [result] = normalizeAssessResults(modelValue, {
    profile,
    candidates: [{ brand: "某品牌", evidence: [] }],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.tier, "证据不足");
  assert.equal(result.outreach, null);
  assert.equal(result.evidence.length, 0);
  assert.match(result.reasons[0], /未抓到/);
});

test("normalizeAssessResults sorts by tier order", () => {
  const candidates = [
    { brand: "A", evidence: [] },
    { ...candidate, brand: "瑞幸" },
  ];
  const results = normalizeAssessResults(
    { results: [{ ...modelValue.results[0], brand: "瑞幸" }] },
    { profile, candidates, cooperated: [], now: NOW }
  );
  assert.equal(results[0].tier, "值得接触");
  assert.equal(results[results.length - 1].tier, "证据不足");
});

test("assessPrompt embeds profile, evidence ids and the no-fabrication rule", () => {
  const prompt = assessPrompt({ profile, candidates: [candidate] });
  assert.match(prompt, /某音乐节/);
  assert.match(prompt, /瑞幸新品广告出圈了/);
  assert.match(prompt, /禁止补充输入之外的/);
  assert.match(prompt, /"id":\s*"1"/);
});

test("assessPrompt marks empty profile fields as 未填", () => {
  const emptyProfile = normalizeProfile({ name: "某音乐节" });
  const prompt = assessPrompt({ profile: emptyProfile, candidates: [candidate] });
  assert.match(prompt, /"type": "未填"/);
  assert.match(prompt, /"exclusives": "未填"/);
});

test("normalizeAssessResults matches model output by candidate id even when brand differs", () => {
  const value = { results: [{ ...modelValue.results[0], id: "1", brand: "瑞幸咖啡" }] };
  const [result] = normalizeAssessResults(value, {
    profile,
    candidates: [candidate],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.brand, "瑞幸");
  assert.equal(result.tier, "值得接触");
});

test("normalizeAssessResults aligns model ids with evidence-bearing candidates only", () => {
  const candidates = [{ brand: "空品牌", evidence: [] }, candidate];
  const value = { results: [{ ...modelValue.results[0], id: "1", brand: "完全不同的名字" }] };
  const results = normalizeAssessResults(value, {
    profile,
    candidates,
    cooperated: [],
    now: NOW,
  });
  assert.equal(results.find((result) => result.brand === "空品牌").tier, "证据不足");
  assert.equal(results.find((result) => result.brand === "瑞幸").tier, "值得接触");
});

test("normalizeAssessResults flags missing model judgment instead of defaulting to 中", () => {
  const [result] = normalizeAssessResults({ results: [] }, {
    profile,
    candidates: [candidate],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.tier, "观察");
  assert.equal(result.criteria.audience.level, "未知");
  assert.equal(result.criteria.scenario.level, "未知");
  assert.ok(result.reasons.some((reason) => reason.includes("模型未返回")));
});

test("normalizeAssessResults downgrades 值得接触 when newest evidence is not recent", () => {
  const oldCandidate = {
    ...candidate,
    evidence: [{ ...candidate.evidence[0], publishedAt: "2026-12-01" }],
  };
  const [result] = normalizeAssessResults(modelValue, {
    profile,
    candidates: [oldCandidate],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.criteria.timing.level, "偏旧");
  assert.equal(result.tier, "观察");
  assert.ok(result.reasons.some((reason) => reason.includes("非近期")));
});

test("normalizeAssessResults downgrades 值得接触 when evidence has no date", () => {
  const undated = {
    ...candidate,
    evidence: [{ ...candidate.evidence[0], publishedAt: null }],
  };
  const [result] = normalizeAssessResults(modelValue, {
    profile,
    candidates: [undated],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.criteria.timing.level, "未知");
  assert.equal(result.tier, "观察");
  assert.ok(result.reasons.some((reason) => reason.includes("非近期")));
});

test("normalizeAssessResults forces 排除 when brand name hits an exclusive", () => {
  const beerBrand = {
    brand: "青岛啤酒",
    evidence: [
      {
        idx: "1",
        title: "某夏日夜活动记录",
        url: "https://a.example/beer",
        sourceName: "测试源",
        publishedAt: "2026-12-14",
      },
    ],
  };
  const value = {
    results: [{ ...modelValue.results[0], id: "1", brand: "青岛啤酒", brandCategory: "酒类" }],
  };
  const [result] = normalizeAssessResults(value, {
    profile,
    candidates: [beerBrand],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.tier, "排除");
  assert.match(result.criteria.exclusivity.reason, /品牌名/);
  assert.equal(result.outreach, null);
});

test("normalizeAssessResults forces 排除 when an evidence title hits an exclusive", () => {
  const brand = {
    brand: "百威",
    evidence: [
      {
        idx: "1",
        title: "百威推出啤酒新品",
        url: "https://a.example/bud",
        sourceName: "测试源",
        publishedAt: "2026-12-14",
      },
    ],
  };
  const value = {
    results: [{ ...modelValue.results[0], id: "1", brand: "百威", brandCategory: "酒类" }],
  };
  const [result] = normalizeAssessResults(value, {
    profile,
    candidates: [brand],
    cooperated: [],
    now: NOW,
  });
  assert.equal(result.tier, "排除");
  assert.match(result.criteria.exclusivity.reason, /证据标题/);
});
