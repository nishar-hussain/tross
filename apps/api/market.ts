import { db, DB, transaction } from "../../packages/database/index.ts";
import {
  check,
  price,
  rank,
  units,
  Fault,
} from "../../packages/shared/core.ts";
import { randomUUID } from "node:crypto";
export const book = (d: DB = db) =>
  d.rows(`select o.id,o.label,o.model,o.live,o.bulk,o.bps,o.minimum,o.cap,o.created,least(o.expires,p.expires) expires,p.available,o.pool,
 pr.id provider,'PLATFORM_CONTROLLED' verification,h.history,h.ms,h.blocked,h.updated,
 o.cap-coalesce(u.held+u.consumed,0) left_today,m.input_rate,m.output_rate,m.version,m.created price_at
 from offers o join supply_pools p on p.id=o.pool join credentials c on c.id=p.credential join providers pr on pr.id=c.provider and pr.enabled join provider_models pm on pm.provider=pr.id and pm.model=o.model join model_prices m on m.model=o.model and m.version=(select max(version) from model_prices where model=o.model)
 left join offer_health h on h.offer=o.id left join offer_daily_usage u on u.offer=o.id and u.day=current_date
 where o.status='ACTIVE' and p.approved and c.status='VERIFIED' and least(o.expires,p.expires)>now() order by o.bps,o.created,o.id`);
export async function daily(d: DB, o: any, q: string) {
  await d.rows(
    "insert into pool_days(pool,day) values($1,current_date) on conflict do nothing",
    o.pool,
  );
  const day = await d.one(
    "select u.*,p.daily_cap from pool_days u join supply_pools p on p.id=u.pool where pool=$1 and day=current_date for update",
    o.pool,
  );
  check(
    !day.daily_cap ||
      BigInt(day.held) + BigInt(day.consumed) + BigInt(q) <=
        BigInt(day.daily_cap),
    429,
    "POOL_DAILY_CAP",
  );
  await d.rows(
    "insert into offer_daily_usage(offer,day) values($1,current_date) on conflict do nothing",
    o.id,
  );
  check(
    await d.one(
      "update offer_daily_usage set held=held+$2 where offer=$1 and day=current_date and consumed+held+$2<=$3 returning offer",
      o.id,
      q,
      o.cap,
    ),
    429,
    "DAILY_CAP",
  );
  await d.rows(
    "update pool_days set held=held+$2 where pool=$1 and day=current_date",
    o.pool,
    q,
  );
}
export async function reserve(
  d: DB,
  buyer: any,
  p: any,
  input: number,
  output: number,
  quantity?: string,
  intent?: string,
  limits: any[] = [],
  payer = buyer.wallet,
) {
  check(
    !(await d.one("select paused from controls")).paused,
    503,
    "SALES_PAUSED",
  );
  const mode = quantity ? "bulk" : "x402";
  const { ranked, objective } = rank(
    await book(d),
    p,
    mode,
    input,
    output,
    quantity,
    limits,
  );
  for (const o of ranked) {
    if (p.equalCost && p.equalCost !== o.total) continue;
    const pool = await d.one(
      "select * from supply_pools where id=$1 and approved and available>=$2 and expires>clock_timestamp() for update",
      o.pool,
      o.units,
    );
    if (!pool) continue;
    const seller = await d.one(
      `select u.id,coalesce(u.payout,u.wallet) wallet from offers o join users u on u.id=o.owner where o.id=$1 and o.bps=$2 and o.status='ACTIVE' and o.expires>clock_timestamp() for update of o`,
      o.id,
      o.bps,
    );
    if (!seller || seller.id === buyer.id) continue;
    if (!quantity) {
      try {
        await daily(d, o, o.units);
      } catch (e) {
        if (e instanceof Fault) continue;
        throw e;
      }
    }
    const id = randomUUID(),
      expires = new Date(Date.now() + (quantity ? 300000 : 120000));
    const end = new Date(Math.min(+new Date(o.expires), Date.now() + 86400000));
    if (quantity) check(end > expires, 410, "OFFER_EXPIRES_TOO_SOON");
    await d.rows(
      "update supply_pools set available=available-$2,held=held+$2 where id=$1",
      o.pool,
      o.units,
    );
    await d.rows(
      "insert into inventory_holds(id,pool,offer,units) values($1,$2,$3,$4)",
      id,
      o.pool,
      o.id,
      o.units,
    );
    const q = await d.one(
      `insert into quotes(id,buyer,offer,pool,seller,payer,destination,mode,snapshot,units,amount,fee,expires,intent) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning *`,
      id,
      buyer.id,
      o.id,
      o.pool,
      seller.id,
      payer,
      seller.wallet,
      mode,
      { ...o, objective, eligible: ranked.length, end, policy: p, limits },
      o.units,
      o.amount,
      o.fee,
      expires,
      intent,
    );
    if (quantity)
      await d.rows(
        "insert into allocations(id,buyer,quantity,remaining,expires) values($1,$2,$3,$3,$4)",
        id,
        buyer.id,
        o.units,
        end,
      );
    return q;
  }
  throw new Fault(503, "NO_ELIGIBLE_SUPPLY");
}
export async function holdAllocation(
  d: DB,
  id: string,
  buyer: string,
  model: string,
  input: number,
  output: number,
  request: string,
) {
  const q = await d.one(
    "select * from quotes where id=$1 and buyer=$2",
    id,
    buyer,
  );
  check(q && q.snapshot.model === model);
  const n = String(units(q.snapshot, input, output));
  await d.rows("select id from supply_pools where id=$1 for update", q.pool);
  await daily(d, q.snapshot, n);
  check(
    await d.one(
      "update allocations set remaining=remaining-$2,inflight=inflight+$2 where id=$1 and state='ACTIVE' and expires>now() and remaining>=$2 returning id",
      id,
      n,
    ),
    409,
    "ALLOCATION_UNAVAILABLE",
  );
  await d.rows(
    "insert into inventory_holds(id,pool,offer,units) values($1,$2,$3,$4)",
    request,
    q.pool,
    q.offer,
    n,
  );
  return q;
}
export async function commit(d: DB, q: any, request: string, actual: string) {
  const live = q.mode === "x402";
  await d.rows("select id from supply_pools where id=$1 for update", q.pool);
  const h = await d.one(
    "update inventory_holds set state='DONE' where id=$1 and state='HELD' returning *",
    live ? q.id : request,
  );
  check(h && BigInt(actual) <= BigInt(h.units), 409, "INVALID_HOLD");
  await d.rows(
    "update pool_days set held=held-$3,consumed=consumed+$4 where pool=$1 and day=$2",
    q.pool,
    h.day,
    h.units,
    actual,
  );
  await d.rows(
    "update offer_daily_usage set held=held-$3,consumed=consumed+$4 where offer=$1 and day=$2",
    h.offer,
    h.day,
    h.units,
    actual,
  );
  if (live)
    await d.rows(
      "update supply_pools set held=held-$2,consumed=consumed+$3,available=available+$2-$3 where id=$1",
      q.pool,
      h.units,
      actual,
    );
  else {
    await d.rows(
      "update supply_pools set reserved=reserved-$2,consumed=consumed+$2 where id=$1",
      q.pool,
      actual,
    );
    return d.one(
      "update allocations set inflight=inflight-$2,consumed=consumed+$3,remaining=remaining+$2-$3,seq=seq+1 where id=$1 returning *",
      q.id,
      h.units,
      actual,
    );
  }
}
