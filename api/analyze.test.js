import assert from "node:assert/strict";
import test from "node:test";

import { normalizeResult } from "./analyze.js";

test("normalizeResult preserves customized outreach copy", () => {
  const result = normalizeResult({
    score: 8,
    scoreLabel: "适合近期接触",
    approach: "围绕新品上市和年轻人群曝光切入。",
    outreach: {
      wechat: "你好，关注到 A 品牌最近在新品上市上动作明显，想和你聊一个年轻人群曝光的合作思路。",
      emailSubject: "关于 A 品牌新品上市传播的合作想法",
      emailBody: "你好，关注到 A 品牌最近在新品上市上动作明显。结合你们的年轻消费人群，可以从内容共创和线下场景曝光切入。",
      referral: "我最近在看 A 品牌新品上市阶段的传播机会，如果你认识他们市场负责人，方便帮我引荐一下吗？",
    },
  });

  assert.equal(result.outreach.wechat.includes("新品上市"), true);
  assert.equal(result.outreach.emailSubject, "关于 A 品牌新品上市传播的合作想法");
  assert.equal(result.outreach.emailBody.includes("内容共创"), true);
  assert.equal(result.outreach.referral.includes("引荐"), true);
});

test("normalizeResult provides conservative outreach fallbacks", () => {
  const result = normalizeResult({
    score: 4,
    scoreLabel: "信息不足",
    approach: "先用轻量资源测试合作意向。",
  });

  assert.equal(result.outreach.wechat.includes("轻量资源测试合作意向"), true);
  assert.equal(result.outreach.emailSubject.length > 0, true);
  assert.equal(result.outreach.emailBody.includes("轻量资源测试合作意向"), true);
  assert.equal(result.outreach.referral.includes("引荐"), true);
});
