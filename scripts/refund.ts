import {
  Contract,
  Networks,
  rpc,
  TransactionBuilder,
  Keypair,
  nativeToScVal,
} from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const { ALLOCATION_ID, CAPACITY_ESCROW_CONTRACT_ID, AGENT_SECRET } =
  process.env;
assert(ALLOCATION_ID && CAPACITY_ESCROW_CONTRACT_ID && AGENT_SECRET);
const buyer = Keypair.fromSecret(AGENT_SECRET),
  networkPassphrase = Networks.TESTNET;
const rpcServer = new rpc.Server("https://soroban-testnet.stellar.org");
assert.equal((await rpcServer.getNetwork()).passphrase, networkPassphrase);
const contract = new Contract(CAPACITY_ESCROW_CONTRACT_ID);
const arg = nativeToScVal(createHash("sha256").update(ALLOCATION_ID).digest());
const raw = new TransactionBuilder(
  await rpcServer.getAccount(buyer.publicKey()),
  { networkPassphrase, fee: "10000" },
)
  .addOperation(contract.call("refund_expired", arg))
  .setTimeout(120)
  .build();
const tx = await rpcServer.prepareTransaction(raw);
tx.sign(buyer);
const { hash, status } = await rpcServer.sendTransaction(tx);
console.log("Submission", status, hash);
for (let i = 0; i < 30; i++) {
  const result = await rpcServer.getTransaction(hash);
  if (result.status === "SUCCESS") {
    console.log("Confirmed", result.ledger);
    break;
  }
  assert(result.status !== "FAILED" && i < 29, "Check RPC before retrying");
  await new Promise((r) => setTimeout(r, 2000));
}
