import { reconcile } from "../apps/api/accounting.ts";
import { guard, pool, db, demo } from "../packages/database/index.ts";
import { read, server, treasury, ready } from "../packages/stellar/index.ts";
import { nativeToScVal } from "@stellar/stellar-sdk";
import { hash } from "../packages/providers/index.ts";
await guard();
await ready();
const report = await reconcile();
const escrow = await db.one(
  "select coalesce(sum(q.amount-a.paid),0) total from allocations a join quotes q on a.id=q.id where a.state in ('ACTIVE','CLOSING','FROZEN')",
);
const mismatches = [];
if (report.escrow !== escrow.total) mismatches.push("Escrow mirror");
if (+report.stock_mismatches || +report.unbalanced)
  mismatches.push("Stock or journal mismatch");
if (!demo) {
  const balance: any = await (
    await fetch("https://horizon-testnet.stellar.org/accounts/" + treasury)
  ).json();
  const line = balance.balances.find(
    (b: any) =>
      b.asset_code === "USDC" &&
      b.asset_issuer ===
        "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  );
  if (!line || BigInt(line.balance.replace(".", "")) < BigInt(report.treasury))
    mismatches.push("Treasury shortfall");
  for (const a of await db.rows(
    "select * from allocations where state in ('ACTIVE','CLOSING','FROZEN')",
  )) {
    const deal = await read(
      "get_deal",
      nativeToScVal(Buffer.from(hash(a.id), "hex")),
    );
    if (
      deal.closed ||
      deal.paid !== BigInt(a.paid) ||
      deal.terms.quantity !== BigInt(a.quantity)
    )
      mismatches.push(a.id);
  }
}
if (mismatches.length) {
  await db.rows("update controls set paused=true");
  process.exitCode = 1;
}
console.log({ simulation: demo, report, mismatches });
await pool.end();
