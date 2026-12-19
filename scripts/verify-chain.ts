import {
  Keypair,
  Networks,
  rpc,
  scValToNative,
  TransactionBuilder,
  Contract,
} from "@stellar/stellar-sdk";
import { getUsdcAddress } from "@x402/stellar";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
if (existsSync(".env.testnet")) process.loadEnvFile(".env.testnet");
const env = process.env,
  server = new rpc.Server("https://soroban-testnet.stellar.org");
const networkPassphrase = Networks.TESTNET;
assert.equal((await server.getNetwork()).passphrase, networkPassphrase);
const address = (name: string) =>
  Keypair.fromSecret(env[name + "_SECRET"]!).publicKey();
const id = env.CAPACITY_ESCROW_CONTRACT_ID!;
const t = new TransactionBuilder(await server.getAccount(address("OPERATOR")), {
  fee: "10000",
  networkPassphrase,
})
  .addOperation(new Contract(id).call("settings"))
  .setTimeout(90)
  .build();
const r = await server.simulateTransaction(t);
assert(rpc.Api.isSimulationSuccess(r) && r.result);
const cfg = scValToNative(r.result.retval);
assert.equal(cfg.admin, address("ADMIN"));
assert.equal(cfg.operator, address("OPERATOR"));
assert.equal(cfg.recipient, address("TREASURY"));
assert.equal(cfg.token, getUsdcAddress("stellar:testnet"));
assert(!cfg.paused);
console.log(
  JSON.stringify(
    { id, network: "stellar:testnet", settings: cfg, ledger: r.latestLedger },
    null,
    2,
  ),
);
