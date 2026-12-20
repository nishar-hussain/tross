import {
  Address,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import { getUsdcAddress } from "@x402/stellar";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
if (existsSync(".env.testnet")) process.loadEnvFile(".env.testnet");
const admin = Keypair.fromSecret(process.env.ADMIN_SECRET!),
  server = new rpc.Server("https://soroban-testnet.stellar.org");
const networkPassphrase = Networks.TESTNET,
  asset = getUsdcAddress("stellar:testnet");
if ((await server.getNetwork()).passphrase !== networkPassphrase)
  throw Error("Wrong network");
async function send(
  operation: ReturnType<typeof Operation.uploadContractWasm>,
) {
  const raw = new TransactionBuilder(
    await server.getAccount(admin.publicKey()),
    { fee: "10000", networkPassphrase },
  )
    .addOperation(operation)
    .setTimeout(120)
    .build();
  const tx = await server.prepareTransaction(raw);
  tx.sign(admin);
  const sent = await server.sendTransaction(tx);
  console.log(sent.status, sent.hash);
  if (sent.status === "ERROR") throw Error("Submission rejected");
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const result = await server.getTransaction(sent.hash);
    if (result.status === "FAILED") throw Error("Deployment failed");
    if (result.status === "SUCCESS" && result.returnValue)
      return {
        value: scValToNative(result.returnValue),
        tx: sent.hash,
        ledger: result.ledger,
      };
  }
  throw Error("Pending confirmation");
}
const wasm = readFileSync(
  "contracts/listing_registry/target/wasm32v1-none/release/listing_registry.wasm",
);
const upload = await send(Operation.uploadContractWasm({ wasm }));
const registry = await send(
  Operation.createCustomContract({
    address: new Address(admin.publicKey()),
    wasmHash: upload.value,
    constructorArgs: [new Address(asset).toScVal()],
  }),
);
const record = {
  network: "stellar:testnet",
  asset,
  contract: registry.value,
  tx: registry.tx,
  ledger: registry.ledger,
};
console.log(record);
writeFileSync(
  "docs/listing-registry.json",
  JSON.stringify(record, null, 2) + "\n",
);
