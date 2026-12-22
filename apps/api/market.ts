import { weather } from "../../packages/shared/service.ts";
import { historySQL } from "./trust.ts";
import { trustScore } from "../../packages/shared/trust.ts";
import { db, DB, transaction } from "../../packages/database/index.ts";
import {
  check,
  price,
  rank,
  units,
  Fault,
} from "../../packages/shared/core.ts";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { enabled, sandbox } from "../../packages/providers/adapter.ts";
import { demo, env } from "../../packages/database/index.ts";
import { network, token, treasury } from "../../packages/stellar/index.ts";
const ttl = z.coerce
  .number()
  .int()
  .min(15)
  .max(120)
  .parse(env.QUOTE_TTL_SECONDS || 120);
export const fixtureMode = demo && env.LISTING_FIXTURES === "true";
export async function book(d: DB = db, held?: string, validatingDraft = false) {
  const rows = await d.rows(
    `select o.id,o.listing_tx,o.label,o.model,o.live,o.bulk,o.bps,o.minimum,o.cap,o.created,least(o.expires,p.expires) expires,
 least(p.available,c.quota-p.held-p.reserved) available,o.pool,o.revision,pr.id provider,pr.policy_version,
 h.history,h.ms,h.blocked,h.updated,least(o.cap-coalesce(u.held+u.consumed,0),p.daily_cap-coalesce(pd.held+pd.consumed,0)) left_today,
 e.details->>'input_rate' input_rate,e.details->>'output_rate' output_rate,e.observed price_at,e.run version,
 vs.grade,vs.created verified_at,pr.config_version,stats.samples,stats.successes,vs.expires verification_expires
 from offers o join supply_pools p on p.id=o.pool join credentials c on c.id=p.credential and c.revision=o.revision
 join providers pr on pr.id=c.provider and pr.enabled
 join lateral(select * from verification_runs where credential=c.id and revision=c.revision and model=o.model order by created desc limit 1) r on r.status='VERIFIED'
 join lateral (${historySQL("o.owner", "o.model")}) stats on true
 join verification_snapshots vs on vs.run=r.id and r.policy_version=pr.policy_version and r.config_version=pr.config_version and vs.checks->>'authorization'='PASS' and vs.grade in ('SERVICE_VERIFIED','CAPACITY_VERIFIED') and vs.expires>clock_timestamp() and (o.bulk=false or vs.grade='CAPACITY_VERIFIED')
 join verification_evidence e on e.run=r.id and e.expires>clock_timestamp()
 left join offer_health h on h.offer=o.id left join offer_daily_usage u on u.offer=o.id and u.day=current_date
 left join pool_days pd on pd.pool=p.id and pd.day=current_date
 where (o.listing_tx is not null or $2::boolean) and o.status='ACTIVE' and o.reason is null and p.approved and c.status='VERIFIED' and c.permission='APPROVED'
 and not exists(select 1 from verification_runs probing where probing.credential=c.id and probing.status='PROBING' and probing.created>now()-interval '2 minutes') and c.checked_at>now()-interval '5 minutes' and not exists(select 1 from integrity_incidents i where i.offer=o.id and i.resolved is null) and c.quota>=p.held+p.reserved and (h.blocked is null or h.blocked<=now())
 and (pr.id='controlled-demo' or exists(select 1 from authorization_reviews a where a.credential=c.id and (pr.id<>'elevenlabs' or a.subscription_tier=e.details->>'tier') and a.id::text=vs.checks->>'review' and a.revision=c.revision and a.model=o.model and a.config_version=pr.config_version and a.control_ref is not null and a.funding_exception and a.id=(select id from authorization_reviews where credential=c.id and model=o.model order by created desc limit 1) and a.decision='APPROVED' and a.policy_version=pr.policy_version and a.expires>now()))
 and least(o.expires,p.expires)>clock_timestamp() and ($1::uuid is null or o.id=$1) order by o.bps,o.created,o.id`,
    held,
    fixtureMode || (validatingDraft && !!held),
  );
  return rows
    .filter(
      (o) =>
        enabled(o.provider) &&
        (o.model !== weather ||
          (o.provider === sandbox && env.ENABLE_GENERIC_ADAPTERS === "true")),
    )
    .map((o) => ({
      ...o,
      trust: trustScore(
        o.grade === "CAPACITY_VERIFIED",
        true,
        o.samples,
        o.successes,
      ),
      live: o.live && env.X402_ENABLED !== "false",
      bulk: o.model !== weather && o.bulk && o.provider === sandbox,
      verification:
        o.provider === sandbox
          ? "Sandbox · isolated supply"
          : "Verified service · balance and funding unknown",
    }))
    .filter((o) => (o.live || o.bulk) && (held || BigInt(o.available) > 0n));
}
export function publicOffer(o: any) {
  if (o.provider === sandbox) return o;
  const { pool, available, cap, left_today, minimum, ...safe } = o;
  return { ...safe, available: null };
}
export async function recheck(d: DB, q: any) {
  const [o] = await book(d, q.offer);
  check(
    q.snapshot.network === network &&
      q.snapshot.asset === token &&
      q.snapshot.recipient === treasury &&
      o &&
      o.revision === q.snapshot.revision &&
      o.config_version === q.snapshot.config_version &&
      o.policy_version === q.snapshot.policy_version &&
      o.version === q.snapshot.version &&
      (q.mode === "bulk" ? o.bulk : o.live) &&
      !(await d.one("select paused from controls")).paused,
    409,
    "VERIFICATION_STALE",
  );
}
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
  let ownOffers = 0;
  for (const o of ranked) {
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
    if (!seller) continue;
    if (seller.id === buyer.id) {
      ownOffers++;
      continue;
    }
    if (
      !(await book(d, o.id)).some(
        (x) =>
          x.version === o.version && BigInt(x.available) >= BigInt(o.units),
      )
    )
      continue;
    if (!quantity) {
      try {
        await daily(d, o, o.units);
      } catch (e) {
        if (e instanceof Fault) continue;
        throw e;
      }
    }
    const id = randomUUID(),
      expires = new Date(Date.now() + (quantity ? 300000 : ttl * 1000));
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
      {
        ...o,
        objective,
        eligible: ranked.length,
        end,
        policy: p,
        limits,
        network,
        asset: token,
        recipient: treasury,
      },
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
  if (ownOffers > 0 && ownOffers === ranked.length)
    throw new Fault(503, "OWN_OFFERS_ONLY");
  throw new Fault(503, "NO_ELIGIBLE_OFFER");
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
