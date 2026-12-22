// Run standalone on a disposable local simulator database with no API or worker.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import https from "node:https";
import dns from "node:dns/promises";
import { syncBuiltinESMExports } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import { actor, base } from "./fixtures.ts";
import { demo, env, db } from "../packages/database/index.ts";
import { speech } from "../packages/shared/service.ts";
import { createExchangeClient } from "../packages/x402-client/index.ts";
assert(
  demo && env.LISTING_FIXTURES === "true" && env.NODE_ENV !== "production",
);
assert.equal(Number(new URL(base).port), Number(env.API_PORT || 4000));
env.ELEVENLABS_ENABLED = "true";
const secret = randomUUID();
let calls = 0;
let plan = "free";
let metadata = 0;
const frame = Buffer.alloc(417);
frame.set([255, 251, 144, 0]);
const mp3 = Buffer.concat([frame, frame, frame]);
dns.resolve4 = (async (host: string) => {
  assert.equal(host, "api.elevenlabs.io");
  return ["1.1.1.1"];
}) as any;
https.request = ((opts: any, cb: any) => {
  assert.equal(opts.servername, "api.elevenlabs.io");
  assert.equal(opts.headers["xi-api-key"], secret);
  assert(!opts.headers.authorization);
  metadata++;
  const req = new EventEmitter();
  return Object.assign(req, {
    end(body?: string) {
      let payload: Buffer;
      if (opts.path === "/v1/user/subscription")
        payload = Buffer.from(
          JSON.stringify({
            tier: plan,
            next_character_count_reset_unix: 1800000000,
            privateBillingRecord: "excluded",
            status: "active",
            character_count: 100,
            character_limit: 20000,
          }),
        );
      else if (opts.path === "/v1/models")
        payload = Buffer.from(
          JSON.stringify([
            { model_id: "eleven_multilingual_v2", can_do_text_to_speech: true },
          ]),
        );
      else {
        assert.equal(
          opts.path,
          "/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb?output_format=mp3_44100_128",
        );
        assert.equal(JSON.parse(body!).model_id, "eleven_multilingual_v2");
        calls++;
        payload =
          JSON.parse(body!).text === "Broken" ? Buffer.from("bad") : mp3;
      }
      cb(
        Object.assign(Readable.from([payload]), {
          statusCode: 200,
          headers: { "content-type": body ? "audio/mpeg" : "application/json" },
        }),
      );
    },
  });
}) as any;
syncBuiltinESMExports();
await import("../apps/api/main.ts");
const { processProbe } = await import("../apps/api/verification.ts");
const admin = await actor("SpeechAdmin"),
  seller = await actor(
    process.env.SPEECH_TEST_PLAN === "starter"
      ? "SpeechPaidSeller"
      : "SpeechFreeSeller",
  ),
  buyer = await actor("SpeechBuyer");
env.ADMIN_ADDRESS = (await admin("/me")).wallet;
const creditsPath = "/seller/credentials/credits";
const free = await seller(creditsPath, { secret });
assert.equal(free.total, 20000);
assert.equal(free.used, 100);
assert.equal(free.remaining, 19900);
assert.equal(free.resetAt, new Date(1800000000000).toISOString());
assert.equal(free.restriction, null);
assert.equal(metadata, 1);
assert.equal(calls, 0);
assert(
  !JSON.stringify(free).includes(secret) && !("privateBillingRecord" in free),
);

plan = "starter";
const paid = await seller(creditsPath, { secret });
assert.equal(paid.restriction, null);
plan = process.env.SPEECH_TEST_PLAN === "starter" ? "starter" : "free";
const c = await seller("/seller/credentials", {
  attest: true,
  secret,
  provider: "elevenlabs",
});
assert.equal(c.remainingCharacters, 19900);
assert.equal(
  (await seller(creditsPath, { credential: c.id })).remaining,
  19900,
);
await buyer(creditsPath, { credential: c.id }, 404);
assert.equal(calls, 0);
async function probe() {
  const job = await seller(
    "/seller/credentials/" + c.id + "/verify",
    {
      model: speech,
      consent: true,
      expectedCredentialRevision: c.revision,
      async: true,
      budget: "10000",
    },
    202,
  );
  await processProbe(job.run_id);
  return seller("/" + job.poll);
}
const initial = await probe();
assert.equal(initial.status, "VERIFIED", initial.reason);
assert(!initial.eligibility.x402);
const expiresAt = new Date(Date.now() + 3600000);
const path = "/admin/verification/" + c.id + "/review";
const review = {
  tier: plan,
  model: speech,
  revision: c.revision,
  control: "Testing",
  evidence: "Fixture",
  fundingException: true,
  decision: "APPROVED",
  expires: expiresAt,
};
await seller(path, review, 403);
await admin(path, { ...review, tier: "wrong" }, 409);
await admin(path, review);
await wait(10100);
const proof = await probe();
assert(proof.eligibility.x402 && !proof.eligibility.bulk);
const pool = await seller("/seller/pools", {
  credentialId: c.id,
  capacity: "1000000",
  expiresAt,
});
const offer = {
  poolId: pool.id,
  providerModelId: speech,
  label: "Speech QA",
  multiplierBps: 7000,
  allowPayPerUse: true,
  allowBulk: false,
  dailyCapRefAtomic: "1000000",
  expiresAt,
};
await seller("/seller/offers", { ...offer, allowBulk: true }, 422);
const listed = await seller("/seller/offers", offer);
const { key } = await buyer("/keys", {
  scopes: { models: [speech], mode: "x402" },
});
const client = createExchangeClient({
  baseURL: base,
  apiKey: key,
  maxPaymentAtomic: "10000",
  budgetAtomic: "20000",
  local: true,
});
await assert.rejects(
  client.chat({
    model: speech,
    messages: [{ role: "user", content: "Wrong endpoint" }],
    max_tokens: 1,
  }),
  /INVALID OPERATION/,
);
assert.equal(calls, 2);
const idem = randomUUID();
const result = await client.speech({ input: "Hello Tross" }, idem);
assert.equal(result.exchange.offerId, listed.id);
assert.equal(result.audio, mp3.toString("base64"));
assert.equal(result.exchange.chargedAtomic, "6160");
assert.equal(result.usage.characters, 11);
await client.speech({ input: "Hello Tross" }, idem);
assert.equal(calls, 3);
await assert.rejects(client.speech({ input: "Broken" }), /UPSTREAM UNKNOWN/);
assert.equal(calls, 4);
const job = await db.one(
  "select count(*) n from outbox_jobs j join quotes q on q.id=j.quote where q.offer=$1 and j.kind='REFUND'",
  listed.id,
);
assert.equal(job.n, "1");
console.log(
  "Speech verification, permission, listing, audio, pricing, replay and failed audio refund queue passed",
);
process.exit(0);
