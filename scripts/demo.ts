import assert from "node:assert/strict";
import { actor, base, list } from "./fixtures.ts";
import { db, pool, demo } from "../packages/database/index.ts";
import { setTimeout as wait } from "node:timers/promises";
assert(demo);
const buyer = await actor("Buyer"),
  other = await actor("Nova");
const { seller, offer, args } = await list("Atlas", 7000, "10000000", "QA");
const offerId = offer.id;
const profile = await buyer("/route-profiles", {
  model: offer.model,
  objective: "MANUAL",
  offerId,
});
const { key } = await buyer("/keys", { profile: profile.id });
const stock = () =>
  db.one("select * from supply_pools where id=$1", offer.pool);
assert.equal((await stock()).held, "0");
await buyer("/admin/reconcile", undefined, 403);
await other(
  "/seller/offers/" + offerId,
  { status: "PAUSED" },
  404,
  {},
  "PATCH",
);
async function call(
  id: string,
  status: number,
  quote?: string,
  allocation?: string,
  text = "Hello",
) {
  const r = await fetch(base + "/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
      "Idempotency-Key": id,
      "X-API-Payment-Mode": allocation ? "allocation" : "x402",
      ...(allocation ? { "X-Allocation-ID": allocation } : {}),
      ...(quote
        ? { "X-Quote-ID": quote, "PAYMENT-SIGNATURE": "local:" + quote }
        : {}),
    },
    body: JSON.stringify({
      model: offer.model,
      messages: [{ role: "user", content: text }],
      max_tokens: 128,
    }),
  });
  const data: any = await r.json();
  assert.equal(r.status, status, data.error?.code);
  return data;
}
const idem = crypto.randomUUID();
const q = await call(idem, 402);
await seller(
  "/seller/offers/" + offerId,
  { multiplierBps: 8000 },
  200,
  {},
  "PATCH",
);
const result = await call(idem, 200, q.quoteId);
assert.equal(result.exchange.chargedAtomic, q.amount);
assert.deepEqual(await call(idem, 200, q.quoteId), result);
await call(idem, 409, q.quoteId, undefined, "changed");
const bulk = await buyer("/bulk/quotes", {
  offerId,
  quantityRefAtomic: "1000000",
});
const url = "/bulk/quotes/" + bulk.id;
await other(url, undefined, 403);
await call(crypto.randomUUID(), 409, undefined, bulk.id);
const t = await buyer(url + "/prepare", {});
await buyer(url + "/submit", t);
await buyer(url + "/submit", t);
let used = 0n;
for (let i = 0; i < 3; i++)
  used += BigInt(
    (await call(crypto.randomUUID(), 200, undefined, bulk.id)).exchange
      .actualRefAtomic,
  );
await db.rows(
  "update allocations set expires=now()-interval '1 second' where id=$1",
  bulk.id,
);
await call(crypto.randomUUID(), 409, undefined, bulk.id);
await wait(3200);
const [a] = await buyer("/allocations/" + bulk.id);
assert.equal(a.state, "REFUNDED");
assert.equal(a.payouts.length, 3);
assert.equal(BigInt(a.paid), (used * 8n) / 10n);
assert.equal(BigInt(a.refunds[0].amount) + BigInt(a.paid), 800000n);
assert.equal((await stock()).reserved, "0");
const second = await seller("/seller/offers", args);
const attempts = await Promise.allSettled(
  Array.from({ length: 50 }, (_, i) =>
    buyer("/bulk/quotes", {
      offerId: i % 2 ? offerId : second.id,
      quantityRefAtomic: "1000000",
    }),
  ),
);
assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 9);
assert.equal((await stock()).held, "9000000");
await db.rows(
  "update quotes set expires=now() where pool=$1 and state='HELD'",
  offer.pool,
);
await wait(2500);
assert.equal((await stock()).held, "0");
for (const o of [offer, second])
  await seller(
    "/seller/offers/" + o.id,
    { status: "ARCHIVED" },
    200,
    {},
    "PATCH",
  );
const { reconcile } = await import("../apps/api/accounting.ts");
const summary = await reconcile();
assert.equal(summary.pending, "0");
assert.equal(summary.treasury, "0");
assert.equal(summary.unbalanced, "0");
assert.equal(summary.stock_mismatches, "0");
console.log(
  "Local simulation passed. 50 concurrent holds, 9 accepted.",
  summary,
);
await pool.end();
