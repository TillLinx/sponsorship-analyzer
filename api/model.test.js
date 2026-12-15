import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { callModel, extractJson, ModelError } from "./model.js";

const originalKey = process.env.BAILIAN_API_KEY;

function setKey(value) {
  if (value === undefined) delete process.env.BAILIAN_API_KEY;
  else process.env.BAILIAN_API_KEY = value;
}

afterEach(() => setKey(originalKey));

test("callModel returns content on success", async () => {
  setKey("test-key");
  const fetchImpl = async (url, options) => {
    assert.match(url, /\/chat\/completions$/);
    assert.equal(options.headers.Authorization, "Bearer test-key");
    assert.equal(JSON.parse(options.body).enable_thinking, false);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "hello" } }] }) };
  };
  const content = await callModel({ messages: [{ role: "user", content: "hi" }], fetchImpl });
  assert.equal(content, "hello");
});

test("callModel throws missing_key without api key", async () => {
  setKey(undefined);
  await assert.rejects(
    () => callModel({ messages: [] }),
    (error) => error instanceof ModelError && error.code === "missing_key"
  );
});

test("callModel maps HTTP failure to model_failed", async () => {
  setKey("test-key");
  const fetchImpl = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(
    () => callModel({ messages: [], fetchImpl }),
    (error) => error instanceof ModelError && error.code === "model_failed"
  );
});

test("callModel maps abort to model_timeout", async () => {
  setKey("test-key");
  const fetchImpl = async () => {
    const error = new Error("aborted");
    error.name = "AbortError";
    throw error;
  };
  await assert.rejects(
    () => callModel({ messages: [], fetchImpl }),
    (error) => error instanceof ModelError && error.code === "model_timeout"
  );
});

test("extractJson strips think tags and code fences", () => {
  assert.deepEqual(extractJson('<think>reasoning</think>\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('prefix {"b":2} suffix'), { b: 2 });
});

test("extractJson throws model_failed on non-JSON", () => {
  assert.throws(
    () => extractJson("no json here"),
    (error) => error instanceof ModelError && error.code === "model_failed"
  );
});
