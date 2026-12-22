import { actor, list, base } from "./fixtures.ts";
import { demo, db, pool } from "../packages/database/index.ts";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
assert(demo);
const buyer = await actor("Buyer");
const { offer, seller } = await list(
  "AmbiguitySeller",
  500,
  "1000000",
  "QA unknown",
);
const { key } = await buyer("/keys", {});
const id = crypto.randomUUID();
async function request(q?: string) {
  return fetch(base + "/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
      "Idempotency-Key": id,
      "X-API-Payment-Mode": "x402",
      ...(q ? { "X-Quote-ID": q, "PAYMENT-SIGNATURE": "local:" + q } : {}),
    },
    body: JSON.stringify({
      model: "demo-chat-v1",
      messages: [{ role: "user", content: "ambiguous test" }],
      max_tokens: 16,
      routing: { objective: "MANUAL", offerId: offer.id },
    }),
  });
}
const challenge = await request();
assert.equal(challenge.status, 402);
const { quoteId } = await challenge.json();
// Force an unclassified adapter error on this test credential.
await db.rows(
  "update credentials set identity='fault-'||id::text where id=(select credential from supply_pools where id=$1)",
  offer.pool,
);
await db.rows(
  "update credentials set secret='unreadable' where id=(select credential from supply_pools where id=$1)",
  offer.pool,
);
assert.equal((await request(quoteId)).status, 504);
assert.equal((await request(quoteId)).status, 409);
await wait(1800);
const r = await db.one("select * from api_requests where quote=$1", quoteId);
assert.equal(r.state, "UNKNOWN");
assert.equal(r.payment, "REFUNDED");
assert.equal(
  (
    await db.one(
      "select count(*) n from request_attempts where request=$1",
      r.id,
    )
  ).n,
  "1",
);
assert.equal(
  (await db.one("select state from inventory_holds where id=$1", quoteId))
    .state,
  "HELD",
);
const admin = await actor("Admin");
const { admin: canResolve } = await admin("/me");
if (canResolve) {
  await admin("/admin/requests/" + r.id + "/resolve", {
    evidence: "CONFIRMED_NO_USAGE",
  });
  assert.equal(
    (await db.one("select state from inventory_holds where id=$1", quoteId))
      .state,
    "DONE",
  );
} else {
  await admin(
    "/admin/requests/" + r.id + "/resolve",
    { evidence: "CONFIRMED_NO_USAGE" },
    403,
  );
}
await seller(
  "/seller/offers/" + offer.id,
  { status: "ARCHIVED" },
  200,
  {},
  "PATCH",
);
console.log(
  "Unclassified vault failure is held for review, refund confirmed, no redispatch",
);
await pool.end();
