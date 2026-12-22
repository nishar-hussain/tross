import assert from "node:assert/strict";
export const base = "http://127.0.0.1:" + Number(process.env.API_PORT || 4000);
import { Keypair, Networks, Transaction, WebAuth } from "@stellar/stellar-sdk";
import { mkdirSync, existsSync, writeFileSync, readFileSync } from "node:fs";

// Test wallets use the same SEP-10 verification path as browser wallets.
export async function signedSession(name: string) {
  assert(
    (await (await fetch(base + "/health/ready")).json()).simulation,
    "Sandbox only",
  );
  assert.match(name, /^[A-Za-z]+$/);
  mkdirSync(".local/wallets", { recursive: true, mode: 0o700 });
  const path = ".local/wallets/" + name;
  if (!existsSync(path))
    writeFileSync(path, Keypair.random().secret(), { flag: "wx", mode: 0o600 });
  const key = Keypair.fromSecret(readFileSync(path, "utf8")),
    wallet = key.publicKey();
  const auth = (action: string, xdr?: string) =>
    fetch(base + "/api/v1/auth/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Orbit": "1" },
      body: JSON.stringify({ wallet, xdr }),
    });
  const challenge = await auth("challenge");
  assert.equal(challenge.status, 200);
  const { xdr } = await challenge.json();
  const tx = new Transaction(xdr, Networks.TESTNET);
  WebAuth.readChallengeTx(
    xdr,
    tx.source,
    Networks.TESTNET,
    "localhost",
    "localhost",
  );
  tx.sign(key);
  const r = await auth("verify", tx.toXDR());
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie")!.split(";")[0];
}
export async function actor(name: string) {
  const cookie = await signedSession(name);
  return async (
    path: string,
    body?: any,
    expected = 200,
    headers: any = {},
    method = body ? "POST" : "GET",
  ) => {
    const r = await fetch(base + "/api/v1" + path, {
      headers: {
        cookie,
        "Content-Type": "application/json",
        "X-Orbit": "1",
        "Idempotency-Key": crypto.randomUUID(),
        ...headers,
      },
      body: JSON.stringify(body),
      method,
    });
    const data: any = await r.json();
    assert.equal(r.status, expected, path + " " + data.error?.code);
    return data;
  };
}
export function controlledKey() {
  const path = ".local/controlled.json",
    config = JSON.parse(readFileSync(path, "utf8"));
  const secret = crypto.randomUUID();
  config.accounts.push({
    id: crypto.randomUUID(),
    secret,
    limit: "100000000",
    fixture: true,
  });
  writeFileSync(path, JSON.stringify(config), { mode: 0o600 });
  return secret;
}
export async function list(
  name: string,
  bps: number,
  quantity = "50000000",
  label = name,
) {
  const seller = await actor(name),
    expiresAt = new Date(Date.now() + 7 * 86400000);
  const c = await seller("/seller/credentials", {
    provider: "controlled-demo",
    attest: true,
    secret: controlledKey(),
  });
  await seller("/seller/credentials/" + c.id + "/verify", {
    model: "demo-chat-v1",
    consent: true,
  });
  const pool = await seller("/seller/pools", {
    credentialId: c.id,
    capacity: quantity,
    expiresAt,
  });
  const args = {
    poolId: pool.id,
    providerModelId: "demo-chat-v1",
    label,
    multiplierBps: bps,
    allowPayPerUse: true,
    allowBulk: true,
    dailyCapRefAtomic: quantity,
    expiresAt,
  };
  const offer = await seller("/seller/offers", args);
  return { seller, offer, args };
}
