import {
  existsSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
} from "node:fs";
import {
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  Address,
  rpc,
  scValToNative,
  Asset,
} from "@stellar/stellar-sdk";
import { getUsdcAddress } from "@x402/stellar";
const file = ".env.testnet";
if (!existsSync(file))
  writeFileSync(
    file,
    ["ADMIN", "OPERATOR", "TREASURY", "FACILITATOR", "AUTH", "AGENT", "SELLER"]
      .map((n) => n + "_SECRET=" + Keypair.random().secret())
      .join("\n") + "\n",
    { mode: 0o600, flag: "wx" },
  );
process.loadEnvFile(file);
const key = (name: string) =>
    Keypair.fromSecret(process.env[name + "_SECRET"]!),
  server = new rpc.Server("https://soroban-testnet.stellar.org"),
  networkPassphrase = Networks.TESTNET;
const usdc = new Asset(
  "USDC",
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
);
const token = usdc.contractId(networkPassphrase);
if (
  token !== getUsdcAddress("stellar:testnet") ||
  (await server.getNetwork()).passphrase !== networkPassphrase
)
  throw Error("network");
async function send(k: Keypair, op: any, soroban = true) {
  const raw = new TransactionBuilder(await server.getAccount(k.publicKey()), {
    fee: "10000",
    networkPassphrase,
  })
    .addOperation(op)
    .setTimeout(120)
    .build();
  const tx = soroban ? await server.prepareTransaction(raw) : raw;
  tx.sign(k);
  const { hash, status } = await server.sendTransaction(tx);
  console.log(hash, status);
  if (status === "ERROR") throw Error("send failed");
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const r = await server.getTransaction(hash);
    if (r.status === "FAILED") throw Error("failed");
    if (r.status === "SUCCESS")
      return r.returnValue && scValToNative(r.returnValue);
  }
  throw Error("unconfirmed");
}
for (const n of [
  "ADMIN",
  "OPERATOR",
  "TREASURY",
  "FACILITATOR",
  "SELLER",
  "AGENT",
]) {
  const k = key(n),
    address = k.publicKey();
  console.log(n, address);
  try {
    await server.getAccount(address);
  } catch {
    await server.requestAirdrop(address);
  }
  if (["TREASURY", "SELLER", "AGENT"].includes(n)) {
    const data: any = await (
      await fetch("https://horizon-testnet.stellar.org/accounts/" + address)
    ).json();
    if (
      !data.balances.some(
        (b: any) =>
          b.asset_issuer === usdc.getIssuer() && b.asset_code === "USDC",
      )
    )
      await send(k, Operation.changeTrust({ asset: usdc }), false);
  }
}
if (!process.env.CAPACITY_ESCROW_CONTRACT_ID) {
  const admin = key("ADMIN"),
    wasm = readFileSync(
      "contracts/capacity_escrow/target/wasm32v1-none/release/capacity_escrow.wasm",
    );
  const wasmHash = await send(admin, Operation.uploadContractWasm({ wasm }));
  const id = await send(
    admin,
    Operation.createCustomContract({
      address: new Address(admin.publicKey()),
      wasmHash,
      constructorArgs: [
        admin.publicKey(),
        key("OPERATOR").publicKey(),
        token,
        key("TREASURY").publicKey(),
      ].map((a) => new Address(a).toScVal()),
    }),
  );
  console.log("Escrow", id);
  appendFileSync(file, "CAPACITY_ESCROW_CONTRACT_ID=" + id + "\n");
}
