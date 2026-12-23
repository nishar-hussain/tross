import test from "node:test";
import assert from "node:assert/strict";
import { budget, price, rank, units, chat } from "../packages/shared/core.ts";
import { speech, speechRate } from "../packages/shared/service.ts";
const example = {
  id: "A",
  provider: "sandbox",
  model: "m",
  available: "1000000000",
  left_today: "1000000000",
  input_rate: "10000000",
  output_rate: "30000000",
  live: true,
  bulk: true,
  minimum: "1",
  history: "1110",
  bps: 7000,
  ms: 200,
  created: new Date(),
};
const fast = { ...example, id: "B", bps: 8000, ms: 25, history: "1111111" };
test("integer pricing, caps and rounding", () => {
  assert.equal(
    units({ ...example, input_rate: "1", output_rate: "1" }, 1, 1),
    2n,
  );
  assert.equal(price(1000000000n, 7000).amount, "700000000");
  for (const max of [1n, 100n, 12345678n, 999999999999999n]) {
    const q = budget(max, 10n ** 18n, 7013, 50);
    if (q) assert(BigInt(price(q, 7013, 50).total) <= max);
    assert(BigInt(price(q + 1n, 7013, 50).total) > max);
  }
});
test("speech preset and manual prices reach buyer quotes", () => {
  const speechOffer = {
    ...example,
    model: speech,
    input_rate: String(speechRate * 1000000n),
    output_rate: "0",
    bulk: false,
  };
  for (const [bps, perThousand] of [
    [5000, "400000"],
    [7000, "560000"],
    [8000, "640000"],
    [8750, "700000"],
    [10000, "800000"],
  ] as const) {
    assert.equal(price(speechRate * 1000n, bps).amount, perThousand);
    const quote = rank(
      [{ ...speechOffer, bps }],
      { model: speech },
      "x402",
      128,
      0,
    ).ranked[0];
    assert.equal(quote.amount, price(speechRate * 128n, bps).amount);
  }
});
test("T04–06 exact eligibility and price tolerance", () => {
  const route = (p: any = {}, a: any = example) =>
    rank([fast, a], { model: "m", ...p }, "x402", 128, 128).ranked[0]?.id;
  assert.equal(route(), "A");
  assert.equal(route({}, { ...example, available: "0" }), "B");
  assert.equal(
    route({}, { ...example, blocked: new Date(Date.now() + 99999) }),
    "B",
  );
  for (const p of [
    { minDiscountBps: 3001 },
    { model: "wrong" },
    { maxTotalAtomic: "1" },
    { blockedProviders: ["sandbox"] },
  ])
    assert.equal(route(p), undefined);
  for (const objective of ["LATENCY", "RELIABILITY"]) {
    assert.equal(route({ objective, priceToleranceBps: 1000 }), "A");
    assert.equal(route({ objective, priceToleranceBps: 1500 }), "B");
  }
  assert.equal(route({ maxLatencyMs: 100 }, { ...example, ms: null }), "B");
  assert.equal(route({ objective: "MANUAL", offerId: "B" }), "B");
});
test("No streaming, arbitrary upstream or parameter passthrough", () => {
  const b = {
    model: "m",
    messages: [{ role: "user", content: "test" }],
    max_tokens: 12,
  };
  for (const args of [
    { stream: true },
    { max_tokens: 513 },
    { url: "https://example.com" },
  ])
    assert(!chat.safeParse({ ...b, ...args }).success);
});
test("1,000 offer routing computation p95 < 100ms", () => {
  const offers = Array.from({ length: 1000 }, (_, i) => ({
    ...example,
    id: String(i),
    bps: 500 + ((7919 * i) % 9500),
  }));
  const samples = [];
  for (let i = 0; i < 110; i++) {
    const t = performance.now();
    assert(
      rank(offers, { model: "m" }, "x402", 128, 128).ranked.length === 1000,
    );
    if (i >= 10) samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  console.log("Routing milliseconds", { p50: samples[49], p95: samples[94] });
  assert(samples[94] < 100);
});
