import assert from "node:assert/strict";
import { actor, base, list } from "./fixtures.ts";
import { db, pool, demo } from "../packages/database/index.ts";
import { setTimeout as wait } from "node:timers/promises";
assert(demo);
const buyer = await actor("Buyer");
const { key } = await buyer("/keys", {});
const tests: any[] = [];
for (const name of ["Atlas", "Nova"]) {
  const { offer, seller } = await list(
    name,
    600,
    "1000000",
    "Recovery " + name,
  );
  tests.push({ offer, seller });
}
async function request(
  id: string,
  quote?: string,
  payer?: string,
  manual = false,
) {
  const r = await fetch(base + "/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
      "Idempotency-Key": id,
      "X-API-Payment-Mode": "x402",
      ...(payer ? { "X-Payer": payer } : {}),
      ...(quote
        ? { "X-Quote-ID": quote, "PAYMENT-SIGNATURE": "local:" + quote }
        : {}),
    },
    body: JSON.stringify({
      model: "demo-chat-v1",
      messages: [{ role: "user", content: "recovery test" }],
      max_tokens: 128,
      routing: manual
        ? { objective: "MANUAL", offerId: tests[1].offer.id }
        : { objective: "PRICE" },
    }),
  });
  return { status: r.status, data: await r.json() };
}
assert.equal(
  (await request(crypto.randomUUID(), undefined, "unverified")).status,
  403,
);
const first = crypto.randomUUID(),
  q = await request(first);
assert.equal(q.status, 402);
const exhaust = (pool: string) =>
  db.rows(
    "update credentials set quota=0 where id=(select credential from supply_pools where id=$1)",
    pool,
  );
await exhaust(tests[0].offer.pool);
const result = await request(first, q.data.quoteId);
assert.equal(result.status, 200);
assert.equal(result.data.exchange.attempts, 2);
assert.equal(result.data.exchange.offerId, tests[1].offer.id);
const second = crypto.randomUUID(),
  failed = await request(second, undefined, undefined, true);
await exhaust(tests[1].offer.pool);
assert.equal(
  (await request(second, failed.data.quoteId, undefined, true)).status,
  503,
);
await wait(2000);
assert.equal(
  (
    await db.one(
      "select amount from refunds where quote=$1",
      failed.data.quoteId,
    )
  ).amount,
  failed.data.amount,
);
const pending = await buyer("/bulk/quotes", {
  offerId: (await buyer("/market/offers")).offers.find(
    (o: any) => o.label === "Atlas",
  ).id,
  quantityRefAtomic: "100000",
});
await db.rows(
  "update quotes set state='PAYMENT_PENDING',expires=now() where id=$1",
  pending.id,
);
await wait(1700);
assert.equal(
  (await db.one("select state from inventory_holds where id=$1", pending.id))
    .state,
  "HELD",
);
await db.rows("update quotes set state='HELD' where id=$1", pending.id);
for (const t of tests)
  await t.seller(
    "/seller/offers/" + t.offer.id,
    { status: "ARCHIVED" },
    200,
    {},
    "PATCH",
  );
await pool.end();
console.log(
  "Payer scope, equal-cost fallback, full refund and unknown payment hold passed",
);
