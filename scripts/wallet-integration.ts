import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, Networks, Transaction, WebAuth } from "@stellar/stellar-sdk";
const originList = ["http://localhost:3000", "http://127.0.0.1:3000"];
const key = Keypair.random(),
  wallet = key.publicKey();
function post(origin: string, step: string, xdr?: string) {
  return fetch(originList[1] + "/api/v1/auth/" + step, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ wallet, xdr }),
  });
}
for (const origin of originList)
  test("Stellar wallet login from " + origin, async () => {
    const r = await post(origin, "challenge");
    assert.equal(r.status, 200);
    const { xdr } = await r.json();
    const t = new Transaction(xdr, Networks.TESTNET);
    const domain = new URL(origin).hostname;
    WebAuth.readChallengeTx(xdr, t.source, Networks.TESTNET, domain, domain);
    t.sign(key);
    const signed = t.toXDR();
    const other = originList.find((a) => a !== origin)!;
    assert.equal((await post(other, "verify", signed)).status, 401);
    const verify = await post(origin, "verify", signed);
    assert.equal(verify.status, 200);
    const cookie = verify.headers.get("set-cookie")!.split(";")[0];
    const me = await fetch(origin + "/api/v1/me", { headers: { cookie } });
    assert.equal((await me.json()).wallet, wallet);
    assert.equal((await post(origin, "verify", signed)).status, 401);
    await fetch(origin + "/api/v1/auth/logout", {
      method: "POST",
      headers: { cookie, Origin: origin },
    });
  });
test("other origins remain blocked", async () => {
  for (const origin of [
    "http://localhost:3001",
    "http://127.0.0.1:4000",
    "https://example.org",
    "null",
  ]) {
    assert.equal((await post(origin, "challenge")).status, 403);
  }
});
