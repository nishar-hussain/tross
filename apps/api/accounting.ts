import { DB, db, transaction } from "../../packages/database/index.ts";
import { check } from "../../packages/shared/core.ts";
import { commit } from "./market.ts";
export async function journal(
  d: DB,
  id: string,
  from: string,
  to: string,
  n: string,
) {
  if (!BigInt(n)) return;
  check(BigInt(n) > 0n);
  if (
    !(await d.one(
      "insert into ledger_journals values($1) on conflict do nothing returning id",
      id,
    ))
  )
    return;
  await d.rows(
    "insert into ledger_accounts values($1),($2) on conflict do nothing",
    from,
    to,
  );
  await d.rows(
    "insert into ledger_entries values($1,$2,$4::numeric),($1,$3,-$4::numeric)",
    id,
    from,
    to,
    n,
  );
}
export async function enqueue(d: DB, q: any, kind: string, data: any = {}) {
  await d.rows(
    "insert into outbox_jobs(id,quote,kind,data) values($1,$2,$3,$4) on conflict do nothing",
    kind + ":" + q.id + ":" + (data.seq || 0),
    q.id,
    kind,
    data,
  );
}
export async function activate(d: DB, q: any, tx: string | null) {
  check(
    await d.one(
      "update quotes set state='COMMITTED',tx=$2 where id=$1 and state='PAYMENT_PENDING' returning id",
      q.id,
      tx,
    ),
    409,
    "ALREADY_PROCESSED",
  );
  await d.rows("update inventory_holds set state='DONE' where id=$1", q.id);
  await d.rows(
    "update supply_pools set held=held-$2,reserved=reserved+$2 where id=$1",
    q.pool,
    q.units,
  );
  await d.rows("update allocations set state='ACTIVE' where id=$1", q.id);
  await journal(d, "BUY:" + q.id, "escrow", "obligation:" + q.id, q.amount);
}
export async function expire(q: any) {
  await transaction(async (d) => {
    if (
      !(await d.one(
        "update quotes set state='EXPIRED' where id=$1 and state='HELD' and expires<=now() returning id",
        q.id,
      ))
    )
      return;
    if (q.mode === "bulk") {
      await d.rows(
        "update supply_pools set available=available+$2,held=held-$2 where id=$1",
        q.pool,
        q.units,
      );
      await d.rows(
        "update inventory_holds set state='EXPIRED' where id=$1",
        q.id,
      );
      await d.rows(
        "update allocations set state='CANCELLED',released=remaining,remaining=0 where id=$1",
        q.id,
      );
    } else {
      await commit(d, q, q.id, "0");
      await d.rows(
        "update api_requests set state='EXPIRED' where quote=$1",
        q.id,
      );
    }
  });
}
export async function close(id: string, failure = false) {
  await transaction(async (d) => {
    const a = await d.one(
      "update allocations set state='CLOSING' where id=$1 and inflight=0 and state='ACTIVE' and (expires<=now() or remaining=0 or $2) returning *",
      id,
      failure,
    );
    check(a, 409, "NOT_CLOSABLE");
    await enqueue(d, a, "CLOSE", { failure });
  });
}
export async function reconcile() {
  return db.one(`select
 (select count(*) from (select journal from ledger_entries group by journal having sum(delta)<>0) j) unbalanced,
 (select count(*) from supply_pools p where reserved<>coalesce((select sum(remaining+inflight) from allocations a join quotes q on a.id=q.id where q.pool=p.id and a.state in ('ACTIVE','CLOSING','FROZEN')),0)) stock_mismatches,
 (select coalesce(sum(delta),0) from ledger_entries where account='treasury') treasury,
 (select coalesce(sum(delta),0) from ledger_entries where account='escrow') escrow,
 (select count(*) from outbox_jobs where state<>'CONFIRMED') pending,
 (select count(*) from quotes where state in ('UNKNOWN','PAYMENT_PENDING')) unresolved`);
}
