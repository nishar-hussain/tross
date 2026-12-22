// Dedicated Testnet accounts only. Run once per acceptance attempt.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import {
  StrKey,
  Keypair,
  Networks,
  WebAuth,
  Transaction,
  TransactionBuilder,
  Address,
  Contract,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import { getUsdcAddress, createEd25519Signer } from "@x402/stellar";
import { createExchangeClient } from "../packages/x402-client/index.ts";
import { controlledKey } from "./fixtures.ts";
const base = "http://localhost:3000",
  network = "stellar:testnet",
  pass = Networks.TESTNET;
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const key = (name: string) =>
  Keypair.fromSecret(process.env[name + "_SECRET"]!);
const buyer = key("AGENT"),
  seller = key("SELLER"),
  recipient = key("TREASURY").publicKey();
const asset = getUsdcAddress(network);
assert.equal((await server.getNetwork()).passphrase, pass);
const registry = JSON.parse(
  readFileSync(
    new URL("../docs/listing-registry.json", import.meta.url),
    "utf8",
  ),
);
assert.equal(registry.asset, asset);
assert.equal(registry.network, network);
async function verifyTransfers(
  kind: "payouts" | "refunds",
  hashes: string[],
  amount: bigint,
) {
  assert(amount > 0n && amount <= 10000n);
  assert.equal(new Set(hashes).size, 2);
  for (const [index, hash] of hashes.entries()) {
    const result = await server.getTransaction(hash);
    assert(result.status === "SUCCESS");
    const events = result.events.contractEventsXdr
      .flat()
      .filter(
        (e) =>
          e.contractId &&
          StrKey.encodeContract(Buffer.from(e.contractId.value)) === asset &&
          scValToNative(e.body.v0.topics[0]) === "transfer",
      );
    assert.equal(events.length, 1);
    const { topics, data } = events[0].body.v0;
    const value = scValToNative(data);
    assert.equal(BigInt(value?.amount ?? value), amount);
    assert.equal(
      scValToNative(topics[1]),
      index ? recipient : buyer.publicKey(),
    );
    assert.equal(
      scValToNative(topics[2]),
      index ? (kind === "refunds" ? buyer : seller).publicKey() : recipient,
    );
    console.log(kind, hash, String(amount), "atomic USDC");
  }
}
if (process.argv[2] === "--verify") {
  const hashes = process.argv.slice(3);
  assert.equal(new Set(hashes).size, 4);
  assert.equal(hashes.length, 4);
  await verifyTransfers("payouts", hashes.slice(0, 2), 959n);
  await verifyTransfers("refunds", hashes.slice(2), 959n);
  process.exit(0);
}
assert.equal(
  process.argv.length,
  2,
  "Unexpected arguments. No payments attempted.",
);
const balance = await server.simulateTransaction(
  new TransactionBuilder(await server.getAccount(buyer.publicKey()), {
    fee: "10000",
    networkPassphrase: pass,
  })
    .addOperation(
      new Contract(asset).call(
        "balance",
        new Address(buyer.publicKey()).toScVal(),
      ),
    )
    .setTimeout(60)
    .build(),
);
assert(rpc.Api.isSimulationSuccess(balance) && balance.result);
const available = BigInt(scValToNative(balance.result.retval));
console.log(
  "Stellar Testnet",
  buyer.publicKey(),
  "USDC atomic balance",
  String(available),
  "ledger",
  balance.latestLedger,
);
if (available < 20000n)
  throw Error(
    "Testnet balance below the 0.002 USDC acceptance budget. No signing attempted.",
  );
const settings = await (await fetch(base + "/api/v1/providers")).json();
assert(
  settings.listingRegistry === registry.contract &&
    settings.simulation === false &&
    settings.treasury === recipient &&
    settings.settlementAsset === asset,
);
async function login(k: Keypair) {
  const wallet = k.publicKey();
  let cookie = "";
  async function api(path: string, body?: any, method = body ? "POST" : "GET") {
    const r = await fetch(base + "/api/v1/" + path, {
      method,
      redirect: "error",
      headers: {
        cookie,
        "Content-Type": "application/json",
        "X-Orbit": "1",
        "Idempotency-Key": randomUUID(),
      },
      body: JSON.stringify(body),
    });
    const result = await r.json();
    if (!r.ok) throw Error(path + " " + result.error?.code);
    if (path === "auth/verify")
      cookie = r.headers.get("set-cookie")!.split(";")[0];
    return result;
  }
  const { xdr } = await api("auth/challenge", { wallet });
  const tx = new Transaction(xdr, pass);
  WebAuth.readChallengeTx(
    xdr,
    key("AUTH").publicKey(),
    pass,
    "localhost",
    "localhost",
  );
  tx.sign(k);
  await api("auth/verify", { wallet, xdr: tx.toXDR() });
  return api;
}
const sell = await login(seller),
  buy = await login(buyer);
const model = "demo-chat-v1";
const secret = controlledKey();
const c = await sell("seller/credentials", {
  provider: "controlled-demo",
  attest: true,
  secret,
});
const job = await sell("seller/credentials/" + c.id + "/verify", {
  model,
  budget: "100000",
  expectedCredentialRevision: c.revision,
  consent: true,
  async: true,
});
let result;
for (let i = 0; i < 30; i++) {
  result = await sell(job.poll);
  if (result.status === "VERIFIED" || result.status === "FAILED") break;
  await wait(1000);
}
assert(result.eligibility.x402);
const expiresAt = new Date(Date.now() + 3600000);
const pool = await sell("seller/pools", {
  credentialId: c.id,
  capacity: "1000000",
  expiresAt,
});
const offer = await sell("seller/offers", {
  poolId: pool.id,
  providerModelId: model,
  label: "Trust acceptance sandbox",
  multiplierBps: 7000,
  allowPayPerUse: true,
  allowBulk: false,
  dailyCapRefAtomic: "1000000",
  expiresAt,
});
const path = "seller/offers/" + offer.id;
assert.equal(offer.status, "DRAFT");
const tx = new Transaction((await sell(path + "/prepare", {})).xdr, pass);
const op = tx.operations[0];
assert(
  tx.source === seller.publicKey() &&
    tx.operations.length === 1 &&
    op.type === "invokeHostFunction" &&
    BigInt(tx.fee) < 200000000n,
);
assert(op.func.type === "hostFunctionTypeInvokeContract");
const call = op.func.invokeContract;
assert.equal(
  Address.fromScAddress(call.contractAddress).toString(),
  settings.listingRegistry,
);
assert.equal(call.functionName.toString(), "publish");
assert.equal(scValToNative(call.args[0]), offer.id);
const terms = scValToNative(call.args[1]);
assert.equal(terms.seller, seller.publicKey());
assert.equal(terms.asset, asset);
assert.equal(terms.model, model);
assert.equal(Number(terms.bps), 7000);
assert.equal(Number(terms.expires), Math.floor(+expiresAt / 1000));
tx.sign(seller);
const listed = await sell(path + "/submit", { xdr: tx.toXDR() });
assert.equal(listed.status, "ACTIVE");
console.log("Listing", listed.listing_tx, "fee ceiling", tx.fee);
const access = await buy("keys", {
  scopes: { models: [model], mode: "x402", maxTotalAtomic: "10000" },
  expires: new Date(Date.now() + 3600000),
});
const client = createExchangeClient({
  apiKey: access.key,
  baseURL: base,
  signer: createEd25519Signer(buyer.secret(), network),
  recipient,
  maxPaymentAtomic: "10000",
  budgetAtomic: "20000",
});
const body = {
  model,
  messages: [{ role: "user", content: "Hello Tross" }],
  max_tokens: 16,
  routing: { objective: "MANUAL", offerId: offer.id },
};
const file = ".local/controlled.json";
function fail(value: number) {
  const config = JSON.parse(readFileSync(file, "utf8"));
  config.accounts.find((a: any) => a.secret === secret).failure = value;
  writeFileSync(file, JSON.stringify(config), { mode: 0o600 });
}
async function receipt(kind: "payouts" | "refunds") {
  for (let i = 0; i < 50; i++) {
    const rows = await buy("requests");
    const row = rows.find((r: any) => r.key === access.id && r[kind]?.[0]?.tx);
    if (row) {
      assert(
        row.tx &&
          row[kind].length === 1 &&
          row[kind][0].amount.toString() === row.amount.toString(),
      );
      assert(!row[kind === "refunds" ? "payouts" : "refunds"]?.length);
      await verifyTransfers(
        kind,
        [row.tx, row[kind][0].tx],
        BigInt(row.amount),
      );
      return;
    }
    await wait(2000);
  }
  throw Error("Check pending " + kind + " before any further attempt");
}
try {
  const ok = await client.chat(body);
  assert(
    ok.exchange?.transactionHash &&
      ok.choices[0].message.content === "Controlled sandbox response",
  );
  await receipt("payouts");
  fail(402);
  await assert.rejects(client.chat(body), /PROVIDER UNAVAILABLE/);
  await receipt("refunds");
} finally {
  fail(0);
  await Promise.all([
    sell(path + "/close", {}),
    buy("keys/" + access.id, undefined, "DELETE"),
  ]);
}
