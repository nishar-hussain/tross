import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decimal,
  failure,
  paid,
  enabled,
  retryMetadata,
  Upstream,
} from "../packages/providers/adapter.ts";
test("exact per-token price conversion and conservative allowance", () => {
  assert.equal(decimal("0.000001", 13, true), "10000000");
  assert.equal(decimal("1e-14", 13, true), "1");
  assert.equal(decimal("1.00000009", 7), "10000000");
  assert.throws(() => decimal("-1", 7));
});
test("unsupported endpoint, free model, and missing entitlement", () => {
  assert.equal(enabled("http://169.254.169.254"), false);
  assert.throws(() => paid([], "missing"), /MODEL_NOT_AVAILABLE/);
  assert.throws(
    () => paid([{ model: "free", input_rate: "0", output_rate: "1" }], "free"),
    /FREE_MODEL/,
  );
});
test("classification keeps upstream payment errors internal", () => {
  assert.equal(failure(402).code, "QUOTA_EXHAUSTED");
  assert.equal(failure(429, "90").wait, 90);
  assert.equal(failure(500).uncertain, true);
  assert.equal(failure(401).code, "AUTH_INVALID");
});
test("metadata retries transient reads without repeating paid calls", async () => {
  let attempts = 0;
  const result = await retryMetadata(async () => {
    if (++attempts < 3) throw new Upstream("TRANSIENT");
    return "ready";
  }, true);
  assert.equal(result, "ready");
  assert.equal(attempts, 3);
  attempts = 0;
  await assert.rejects(
    retryMetadata(async () => {
      attempts++;
      throw new Upstream("TRANSIENT", true);
    }, false),
    /TRANSIENT/,
  );
  assert.equal(attempts, 1);
});
