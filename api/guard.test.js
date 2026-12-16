import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  applyGuards,
  errorBody,
  getClientIp,
  isAuthorized,
  resetRateLimits,
  takeRateLimit,
} from "./guard.js";

const originalCode = process.env.ACCESS_CODE;

function fakeRes() {
  const res = { statusCode: 200, body: null, headers: {} };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    res.body = payload;
    return res;
  };
  res.setHeader = (key, value) => {
    res.headers[key] = value;
  };
  return res;
}

afterEach(() => {
  if (originalCode === undefined) delete process.env.ACCESS_CODE;
  else process.env.ACCESS_CODE = originalCode;
  resetRateLimits();
});

test("errorBody wraps code and message", () => {
  assert.deepEqual(errorBody("invalid_input", "bad"), {
    error: { code: "invalid_input", message: "bad" },
  });
});

test("isAuthorized allows all when ACCESS_CODE unset", () => {
  delete process.env.ACCESS_CODE;
  assert.equal(isAuthorized({ headers: {} }), true);
});

test("isAuthorized checks x-access-code when configured", () => {
  process.env.ACCESS_CODE = "secret";
  assert.equal(isAuthorized({ headers: {} }), false);
  assert.equal(isAuthorized({ headers: { "x-access-code": "nope" } }), false);
  assert.equal(isAuthorized({ headers: { "x-access-code": "secret" } }), true);
  assert.equal(isAuthorized({ headers: { "x-access-code": ["secret"] } }), true);
});

test("isAuthorized accepts case, whitespace and full-width variants of the code", () => {
  process.env.ACCESS_CODE = "spz-3vv7ir";
  assert.equal(isAuthorized({ headers: { "x-access-code": "SPZ-3VV7IR" } }), true);
  assert.equal(isAuthorized({ headers: { "x-access-code": "  spz-3vv7ir  " } }), true);
  assert.equal(isAuthorized({ headers: { "x-access-code": "ｓｐｚ－３ｖｖ７ｉｒ" } }), true);
  assert.equal(isAuthorized({ headers: { "x-access-code": "spz-3vv7i" } }), false);
});

test("applyGuards rejects wrong code with 401", () => {
  process.env.ACCESS_CODE = "secret";
  const res = fakeRes();
  const passed = applyGuards({ headers: { "x-access-code": "wrong" } }, res);
  assert.equal(passed, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error.code, "unauthorized");
});

test("applyGuards rejects the 21st request in a minute with 429", () => {
  delete process.env.ACCESS_CODE;
  resetRateLimits();
  for (let i = 0; i < 20; i += 1) {
    const allowed = fakeRes();
    assert.equal(applyGuards({ headers: { "x-forwarded-for": "1.2.3.4" } }, allowed), true);
  }

  const res = fakeRes();
  const passed = applyGuards({ headers: { "x-forwarded-for": "1.2.3.4" } }, res);
  assert.equal(passed, false);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.error.code, "rate_limited");

  const other = fakeRes();
  assert.equal(applyGuards({ headers: { "x-forwarded-for": "5.6.7.8" } }, other), true);
});

test("rate limit window slides after 60s", () => {
  resetRateLimits();
  const now = 1_000_000;
  for (let i = 0; i < 20; i += 1) takeRateLimit("9.9.9.9", now);
  assert.equal(takeRateLimit("9.9.9.9", now), false);
  assert.equal(takeRateLimit("9.9.9.9", now + 61_000), true);
});

test("getClientIp prefers the first forwarder address", () => {
  assert.equal(getClientIp({ headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" } }), "1.1.1.1");
  assert.equal(getClientIp({ headers: {}, socket: { remoteAddress: "3.3.3.3" } }), "3.3.3.3");
  assert.equal(getClientIp({ headers: {} }), "unknown");
});
