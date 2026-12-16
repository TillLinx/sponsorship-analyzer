import test from "node:test";
import assert from "node:assert/strict";
import { adaptVercelHandler } from "./_adapter.js";
import { readEnv } from "../../api/env.js";

test("adapter maps Cloudflare request and env into the Vercel-style handler", async () => {
  const seen = {};
  const handler = async (req, res) => {
    seen.method = req.method;
    seen.body = req.body;
    seen.accessCode = req.headers["x-access-code"];
    seen.ip = req.headers["x-forwarded-for"];
    res.setHeader("x-test", "1").status(201).json({ ok: true });
  };
  const onRequest = adaptVercelHandler(handler);
  const request = new Request("https://example.test/api/brand-intent", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-access-code": "secret",
      "cf-connecting-ip": "203.0.113.7",
    },
    body: JSON.stringify({ brand: "瑞幸" }),
  });

  const response = await onRequest({ request, env: { ACCESS_CODE: "secret" } });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("x-test"), "1");
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(seen.method, "POST");
  assert.equal(seen.body, '{"brand":"瑞幸"}');
  assert.equal(seen.accessCode, "secret");
  assert.equal(seen.ip, "203.0.113.7");
});

test("adapter turns an unexpected handler throw into a 500 JSON error", async () => {
  const onRequest = adaptVercelHandler(async () => {
    throw new Error("boom");
  });
  const response = await onRequest({ request: new Request("https://example.test/api/x"), env: {} });
  assert.equal(response.status, 500);
  const body = await response.json();
  assert.equal(body.error.code, "internal_error");
});

test("readEnv falls back to the Cloudflare binding env when process.env lacks the key", () => {
  const previous = globalThis.__SPONSORSHIP_ENV__;
  const saved = process.env.ACCESS_CODE;
  delete process.env.ACCESS_CODE;
  try {
    globalThis.__SPONSORSHIP_ENV__ = { ACCESS_CODE: "cf-secret" };
    assert.equal(readEnv("ACCESS_CODE"), "cf-secret");
    process.env.ACCESS_CODE = "node-secret";
    assert.equal(readEnv("ACCESS_CODE"), "node-secret");
  } finally {
    if (saved === undefined) delete process.env.ACCESS_CODE;
    else process.env.ACCESS_CODE = saved;
    if (previous === undefined) delete globalThis.__SPONSORSHIP_ENV__;
    else globalThis.__SPONSORSHIP_ENV__ = previous;
  }
});
