import { actor, base, controlledKey } from "./fixtures.ts";
import { weather } from "../packages/shared/service.ts";
import { createExchangeClient } from "../packages/x402-client/index.ts";
import assert from "node:assert/strict";
const seller = await actor("WeatherSeller"),
  buyer = await actor("WeatherBuyer");
const credential = await seller("/seller/credentials", {
  provider: "controlled-demo",
  attest: true,
  secret: controlledKey(),
});
const proof = await seller("/seller/credentials/" + credential.id + "/verify", {
  model: weather,
  consent: true,
});
assert.equal(proof.eligibility.bulk, false);
const expiresAt = new Date(Date.now() + 3600000);
const pool = await seller("/seller/pools", {
  credentialId: credential.id,
  capacity: "100000",
  expiresAt,
});
const listing = {
  poolId: pool.id,
  providerModelId: weather,
  label: "Weather sandbox",
  multiplierBps: 7000,
  allowPayPerUse: true,
  allowBulk: false,
  dailyCapRefAtomic: "100000",
  expiresAt,
};
await seller("/seller/offers", { ...listing, allowBulk: true }, 422);
await seller("/seller/offers", listing);
const { key } = await buyer("/keys", { scopes: { models: [weather] } });
const client = createExchangeClient({
  baseURL: base,
  apiKey: key,
  maxPaymentAtomic: "7000",
  budgetAtomic: "7000",
  local: true,
});
const result = await client.weather({ city: "Mumbai" });
assert.equal(result.result.celsius, 29);
assert.equal(result.exchange.chargedAtomic, "7000");
assert.equal(result.exchange.actualRefAtomic, "10000");
console.log("Controlled weather request, fixed-price debit and usage passed");
