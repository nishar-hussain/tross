import {
  guard,
  db,
  transaction,
  pool,
  demo,
} from "../../packages/database/index.ts";
import {
  solvent,
  purchased,
  transfer,
  checkDeal,
  confirmPayment,
  sendOnce,
} from "../../packages/stellar/index.ts";
import {
  reconcile,
  close,
  expire,
  journal,
  activate,
  enqueue,
} from "../api/accounting.ts";
import { check } from "../../packages/shared/core.ts";
import { commit } from "../api/market.ts";
import { setTimeout as sleep } from "node:timers/promises";
async function run(j: any) {
  const q = await db.one("select * from quotes where id=$1", j.quote);
  const tx = await transfer(j, q);
  await transaction(async (d) => {
    if (
      !(await d.one(
        "update outbox_jobs set state='CONFIRMED' where id=$1 and state='RUNNING' returning id",
        j.id,
      ))
    )
      return;
    const bulk = q.mode === "bulk",
      refund = ["REFUND", "CLOSE"].includes(j.kind);
    let amount = j.data.amount;
    if (bulk) {
      await d.rows(
        "select id from supply_pools where id=$1 for update",
        q.pool,
      );
      const a = await d.one(
        "select * from allocations where id=$1 for update",
        q.id,
      );
      if (refund) {
        amount = String(BigInt(q.amount) - BigInt(a.paid));
        await d.rows(
          "update supply_pools set reserved=reserved-$2,available=available+$2 where id=$1",
          q.pool,
          a.remaining,
        );
        await d.rows(
          "update allocations set state=$2,released=remaining,remaining=0 where id=$1",
          q.id,
          amount === "0" ? "COMPLETED" : "REFUNDED",
        );
      } else {
        const paid = (BigInt(q.amount) * BigInt(j.data.used)) / BigInt(q.units);
        amount = String(paid - BigInt(a.paid));
        await d.rows(
          "update allocations set paid=$2 where id=$1",
          q.id,
          String(paid),
        );
      }
    } else
      await d.rows(
        "update api_requests set payment=$2 where quote=$1",
        q.id,
        j.kind === "REFUND" ? "REFUNDED" : "SETTLED",
      );
    await d.rows(
      refund
        ? "insert into refunds values($1,$2,$3,$4)"
        : "insert into payouts values($1,$2,$3,$4)",
      j.id,
      q.id,
      amount,
      tx,
    );
    await journal(
      d,
      j.id,
      bulk
        ? "obligation:" + q.id
        : refund
          ? "unearned:" + q.id
          : "seller:" + q.seller,
      bulk ? "escrow" : "treasury",
      amount,
    );
  });
}
import { reconcileListing } from "../api/listings.ts";
import { refresh, processProbe } from "../api/verification.ts";
let nextTreasury = 0;
async function sweep() {
  if (Date.now() > nextTreasury) {
    nextTreasury = Date.now() + 60000;
    if (!(await solvent().catch(() => false)))
      await db.rows("update controls set paused=true");
  }
  await db.rows(
    "update api_requests r set state='QUOTED' where state='VERIFYING' and claimed_at<now()-interval '2 minutes' and not exists(select 1 from payments where id=r.quote)",
  );

  await db.rows("delete from response_cache where expires<=now()");
  await db.rows("delete from sessions where expires<=now()");
  await db.rows("delete from auth_challenges where expires<=now()");
  for (const q of await db.rows(
    "select * from quotes where state='HELD' and expires<=now()",
  )) {
    if (await purchased(q)) {
      await checkDeal(q);
      await transaction(async (d) => {
        check(
          await d.one(
            "update quotes set state='PAYMENT_PENDING' where id=$1 and state='HELD' returning id",
            q.id,
          ),
        );
        await activate(d, q, q.tx);
      });
    } else await expire(q);
  }
  for (const a of await db.rows(
    "select a.id from allocations a join quotes q on a.id=q.id join supply_pools p on p.id=q.pool join credentials c on c.id=p.credential where a.state='ACTIVE' and a.inflight=0 and c.status in ('REVOKED','INVALID')",
  ))
    await close(a.id, true);
  for (const r of await db.rows(
    "select r.id,r.state from api_requests r where state in ('EXECUTING','PAID','ALLOCATION_HELD') and coalesce(claimed_at,created)<now()-interval '10 minutes'",
  )) {
    await transaction(async (d) => {
      const stuck = await d.one(
        "update api_requests set state='UNKNOWN' where id=$1 and state=$2 returning *",
        r.id,
        r.state,
      );
      if (!stuck) return;
      const q = await d.one("select * from quotes where id=$1", stuck.quote);
      if (r.state !== "EXECUTING") await commit(d, q, r.id, "0");
      if (q.mode === "x402") {
        await d.rows(
          "update api_requests set payment='REFUND_PENDING' where id=$1",
          r.id,
        );
        await enqueue(d, q, "REFUND", { amount: q.amount });
      } else if (r.state === "EXECUTING")
        await d.rows("update allocations set state='FROZEN' where id=$1", q.id);
    });
  }
  if (
    !(await db.one(
      "select id from reconciliation where created>now()-interval '1 day' limit 1",
    ))
  ) {
    const report = await reconcile();
    await db.rows("insert into reconciliation(report) values($1)", report);
    if (+report.unbalanced || +report.stock_mismatches)
      await db.rows("update controls set paused=true");
  }
  for (const a of await db.rows(
    "select id from allocations where state='ACTIVE' and inflight=0 and (expires<=now() or remaining=0)",
  ))
    await close(a.id);
  if (!demo)
    for (const q of await db.rows(
      "select q.*,p.tx payment_tx from quotes q left join payments p on p.id=q.id where q.state='PAYMENT_PENDING' and q.expires<now()-interval '1 minute'",
    )) {
      try {
        if (q.mode === "bulk") {
          await checkDeal(q);
          await transaction((d) => activate(d, q, q.tx));
        } else if (q.payment_tx) {
          await confirmPayment(q, q.payment_tx);
          await transaction(async (d) => {
            check(
              await d.one(
                "update quotes set state='COMMITTED',tx=$2 where id=$1 and state='PAYMENT_PENDING' returning id",
                q.id,
                q.payment_tx,
              ),
            );
            await d.rows(
              "update payments set state='CONFIRMED',confirmed_at=now() where id=$1",
              q.id,
            );
            await journal(
              d,
              "PAY:" + q.id,
              "treasury",
              "unearned:" + q.id,
              q.amount,
            );
            await commit(d, q, q.id, "0");
            await d.rows(
              "update api_requests set state='FAILED',payment='REFUND_PENDING' where quote=$1",
              q.id,
            );
            await enqueue(d, q, "REFUND", { amount: q.amount });
          });
        }
      } catch {
        console.warn("Review pending intent", q.id);
      }
    }
}
async function tick() {
  const j =
    await db.one(`update outbox_jobs set state='RUNNING',attempts=attempts+1,due=now()+interval '2 minutes' where id=(
 select id from outbox_jobs j where state in ('QUEUED','RUNNING') and due<=now() and not exists(
 select 1 from outbox_jobs earlier where earlier.quote=j.quote and earlier.state<>'CONFIRMED' and earlier.kind='RELEASE' and (j.kind='CLOSE' or (earlier.data->>'seq')::int<(j.data->>'seq')::int))
 order by due for update skip locked limit 1) returning *`);
  if (!j) return false;
  try {
    await run(j);
  } catch (e) {
    console.warn(
      "Settlement pending",
      j.id,
      e instanceof Error ? e.name : "error",
    );
    await db.rows(
      "update outbox_jobs set state=case when attempts>=6 then 'MANUAL_REVIEW' else 'QUEUED' end,due=now()+make_interval(secs=>power(2,attempts)+random()) where id=$1 and state='RUNNING'",
      j.id,
    );
  }
  return true;
}
await guard();
const lock = await pool.connect();
lock.on("error", () => process.exit(1));
if (
  (demo && process.argv.includes("--standby")) ||
  process.argv.includes("--wait-for-lock")
) {
  // Wait behind a standalone worker and take over only when its session ends.
  console.log("Waiting for the Tross worker lock…");
  await lock.query("select pg_advisory_lock(170341)");
} else if (
  !(await lock.query("select pg_try_advisory_lock(170341) ok")).rows[0].ok
) {
  throw Error("Worker already running");
}
console.log("Tross worker ready");
async function maintenance() {
  try {
    await refresh();
    for (const offer of await db.rows(
      "select * from offers where status='SUBMITTED' order by sign_until limit 10",
    )) {
      await reconcileListing(offer).catch(() =>
        console.warn("Listing pending", offer.id),
      );
    }
  } catch {
    console.warn("Verification refresh failed");
  } finally {
    setTimeout(maintenance, 1000);
  }
}
void maintenance();
async function probes() {
  try {
    await db.rows(
      "update verification_runs set status='FAILED',reason=case when dispatched is null then 'LEASE_EXPIRED' else 'EXECUTION_UNKNOWN' end,finished=now() where (status='PROBING' and coalesce(lease_until,created+interval '2 minutes')<now()) or (status='QUEUED' and consent_until<now())",
    );
    await processProbe();
  } catch {
    console.warn("Verification job failed. See verification history.");
  } finally {
    setTimeout(probes, 500);
  }
}
void probes();
for (;;) {
  try {
    await sweep();
    for (let i = 0; i < 25 && (await tick()); i++) {}
  } catch (e) {
    console.warn("Sweep failed", e instanceof Error ? e.name : "error");
  }
  await sleep(1000);
}
