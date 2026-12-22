import { test } from "node:test";
import assert from "node:assert/strict";
import { trustScore } from "../packages/shared/trust.ts";
test("A sandbox quota is not purchased balance. New sellers have no reliability points", () => {
  const s = trustScore(true, true, 9, 9);
  assert.equal(s.grade, "CAPACITY_VERIFIED");
  assert.equal(s.score, 60);
  assert.equal(s.components.purchasedBalance, 0);
  assert.equal(s.components.reliability, 0);
});
test("Reliability uses classified outcomes and cannot authorize service or enable bulk", () => {
  assert.equal(trustScore(false, true, 10, 10).components.reliability, 19);
  assert.equal(trustScore(false, true, 10, 5).components.reliability, 14);
  assert.equal(trustScore(false, false, 100, 100).grade, "PENDING");
  assert.equal(trustScore(false, true, 100, 100).grade, "SERVICE_VERIFIED");
});
import { readSpecification } from "../packages/providers/spec.ts";
import { units } from "../packages/shared/core.ts";
import { weather, weatherInput } from "../packages/shared/service.ts";
test("Read-only OpenAPI import never resolves references or accepts write operations", () => {
  const get = {
    operationId: "current",
    responses: {
      200: { content: { "application/json": { schema: { type: "object" } } } },
    },
  };
  const spec = (path: any) =>
    JSON.stringify({
      openapi: "3.1.0",
      servers: [{ url: "https://example.org" }],
      paths: { "/current": path },
    });
  assert.equal(readSpecification(spec({ get })).operations[0].id, "current");
  for (const attack of [
    { post: get },
    { get: { ...get, callbacks: {} } },
    { get: { ...get, $ref: "https://example.org/external" } },
    { get: { ...get, "x-code": "anything" } },
  ])
    assert.throws(() => readSpecification(spec(attack)));
});
test("Fixed operation has deterministic pricing and rejects arbitrary inputs", () => {
  assert.equal(units({ model: weather }, 100, 200), 10000n);
  assert.throws(() =>
    weatherInput.parse({ city: "Mumbai", url: "https://example.org" }),
  );
});
