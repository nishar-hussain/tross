import assert from "node:assert/strict";
import { actor, base, list } from "./fixtures.ts";
import { Keypair, Networks, Transaction } from "@stellar/stellar-sdk";
import { db, pool, demo } from "../packages/database/index.ts";
import { createExchangeClient } from "../packages/x402-client/index.ts";
assert(demo);
const user = Keypair.random(),
  wallet = user.publicKey();
const auth = (path: string, xdr?: string) =>
  fetch(base + "/api/v1/auth/" + path, {
    method: "POST",
    headers: { "X-Orbit": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ wallet, xdr }),
  });
async function challenge(network: string) {
  const r = await auth("challenge");
  const t = new Transaction((await r.json()).xdr, network);
  t.sign(user);
  return t.toXDR();
}
assert.notEqual((await auth("local")).status, 200);
const first = await challenge(Networks.TESTNET);
assert.equal((await auth("verify", first)).status, 200);
assert.notEqual((await auth("verify", first)).status, 200);
assert.notEqual(
  (await auth("verify", await challenge(Networks.PUBLIC))).status,
  200,
);
const old = await challenge(Networks.TESTNET);
await db.rows(
  "update auth_challenges set expires=now()-interval '1 minute' where wallet=$1",
  wallet,
);
assert.notEqual((await auth("verify", old)).status, 200);
const { seller, offer } = await list("SecuritySeller", 7000);
const buyer = await actor("Buyer");
const { key, id } = await buyer("/keys", {
  scopes: { models: ["demo-chat-v1"] },
});
const body = {
  model: "demo-chat-v1",
  messages: [{ role: "user", content: "private-canary" }],
  max_tokens: 4,
};
const client = (max: string) =>
  createExchangeClient({
    apiKey: key,
    baseURL: base,
    budgetAtomic: max,
    maxPaymentAtomic: max,
    local: true,
  });
await assert.rejects(client("1").chat(body), /limit/);
const r = await client("5000").chat(body);
assert.equal(r.exchange.paymentState, "SIMULATED");
assert(!JSON.stringify(await buyer("/requests")).includes("private-canary"));
assert(!JSON.stringify(await buyer("/keys")).includes(key));
await buyer("/keys/" + id, {}, 200, {}, "DELETE");
await assert.rejects(client("5000").chat(body), /INVALID KEY/);
console.log(
  "SEP-10 replay, network, expiry, client budget, secret redaction and key revocation passed",
);
await seller("/seller/offers/" + offer.id + "/close", {});
await pool.end();
