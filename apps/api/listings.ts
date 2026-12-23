import {
  Address,
  Contract,
  Keypair,
  Transaction,
  TransactionBuilder,
  nativeToScVal as sc,
  xdr,
} from "@stellar/stellar-sdk";
import { readFileSync } from "node:fs";
import { db, transaction } from "../../packages/database/index.ts";
import { hash } from "../../packages/providers/index.ts";
import { check, Fault } from "../../packages/shared/core.ts";
import { server, pass, token } from "../../packages/stellar/index.ts";
import { book } from "./market.ts";

const deployment = JSON.parse(
  readFileSync(
    new URL("../../docs/listing-registry.json", import.meta.url),
    "utf8",
  ),
);
check(
  deployment.network === "stellar:testnet" && deployment.asset === token,
  503,
  "INVALID_REGISTRY",
);
export const registry = new Contract(deployment.contract);

function listing(o: any, wallet: string) {
  const terms = hash(
    JSON.stringify([
      o.id,
      wallet,
      token,
      o.model,
      o.label,
      o.bps,
      o.live,
      o.bulk,
      o.minimum,
      o.cap,
      o.expires.toISOString(),
    ]),
  );
  const values = {
    asset: new Address(token).toScVal(),
    bps: sc(o.bps, { type: "u32" }),
    expires: sc(BigInt(Math.floor(+o.expires / 1000)), { type: "u64" }),
    model: sc(o.model, { type: "string" }),
    seller: new Address(wallet).toScVal(),
    terms: sc(Buffer.from(terms, "hex")),
  };
  return xdr.ScVal.scvMap(
    Object.entries(values).map(
      ([k, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val }),
    ),
  );
}
function digest(t: Transaction) {
  return Buffer.from(t.hash()).toString("hex");
}
async function activate(o: any) {
  return transaction(async (d) => {
    const active = await d.one(
      "update offers set status='ACTIVE',listing_tx=listing_intent where id=$1 and status='SUBMITTED' and listing_intent=$2 returning *",
      o.id,
      o.listing_intent,
    );
    if (!active) return d.one("select * from offers where id=$1", o.id);
    if (!(await book(d, o.id)).length)
      return d.one(
        "update offers set status='PAUSED' where id=$1 returning *",
        o.id,
      );
    return active;
  });
}
export async function reconcileListing(o: any) {
  const result = await server.getTransaction(o.listing_intent);
  if (result.status === "SUCCESS") return activate(o);
  if (
    result.status === "FAILED" ||
    (result.status === "NOT_FOUND" &&
      result.latestLedgerCloseTime > +o.sign_until / 1000 + 10)
  ) {
    return db.one(
      "update offers set status='DRAFT',listing_intent=null where id=$1 and status='SUBMITTED' and listing_intent=$2 returning *",
      o.id,
      o.listing_intent,
    );
  }
  return o;
}
export async function publication(
  owner: string,
  wallet: string,
  id: string,
  action: string,
  signed?: string,
) {
  const o = await db.one(
    "select * from offers where id=$1 and owner=$2",
    id,
    owner,
  );
  check(o, 404, "OFFER_NOT_FOUND");
  if (o.listing_tx) return o;
  if (o.status === "SUBMITTED") return reconcileListing(o);
  check(o.status === "DRAFT", 409, "LISTING_CHANGED");
  check((await server.getNetwork()).passphrase === pass, 503, "WRONG_NETWORK");
  if (action === "prepare") {
    let account;
    try {
      account = await server.getAccount(wallet);
    } catch (error) {
      if (!/account not found/i.test(String(error)))
        throw new Fault(503, "STELLAR_UNAVAILABLE");
      const funded = await fetch(
        "https://friendbot.stellar.org/?addr=" + encodeURIComponent(wallet),
        { signal: AbortSignal.timeout(15000) },
      ).catch(() => null);
      if (!funded?.ok) throw new Fault(422, "TESTNET_ACCOUNT_REQUIRED");
      for (let attempt = 0; attempt < 5; attempt++) {
        account = await server.getAccount(wallet).catch(() => undefined);
        if (account) break;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      if (!account) throw new Fault(503, "TESTNET_ACCOUNT_PENDING");
    }
    const tx = await server.prepareTransaction(
      new TransactionBuilder(account, { fee: "10000", networkPassphrase: pass })
        .addOperation(
          registry.call(
            "publish",
            sc(o.id, { type: "string" }),
            listing(o, wallet),
          ),
        )
        .setTimeout(180)
        .build(),
    );
    const saved = await db.one(
      "update offers set listing_intent=$3,sign_until=to_timestamp($4) where id=$1 and owner=$2 and status='DRAFT' and version=$5 and expires>now() returning id",
      id,
      owner,
      digest(tx),
      tx.timeBounds!.maxTime,
      o.version,
    );
    check(saved, 409, "LISTING_CHANGED");
    return { id, xdr: tx.toXDR(), fee: tx.fee };
  }
  check(action === "submit" && signed, 422, "SIGNATURE_REQUIRED");
  const tx = new Transaction(signed, pass);
  check(
    tx.source === wallet &&
      digest(tx) === o.listing_intent &&
      tx.signatures.some((s) =>
        Keypair.fromPublicKey(wallet).verify(tx.hash(), s.signature.value),
      ),
    403,
    "INVALID_LISTING_SIGNATURE",
  );
  const pending = await db.one(
    "update offers set status='SUBMITTED' where id=$1 and status='DRAFT' and listing_intent=$2 and sign_until>now() and expires>now() returning *",
    id,
    o.listing_intent,
  );
  check(pending, 409, "LISTING_CHANGED");
  const sent = await server.sendTransaction(tx).catch(() => null);
  if (sent?.status === "ERROR") {
    await db.rows(
      "update offers set status='DRAFT',listing_intent=null where id=$1 and status='SUBMITTED' and listing_intent=$2",
      id,
      o.listing_intent,
    );
    throw new Fault(409, "STELLAR_REJECTED");
  }
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const row = await reconcileListing(pending);
    if (row?.status !== "SUBMITTED") return row;
  }
  return pending;
}
