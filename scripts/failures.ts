import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { actor, base, list } from "./fixtures.ts";
import { db, pool, demo } from "../packages/database/index.ts";
import { setTimeout as wait } from "node:timers/promises";
assert(demo);
const buyer = await actor("Buyer");
const { key } = await buyer("/keys", {});
const tests: any[] = [];
for (const name of ["FailuresSeller", "Nova"]) {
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
const file = ".local/controlled.json";
const original = readFileSync(file, "utf8");
try {
  const config = JSON.parse(original);
  for (const a of config.accounts.slice(-2)) a.failure = 402;
  writeFileSync(file, JSON.stringify(config));
  const result = await request(first, q.data.quoteId);
  assert.equal(result.status, 503);
  assert.equal(result.data.error.code, "PROVIDER_UNAVAILABLE");
} finally {
  writeFileSync(file, original);
}
await wait(2100);
assert.equal(
  (await db.one("select amount from refunds where quote=$1", q.data.quoteId))
    .amount,
  q.data.amount,
);
assert.equal(
  (
    await db.one(
      "select count(*) n from request_attempts a join api_requests r on r.id=a.request where r.quote=$1",
      q.data.quoteId,
    )
  ).n,
  "1",
);
assert.equal(
  await db.one("select id from payouts where quote=$1", q.data.quoteId),
  undefined,
);
const pending = await buyer("/bulk/quotes", {
  offerId: (await buyer("/market/offers")).offers.find((o: any) =>
    tests.some((t) => t.offer.id === o.id),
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
  "Payer scope, no paid fallback, full refund and unknown payment hold passed",
);
