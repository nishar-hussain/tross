import assert from "node:assert/strict";
import { actor, controlledKey, list, base } from "./fixtures.ts";
import { db, pool, demo } from "../packages/database/index.ts";
assert(demo);
const seller = await actor("Atlas"),
  other = await actor("Nova");
const create = (secret: string) => ({
  provider: "controlled-demo",
  attest: true,
  secret,
});
const path = "/seller/credentials";
await seller(path, create(crypto.randomUUID()), 503);
await seller(
  path,
  { ...create(crypto.randomUUID()), url: "http://localhost" },
  422,
);
for (const model of ["absent", "demo-free"]) {
  const secret = controlledKey();
  const key = await seller(path, create(secret));
  assert(!JSON.stringify(key).includes(secret));
  await other(path, create(secret), 409);
  await seller(path + "/" + key.id + "/verify", { model, consent: true }, 422);
  await seller(
    "/seller/pools",
    {
      credentialId: key.id,
      capacity: "1000000000",
      expiresAt: new Date(Date.now() + 3600000),
    },
    422,
  );
}
const { offer, args } = await list("Atlas", 6000, "1000000", "Verification");
await seller("/seller/offers", { ...args, inputRate: "1" }, 422);
await seller("/seller/offers", { ...args, providerModelId: "demo-free" }, 422);
await seller("/seller/offers", { ...args, multiplierBps: 7500 }, 409);
const buyer = await actor("Buyer");
const { key } = await buyer("/keys", { scopes: { budgetAtomic: "5000" } });
const send = async (id: string, quote?: string) =>
  fetch(base + "/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      "X-API-Payment-Mode": "x402",
      "Idempotency-Key": id,
      ...(quote
        ? { "X-Quote-ID": quote, "PAYMENT-SIGNATURE": "local:" + quote }
        : {}),
    },
    body: JSON.stringify({
      model: offer.model,
      messages: [{ role: "user", content: "Hello" }],
      max_tokens: 256,
      routing: { objective: "MANUAL", offerId: offer.id },
    }),
  });
const id = crypto.randomUUID(),
  r = await send(id);
assert.equal(r.status, 402);
const { quoteId } = await r.json();
assert.equal((await send(crypto.randomUUID())).status, 429);
const results = await Promise.all([send(id, quoteId), send(id, quoteId)]);
assert(results.some((r) => r.status === 200));
assert.equal(
  (
    await db.one(
      "select count(*) n from request_attempts a join api_requests r on a.request=r.id where r.quote=$1",
      quoteId,
    )
  ).n,
  "1",
);
await db.rows(
  "update verification_evidence set expires=now() where run in(select r.id from verification_runs r join supply_pools p on p.credential=r.credential where p.id=$1)",
  offer.pool,
);
assert.equal((await send(crypto.randomUUID())).status, 503);
const credential = (await seller("/seller/pools")).find(
  (p: any) => p.id === offer.pool,
).credential;
await seller(path + "/" + credential, create(controlledKey()));
await seller(
  "/seller/offers/" + offer.id,
  { status: "ACTIVE" },
  422,
  {},
  "PATCH",
);
await seller(path + "/" + credential + "/verify", {
  model: offer.model,
  consent: true,
});
await seller(
  "/seller/offers/" + offer.id,
  { status: "ACTIVE" },
  200,
  {},
  "PATCH",
);
await seller("/seller/offers/" + offer.id + "/close", {});
await pool.end();
console.log(
  "Verification, stale evidence, budget and concurrent dispatch checks passed",
);
