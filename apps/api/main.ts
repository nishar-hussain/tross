import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Module, Controller, All, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { randomBytes, randomUUID } from "node:crypto";
import { Transaction } from "@stellar/stellar-sdk";
import { z } from "zod";
import {
  guard,
  db,
  demo,
  env,
  transaction,
} from "../../packages/database/index.ts";
import { hash, seal, open } from "../../packages/providers/index.ts";
import {
  Fault,
  rank,
  check,
  policy,
  atomic,
  uuid,
} from "../../packages/shared/core.ts";
import {
  treasury,
  ready,
  prepare,
  match,
  pass,
  sendOnce,
  checkDeal,
} from "../../packages/stellar/index.ts";
import { activate, reconcile, close } from "./accounting.ts";
import { session, sessionHash, login, auth, validateOrigin } from "./auth.ts";
import { commit, book, reserve } from "./market.ts";
import { gateway } from "./gateway.ts";
const rates = new Map<string, number>();
const scopes = z.strictObject({
  mode: z.enum(["x402", "allocation", "both"]).optional(),
  models: z.array(z.string()).optional(),
  daily: z.int().positive().optional(),
  maxTotalAtomic: atomic.optional(),
  allocations: z.array(uuid).optional(),
});
const expiry = z.coerce.date().refine((x) => +x > Date.now());
async function handle(req: Request, res: Response) {
  const b = req.body || {},
    method = req.method,
    get = method === "GET",
    post = method === "POST",
    patch = method === "PATCH",
    del = method === "DELETE";
  const p = req.path.replace(/^\/api\/v1(?=\/)/, ""),
    parts = p.split("/"),
    id = parts[2];
  if (p === "/health/live") return { alive: true };
  if (p === "/health/ready") {
    await db.rows("select 1");
    await ready();
    return { ready: true, simulation: demo };
  }
  const origin = !get && validateOrigin(req);
  if (post && p === "/v1/chat/completions") {
    await gateway(req, res);
    return;
  }
  check(
    req.path.startsWith("/api/v1/") || p === "/v1/models",
    404,
    "NOT_FOUND",
  );
  if (!get) check(origin || req.get("X-Orbit") === "1", 403, "CSRF");
  if (get && p === "/v1/models")
    return {
      object: "list",
      data: await db.rows(
        "select distinct o.model id,'model' object,pr.id owned_by from offers o join supply_pools p on p.id=o.pool join credentials c on c.id=p.credential join providers pr on pr.id=c.provider and pr.enabled join provider_models pm on pm.provider=pr.id and pm.model=o.model where o.status='ACTIVE' and p.approved and c.status='VERIFIED' and least(o.expires,p.expires)>now() order by o.model",
      ),
    };
  if (get && p === "/providers")
    return {
      simulation: demo,
      treasury,
      models: await db.rows(
        "select distinct m.model,m.input_rate,m.output_rate,m.version,m.created from offers o join supply_pools p on p.id=o.pool join credentials c on c.id=p.credential join providers pr on pr.id=c.provider and pr.enabled join provider_models pm on pm.provider=pr.id and pm.model=o.model join model_prices m on m.model=o.model and m.version=(select max(v.version) from model_prices v where v.model=o.model) where o.status='ACTIVE' and p.approved and c.status='VERIFIED' and least(o.expires,p.expires)>now() order by m.model",
      ),
      providers: await db.rows(
        "select distinct pr.id from providers pr join provider_models pm on pm.provider=pr.id join offers o on o.model=pm.model join supply_pools p on p.id=o.pool join credentials c on c.id=p.credential and c.provider=pr.id where pr.enabled and o.status='ACTIVE' and p.approved and c.status='VERIFIED' and least(o.expires,p.expires)>now() order by pr.id",
      ),
    };
  if (
    get &&
    (p === "/market/offers" || /^\/market\/models\/[^/]+\/book$/.test(p))
  ) {
    const model = parts[3] || req.query.model,
      offers = (await book()).filter(
        (o) =>
          (!model || o.model === model) &&
          (!req.query.provider || o.provider === req.query.provider) &&
          (!req.query.mode || (req.query.mode === "bulk" ? o.bulk : o.live)) &&
          (!req.query.verification ||
            req.query.verification === o.verification) &&
          (!req.query.minDiscountBps ||
            10000 - o.bps >= Number(req.query.minDiscountBps)) &&
          (!req.query.available ||
            BigInt(o.available) >= BigInt(atomic.parse(req.query.available))) &&
          (!req.query.healthy || !o.blocked || o.blocked <= new Date()),
      );
    return {
      offers,
      available: [
        ...new Map(offers.map((o) => [o.pool, BigInt(o.available)])).values(),
      ]
        .reduce((a, b) => a + b, 0n)
        .toString(),
    };
  }
  if (post && p === "/routes/preview")
    return rank(
      await book(),
      policy.parse(b.policy),
      b.mode || "x402",
      128,
      128,
      b.quantity && atomic.parse(b.quantity),
    );
  if (
    post &&
    /^\/(auth|payment-wallets|payout-wallet)\/(challenge|verify)$/.test(p)
  )
    return auth(p, req, res).catch((e) => {
      if (e instanceof Fault) throw e;
      throw new Fault(401, "INVALID_WALLET_CHALLENGE");
    });
  if (
    get &&
    p.startsWith("/requests/") &&
    req.get("authorization")?.startsWith("Bearer ")
  ) {
    const r = await db.one(
      "select r.id,r.state,r.payment,r.created,q.tx,u.actual from api_requests r join api_keys k on k.id=r.key join users owner on owner.id=k.owner join quotes q on q.id=r.quote left join usage_records u on u.request=r.id where r.id=$1 and k.hash=$2 and owner.wallet not like 'local:%' and not k.revoked and (k.expires is null or k.expires>now())",
      uuid.parse(id),
      hash(req.get("authorization")!.slice(7)),
    );
    check(r);
    return r;
  }
  const u = await session(req),
    owner = u.id;
  if (!get)
    await db.rows(
      "insert into audit_events(actor,action,entity) values($1,$2,$3)",
      owner,
      method + " " + parts[1],
      uuid.safeParse(id).success ? id : null,
    );
  if (post && p === "/auth/logout") {
    await db.rows("delete from sessions where hash=$1", sessionHash(req));
    res.clearCookie("orbit");
    return { ok: true };
  }
  if (post && p === "/auth/refresh") {
    await db.rows("delete from sessions where hash=$1", sessionHash(req));
    return login(res, u.wallet);
  }
  if (get && p === "/me") return u;
  if (get && p === "/payment-wallets")
    return db.rows("select wallet from payment_wallets where owner=$1", owner);
  if (del && parts[1] === "payment-wallets")
    return db.rows(
      "delete from payment_wallets where owner=$1 and wallet=$2 returning wallet",
      owner,
      id,
    );
  if (parts[1] === "route-profiles") {
    if (get)
      return db.rows("select * from route_profiles where owner=$1", owner);
    if (post)
      return db.one(
        "insert into route_profiles(owner,policy) values($1,$2) returning *",
        owner,
        policy.parse(b),
      );
    if (patch)
      return db.one(
        "update route_profiles set policy=$3,version=version+1 where owner=$1 and id=$2 returning *",
        owner,
        id,
        policy.parse(b),
      );
  }
  if (parts[1] === "keys") {
    if (get)
      return db.rows(
        "select id,name,prefix,scopes,profile,revoked,expires from api_keys where owner=$1",
        owner,
      );
    if (del)
      return db.rows(
        "update api_keys set revoked=true where owner=$1 and id=$2 returning id",
        owner,
        id,
      );
    if (b.profile)
      check(
        await db.one(
          "select id from route_profiles where id=$1 and owner=$2",
          b.profile,
          owner,
        ),
      );
    if (patch)
      return db.rows(
        "update api_keys set profile=$3 where owner=$1 and id=$2 returning id",
        owner,
        id,
        b.profile,
      );
    if (post) {
      const key = "oapi_" + randomBytes(32).toString("hex");
      if (id) {
        const old = await db.one(
          "update api_keys set hash=$3,prefix=$4 where id=$1 and owner=$2 and not revoked returning id",
          id,
          owner,
          hash(key),
          key.slice(0, 12),
        );
        check(old);
        return { ...old, key };
      }
      return {
        ...(await db.one(
          "insert into api_keys(owner,hash,prefix,name,profile,scopes,expires) values($1,$2,$3,$4,$5,$6,$7) returning id",
          owner,
          hash(key),
          key.slice(0, 12),
          z
            .string()
            .max(50)
            .parse(b.name || "Gateway"),
          b.profile,
          scopes.parse(b.scopes || {}),
          b.expires && expiry.parse(b.expires),
        )),
        key,
      };
    }
  }
  if (p.startsWith("/seller/")) {
    const sub = parts[3];
    if (post && id === "credentials") {
      check(!b.secret && !b.url && !b.apiKey, 422, "UPSTREAM_CREDENTIALS_NOT_SUPPORTED");
      check(b.attest === true && typeof b.provider === "string");
      const provider = z.string().trim().min(1).max(120).regex(/^[-a-zA-Z0-9._/]+$/).parse(b.provider);
      await db.rows("insert into providers(id,enabled) values($1,true) on conflict(id) do update set enabled=true", provider);
      const credential = sub ? uuid.parse(sub) : randomUUID(),
        secret = "sandbox_" + randomBytes(32).toString("hex");
      const encrypted = seal(secret, credential + owner + b.provider + ":v1");
      await db.rows("update users set seller=true where id=$1", owner);
      if (sub)
        return db.one(
        "update credentials set provider=$5,secret=$3,identity=$4 where owner=$1 and id=$2 returning id",
          owner,
          credential,
          encrypted,
          hash(secret),
        provider,
        );
      return db.one(
        "insert into credentials(id,owner,provider,secret,identity,quota) values($1,$2,$3,$4,$5,1000000000) returning id,status,quota",
        credential,
        owner,
        b.provider,
        encrypted,
        hash(secret),
      );
    }
    if (del && id === "credentials")
      return transaction(async (d) => {
        const c = await d.one(
          "update credentials set status='REVOKED',secret=null where owner=$1 and id=$2 returning id",
          owner,
          sub,
        );
        check(c);
        await d.rows(
          "update supply_pools set approved=false where credential=$1",
          sub,
        );
        return c;
      });
    if (get && id === "pools")
      return db.rows("select * from supply_pools where owner=$1", owner);
    if (post && id === "pools")
      return db.one(
        "insert into supply_pools(owner,credential,capacity,available,expires,approved,daily_cap) select owner,id,$3,$3,$4,$5,$6 from credentials where id=$1 and owner=$2 and quota>=$3 and status='VERIFIED' returning *",
        b.credentialId,
        owner,
        atomic.parse(b.capacity),
        expiry.parse(b.expiresAt),
        demo,
        atomic.parse(b.dailyCapRefAtomic || b.capacity),
      );
    if (get && id === "offers")
      return db.rows(
        "select o.*,p.available,p.held,p.reserved,p.consumed,p.approved from offers o join supply_pools p on o.pool=p.id where o.owner=$1",
        owner,
      );
    if (post && id === "offers") {
      check(
        b.allowPayPerUse === true || b.allowBulk === true,
        422,
        "MODE_REQUIRED",
      );
      const model = z.string().trim().min(1).max(120).regex(/^[-a-zA-Z0-9._/]+$/).parse(b.providerModelId);
      const inputRate = atomic.parse(b.inputRate);
      const outputRate = atomic.parse(b.outputRate);
      await transaction(async (d) => {
        check(await d.one("select 1 from supply_pools where id=$1 and owner=$2", b.poolId, owner), 404, "POOL_NOT_FOUND");
        const provider = await d.one("select c.provider from supply_pools p join credentials c on c.id=p.credential where p.id=$1 and p.owner=$2", b.poolId, owner);
        await d.rows("insert into models(id) values($1) on conflict do nothing", model);
        await d.rows("insert into provider_models(provider,model) values($1,$2) on conflict do nothing", provider.provider, model);
        const latest = await d.one("select version,input_rate,output_rate from model_prices where model=$1 order by version desc limit 1", model);
        if (!latest) await d.rows("insert into model_prices(model,version,input_rate,output_rate) values($1,1,$2,$3)", model, inputRate, outputRate);
        else if (String(latest.input_rate) !== inputRate || String(latest.output_rate) !== outputRate) {
          const version = await d.one("select coalesce(max(version),0)+1 version from model_prices where model=$1", model);
          await d.rows("insert into model_prices(model,version,input_rate,output_rate) values($1,$2,$3,$4)", model, version.version, inputRate, outputRate);
        }
      });
      return db.one(
        `insert into offers(owner,pool,model,label,bps,live,bulk,minimum,cap,expires)
 select owner,id,$3,$4,$5,$6,$7,$8,$9,$10 from supply_pools where owner=$1 and id=$2 and expires>=$10 returning *`,
        owner,
        b.poolId,
        model,
        z.string().trim().min(1).max(40).parse(b.label),
        z.int().min(500).max(10000).parse(b.multiplierBps),
        !!b.allowPayPerUse,
        !!b.allowBulk,
        atomic.parse(b.minBulkRefAtomic || "1"),
        atomic.parse(b.dailyCapRefAtomic),
        expiry.parse(b.expiresAt),
      );
    }
    if (patch && id === "offers")
      return db.one(
        "update offers set bps=coalesce($3,bps),status=coalesce($4,status),version=version+1 where id=$1 and owner=$2 returning *",
        sub,
        owner,
        b.multiplierBps,
        z.enum(["ACTIVE", "PAUSED", "ARCHIVED"]).optional().parse(b.status),
      );
    if (post && id === "offers" && parts[4] === "close")
      return db.rows(
        "update offers set status='ARCHIVED' where id=$1 and owner=$2 returning id",
        sub,
        owner,
      );
    if (get && id === "earnings")
      return db.rows(
        `select q.id,q.mode,q.tx,q.amount,q.snapshot->>'label' label,a.consumed,a.quantity,coalesce((select sum(amount) from payouts where quote=q.id),0) paid,(select sum(amount) from refunds where quote=q.id) refunded,(select json_agg(p) from payouts p where quote=q.id) receipts,r.state,r.payment from quotes q left join allocations a on a.id=q.id left join api_requests r on r.quote=q.id and q.mode='x402' where q.seller=$1 and q.state='COMMITTED'`,
        owner,
      );
  }
  if (p.startsWith("/bulk/quotes")) {
    const qid = parts[3];
    if (post && !qid) {
      const intent = req.get("Idempotency-Key");
      check(intent, 422, "IDEMPOTENCY_REQUIRED");
      return transaction(async (d) => {
        await d.rows("select id from users where id=$1 for update", owner);
        const existing = await d.one(
          "select * from quotes where buyer=$1 and intent=$2",
          owner,
          intent,
        );
        if (existing) {
          check(
            existing.offer === b.offerId &&
              existing.units === b.quantityRefAtomic,
            409,
            "PAYLOAD_CHANGED",
          );
          delete existing.prepared;
          return existing;
        }
        const o = await d.one(
          "select model from offers where id=$1",
          uuid.parse(b.offerId),
        );
        check(o, 503, "NO_SUPPLY");
        return reserve(
          d,
          u,
          { model: o.model, objective: "MANUAL", offerId: b.offerId },
          0,
          0,
          atomic.parse(b.quantityRefAtomic),
          intent,
        );
      });
    }
    const q = await db.one(
      "select * from quotes where id=$1 and buyer=$2 and mode='bulk'",
      qid,
      owner,
    );
    check(q);
    if (get || q.state === "COMMITTED") {
      delete q.prepared;
      return q;
    }
    check(q.expires > new Date(), 410, "QUOTE_EXPIRED");
    if (post && parts[4] === "prepare") {
      check(q.state === "HELD", 409, "IN_FLIGHT");
      if (q.prepared) return { xdr: open(q.prepared, q.id) };
      const xdr = await prepare(q);
      const digest = demo
        ? null
        : Buffer.from(new Transaction(xdr, pass).hash()).toString("hex");
      check(
        await db.one(
          "update quotes set tx=$2,prepared=$3 where id=$1 and prepared is null and state='HELD' and expires>now() returning id",
          qid,
          digest,
          seal(xdr, qid),
        ),
        409,
        "EXPIRED",
      );
      return { xdr };
    }
    if (post && parts[4] === "submit") {
      const tx = match(q, b.xdr);
      check(
        await db.one(
          "update quotes set state='PAYMENT_PENDING' where id=$1 and state='HELD' and tx is not distinct from $2 and expires>now() returning id",
          qid,
          q.tx,
        ),
        409,
        "IN_FLIGHT",
      );
      const signature = await sendOnce("BUY:" + qid, async () => tx!);
      await checkDeal(q);
      await transaction((d) => activate(d, q, signature));
      return { id: qid, state: "ACTIVE", tx: signature };
    }
  }
  if (parts[1] === "allocations") {
    if (get)
      return db.rows(
        `select a.*,q.amount,q.tx,q.snapshot,(select json_agg(p) from payouts p where p.quote=q.id) payouts,(select json_agg(r) from refunds r where r.quote=q.id) refunds from allocations a join quotes q on q.id=a.id where a.buyer=$1 and ($2::uuid is null or a.id=$2) order by a.expires desc`,
        owner,
        id,
      );
    if (post && parts[3] === "close") {
      check(
        await db.one(
          "select id from allocations where id=$1 and buyer=$2",
          id,
          owner,
        ),
      );
      await close(id);
      return { state: "CLOSING" };
    }
  }
  if (get && parts[1] === "requests")
    return db.rows(
      `select r.id,r.created,r.state,r.payment,q.mode,q.tx,q.snapshot->>'label' label,q.amount,u.actual,(select json_agg(f) from refunds f where f.quote=q.id) refunds from api_requests r join quotes q on q.id=r.quote left join usage_records u on u.request=r.id where (r.buyer=$1 or q.seller=$1) and ($2::uuid is null or r.id=$2) order by created desc limit 100`,
      owner,
      id,
    );
  if (parts[1] === "admin") {
    check(u.admin);
    if (post && id === "requests" && parts[4] === "resolve")
      return transaction(async (d) => {
        const record = await d.one(
          "select * from api_requests where id=$1 and state='UNKNOWN' for update",
          uuid.parse(parts[3]),
        );
        check(record, 409, "NOT_UNKNOWN");
        const q = await d.one("select * from quotes where id=$1", record.quote);
        check(
          q.mode === "x402" &&
            record.payment === "REFUNDED" &&
            b.evidence === "CONFIRMED_NO_USAGE",
          409,
          "REVIEW_REQUIRED",
        );
        await commit(d, q, record.id, "0");
        await d.rows(
          "update api_requests set state='FAILED' where id=$1",
          record.id,
        );
        await d.rows(
          "insert into audit_events(actor,action,entity) values($1,'CONFIRMED_NO_USAGE',$2)",
          owner,
          record.id,
        );
        return { resolved: true };
      });
    if (post && id === "sales")
      return db.rows(
        "update controls set paused=$1 returning *",
        z.boolean().parse(b.paused),
      );
    if (post && id === "jobs")
      return db.rows(
        "update outbox_jobs set state='QUEUED',attempts=0,due=now() where id=$1 and state='MANUAL_REVIEW' returning id",
        b.id,
      );
    if (get && id === "reconcile")
      return {
        summary: await reconcile(),
        requests: await db.rows(
          "select id,state,payment from api_requests where state='UNKNOWN'",
        ),
        pools: await db.rows("select * from supply_pools"),
        jobs: await db.rows(
          "select * from outbox_jobs where state<>'CONFIRMED'",
        ),
        unknown: await db.rows(
          "select id,state from quotes where state in ('UNKNOWN','PAYMENT_PENDING')",
        ),
      };
    if (post && id === "pools")
      return db.rows(
        "update supply_pools set approved=true where id=$1 and credential in(select id from credentials where status='VERIFIED') returning id",
        parts[3],
      );
    if (post && id === "offers")
      return db.rows(
        "update offers set status='PAUSED' where id=$1 returning id",
        parts[3],
      );
    if (post && id === "allocations" && parts[4] === "close") {
      await close(parts[3], true);
      return { state: "CLOSING" };
    }
    if (post && id === "allocations")
      return db.rows(
        "update allocations set state='FROZEN' where id=$1 and state='ACTIVE' returning id",
        parts[3],
      );
  }
  throw new Fault(404, "NOT_FOUND");
}
@Controller()
class Api {
  @All("{*path}") async dispatch(@Req() req: Request, @Res() res: Response) {
    const trace = randomUUID();
    res.set({ "Cache-Control": "no-store", "X-Request-ID": trace });
    try {
      const ip = req.ip || "unknown",
        n = (rates.get(ip) || 0) + 1;
      rates.set(ip, n);
      check(n < 600, 429, "RATE_LIMIT");
      const data = await handle(req, res);
      if (!res.headersSent) {
        check(data !== undefined, 404, "NOT_FOUND");
        res.status(200).json(data);
      }
    } catch (e: any) {
      const status =
        e instanceof Fault
          ? e.status
          : e instanceof z.ZodError || e.code === "22P02"
            ? 422
            : e.code === "23505"
              ? 409
              : 500;
      if (status === 500)
        console.error(
          trace,
          e.name,
          e.code,
          e.stack?.split("\n").find((s: string) => s.includes("/apps/")),
        );
      const code =
        e instanceof Fault
          ? e.message
          : status === 422
            ? "INVALID_PARAMETERS"
            : status === 409
              ? "CONFLICT"
              : "REQUEST_FAILED";
      res.status(status).json({
        error: {
          code,
          message: code.replaceAll("_", " "),
          request_id: trace,
          retryable: status === 429 || status === 503,
        },
      });
    }
  }
}
@Module({ controllers: [Api] })
class App {}
setInterval(() => rates.clear(), 60000).unref();
const app = await NestFactory.create(App, { logger: ["error", "warn"] });
await guard();
await ready();
await app.listen(Number(env.API_PORT || 4000), demo ? "127.0.0.1" : "0.0.0.0");
console.log(
  "Exchange API ready",
  demo ? "local simulation" : "Stellar Testnet",
);
