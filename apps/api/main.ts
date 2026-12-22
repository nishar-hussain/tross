import "reflect-metadata";
import {
  weather,
  weatherPath,
  speechPath,
} from "../../packages/shared/service.ts";
import { reviews, submit, resolveReview, version } from "./trust.ts";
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
  token,
  ready,
  prepare,
  match,
  pass,
  sendOnce,
  checkDeal,
} from "../../packages/stellar/index.ts";
import { activate, reconcile, close } from "./accounting.ts";
import { session, sessionHash, login, auth, validateOrigin } from "./auth.ts";
import { checkCredits, draft, verifyModel, evidence } from "./verification.ts";
import { enabled, sandbox } from "../../packages/providers/adapter.ts";
import { registry, publication } from "./listings.ts";
import {
  fixtureMode,
  commit,
  book,
  reserve,
  publicOffer,
  recheck,
} from "./market.ts";
import { gateway } from "./gateway.ts";
const rates = new Map<string, number>();
const scopes = z.strictObject({
  mode: z.enum(["x402", "allocation", "both"]).optional(),
  models: z.array(z.string()).optional(),
  budgetAtomic: atomic.optional(),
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
  if (
    post &&
    (p === "/v1/chat/completions" || p === weatherPath || p === speechPath)
  ) {
    await gateway(req, res);
    return;
  }
  check(
    req.path.startsWith("/api/v1/") || p === "/v1/models",
    404,
    "NOT_FOUND",
  );
  if (!get) check(origin || req.get("X-Orbit") === "1", 403, "CSRF");
  if (get && (p === "/v1/models" || p === "/providers")) {
    const rows = await book(),
      unique = Array.from(new Map(rows.map((o) => [o.model, o])).values());
    if (p === "/v1/models")
      return {
        object: "list",
        data: unique.map((o) => ({
          id: o.model,
          object: "model",
          owned_by: o.provider,
        })),
      };
    return {
      simulation: demo,
      capabilities: (
        await db.rows(
          "select p.id,p.config_version,p.policy_version,v.capabilities from providers p join provider_config_versions v on v.provider=p.id and v.version=p.config_version where p.enabled",
        )
      ).filter((r) => enabled(r.id)),
      listingRegistry: fixtureMode ? null : registry.contractId(),
      settlementAsset: token,
      treasury,
      registry: (
        await db.rows(
          "select id from providers where enabled and registry_config is not null",
        )
      )
        .map((x) => x.id)
        .filter(enabled),
      models: unique.map(
        ({ model, input_rate, output_rate, version, price_at }) => ({
          model,
          input_rate,
          output_rate,
          version,
          price_at,
        }),
      ),
      providers: Array.from(new Set(rows.map((o) => o.provider)), (id) => ({
        id,
      })),
    };
  }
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
      offers: offers.map(publicOffer),
      available: [
        ...new Map(
          offers
            .filter((o) => o.provider === sandbox)
            .map((o) => [o.pool, BigInt(o.available)]),
        ).values(),
      ]
        .reduce((a, b) => a + b, 0n)
        .toString(),
    };
  }
  if (post && p === "/routes/preview") {
    const result = rank(
      await book(),
      policy.parse(b.policy),
      b.mode || "x402",
      128,
      128,
      b.quantity && atomic.parse(b.quantity),
    );
    return { ...result, ranked: result.ranked.map(publicOffer) };
  }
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
      "select r.* from request_receipts r join api_keys k on k.id=r.key where r.id=$1 and k.hash=$2 and not k.revoked and (k.expires is null or k.expires>now())",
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
      method + " " + parts[1] + (id === "credentials" ? "/credentials" : ""),
      uuid.safeParse(id).success ? id : null,
    );
  if (p === "/providers/requests" && get)
    return db.rows(
      "select id,status,reason,name,created from provider_submissions where requester=$1 order by created desc limit 50",
      owner,
    );
  if (p === "/providers/requests" && post) return submit(owner, b);
  if (get && p.startsWith("/providers/requests/"))
    return db.one(
      "select id,status,reason,name,created from provider_submissions where requester=$1 and id=$2",
      owner,
      uuid.parse(parts[3]),
    );
  if (post && p === "/seller/monitoring/revoke") {
    const v = z.strictObject({ credential: uuid, model: z.string() }).parse(b);
    return db.rows(
      "update probe_consents v set revoked=now() from credentials c where v.credential=c.id and c.owner=$1 and c.id=$2 and v.model=$3 and v.revoked is null returning v.id",
      owner,
      v.credential,
      v.model,
    );
  }
  if (get && p === "/seller/trust")
    return db.rows(
      `select distinct on (r.credential,r.model) r.credential,r.model,r.id,(select remaining from probe_consents where credential=c.id and revision=c.revision and model=r.model and revoked is null and expires>now()) monitoring,r.status,r.reason,r.charged,r.budget,r.created,r.dispatched,r.revision,s.checks,s.grade,s.score,s.expires,e.details->>'balance' balance,e.details->>'allowance' allowance from verification_runs r join credentials c on c.id=r.credential and c.revision=r.revision left join verification_snapshots s on s.run=r.id left join verification_evidence e on e.run=r.id where c.owner=$1 order by r.credential,r.model,r.created desc`,
      owner,
    );
  if (get && p === "/seller/probes")
    return db.rows(
      "select r.model,r.created,r.status,r.reason,r.charged,r.budget,r.dispatched from verification_runs r join credentials c on c.id=r.credential where c.owner=$1 order by r.created desc limit 100",
      owner,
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
    if (id === "credentials" && post) {
      const count = await db.one(
        "select count(*) n from audit_events where actor=$1 and action='POST seller/credentials' and created>now()-interval '1 minute'",
        owner,
      );
      check(+count.n <= 24, 429, "VERIFICATION_LIMIT");
    }
    if (id === "credentials") {
      if (post && p === "/seller/credentials/credits")
        return checkCredits(owner, b);
      if (post && !parts[4]) return draft(owner, b, sub);
      if (post && parts[4] === "verify") {
        const result = await verifyModel(
          owner,
          sub,
          b,
          false,
          req.get("Idempotency-Key"),
        );
        if (b.async) res.status(202).json(result);
        return result;
      }
      if (get && parts[4] === "verification")
        return evidence(
          owner,
          sub,
          req.query.model as string,
          req.query.run as string,
        );
    }
    if (del && id === "credentials" && sub)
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
      return db.rows(
        "select p.*,c.provider,c.permission,c.reason from supply_pools p join credentials c on c.id=p.credential where p.owner=$1",
        owner,
      );
    if (post && id === "pools") {
      const v = z
        .strictObject({
          credentialId: uuid,
          capacity: atomic,
          expiresAt: expiry,
          dailyCapRefAtomic: atomic.optional(),
        })
        .parse(b);
      const pool = await db.one(
        "insert into supply_pools(owner,credential,capacity,available,expires,approved,daily_cap) select owner,id,$3,$3,$4,true,$5 from credentials where id=$1 and owner=$2 and quota>=$3 and revision>0 and checked_at>now()-interval '15 minutes' and status='VERIFIED' returning *",
        v.credentialId,
        owner,
        v.capacity,
        v.expiresAt,
        v.dailyCapRefAtomic || v.capacity,
      );
      check(pool, 422, "VERIFIED_CAP_EXCEEDED");
      return pool;
    }
    if (get && id === "offers") {
      const listed = new Map((await book()).map((o) => [o.id, o]));
      const rows = await db.rows(
        "select o.*,p.available,p.held,p.reserved,p.consumed,p.approved,c.reason credential_reason from offers o join supply_pools p on o.pool=p.id join credentials c on c.id=p.credential where o.owner=$1",
        owner,
      );
      return rows.map((o) => ({
        ...o,
        listed: listed.has(o.id),
        trust: listed.get(o.id)?.trust,
        verified_at: listed.get(o.id)?.verified_at,
      }));
    }
    if (
      post &&
      id === "offers" &&
      sub &&
      ["prepare", "submit"].includes(parts[4])
    ) {
      const input = z
        .strictObject({ xdr: z.string().max(32768).optional() })
        .parse(b);
      return publication(owner, u.wallet, uuid.parse(sub), parts[4], input.xdr);
    }
    if (post && id === "offers" && !sub) {
      const v = z
        .strictObject({
          poolId: uuid,
          providerModelId: z.string(),
          label: z.string().trim().min(1).max(40),
          multiplierBps: z.int().min(500).max(10000),
          allowPayPerUse: z.boolean(),
          allowBulk: z.boolean(),
          minBulkRefAtomic: atomic.default("1"),
          dailyCapRefAtomic: atomic,
          expiresAt: expiry,
        })
        .parse(b);
      check(v.allowBulk || v.allowPayPerUse, 422, "MODE_REQUIRED");
      return transaction(async (d) => {
        const c = await d.one(
          "select c.*,p.available,p.held,p.reserved from supply_pools p join credentials c on c.id=p.credential where p.id=$1 and p.owner=$2 and p.expires>=$3 and p.approved for update",
          v.poolId,
          owner,
          v.expiresAt,
        );
        check(c && enabled(c.provider), 422, "POOL_UNAVAILABLE");
        check(
          !v.allowBulk ||
            (c.provider === sandbox && v.providerModelId !== weather),
          422,
          "BULK_CAPACITY_UNVERIFIED",
        );
        check(
          BigInt(c.available) + BigInt(c.held) + BigInt(c.reserved) <=
            BigInt(c.quota),
          422,
          "VERIFIED_CAP_EXCEEDED",
        );
        await d.rows(
          "insert into models(id) values($1) on conflict do nothing",
          v.providerModelId,
        );
        await d.rows(
          "insert into provider_models values($1,$2) on conflict do nothing",
          c.provider,
          v.providerModelId,
        );
        const o = await d.one(
          "insert into offers(owner,pool,model,label,bps,live,bulk,minimum,cap,expires,revision) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *",
          owner,
          v.poolId,
          v.providerModelId,
          v.label,
          v.multiplierBps,
          v.allowPayPerUse,
          v.allowBulk,
          v.minBulkRefAtomic,
          v.dailyCapRefAtomic,
          v.expiresAt,
          c.revision,
        );
        check((await book(d, o.id, true)).length, 422, "VERIFICATION_STALE");
        if (!fixtureMode)
          return d.one(
            "update offers set status='DRAFT' where id=$1 returning *",
            o.id,
          );
        return o;
      });
    }
    if (patch && id === "offers") {
      check(
        fixtureMode || b.multiplierBps === undefined,
        409,
        "NEW_SIGNATURE_REQUIRED",
      );
      z.strictObject({
        multiplierBps: z.int().min(500).max(10000).optional(),
        status: z.enum(["ACTIVE", "PAUSED", "ARCHIVED"]).optional(),
      }).parse(b);
      return transaction(async (d) => {
        const updated = await d.one(
          "update offers set bps=coalesce($3,bps),status=coalesce($4,status),version=version+1 where id=$1 and owner=$2 and status in ('ACTIVE','PAUSED') returning *",
          sub,
          owner,
          b.multiplierBps,
          b.status,
        );
        if (updated?.status === "ACTIVE")
          check((await book(d, sub)).length, 422, "VERIFICATION_STALE");
        return updated;
      });
    }
    if (post && id === "offers" && parts[4] === "close")
      return db.rows(
        "update offers set status='ARCHIVED' where id=$1 and owner=$2 and status<>'SUBMITTED' returning id",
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
    await recheck(db, q);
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
      `select * from request_receipts where buyer=$1 and ($2::uuid is null or id=$2) order by created desc limit 100`,
      owner,
      id,
    );
  if (parts[1] === "admin") {
    check(
      u.admin ||
        (u.reviewer &&
          ((get && p === "/admin/verification/reviews") ||
            (post && id === "providers" && parts[4] === "config-versions"))),
    );
    if (get && p === "/admin/verification/reviews") {
      const report = await reviews();
      return u.admin ? report : { proposals: report.proposals };
    }
    if (post && ["incidents", "submissions"].includes(id))
      return resolveReview(id, parts[3], owner, b);
    if (post && id === "providers" && parts[4] === "config-versions")
      return version(parts[3], owner, b);
    if (post && id === "providers")
      return db.rows(
        "update providers set enabled=$2 where id=$1 returning id,enabled",
        parts[3],
        z.boolean().parse(b.enabled),
      );
    if (post && id === "verification" && parts[4] === "review") {
      const v = z
        .strictObject({
          decision: z.enum(["APPROVED", "REJECTED"]),
          model: z.string().min(1).max(160),
          revision: z.int().positive(),
          control: z.string().regex(/^[A-Za-z0-9_-]{3,80}$/),
          fundingException: z.boolean(),
          tier: z.string().max(64).optional(),
          evidence: z.string().regex(/^[A-Za-z0-9_-]{3,80}$/),
          expires: expiry,
        })
        .parse(b);
      return transaction(async (d) => {
        check(
          v.expires <= new Date(Date.now() + 30 * 86400000) &&
            (v.decision === "REJECTED" || v.fundingException),
          422,
          "REVIEW_REQUIRED",
        );
        const c = await d.one(
          "update credentials set permission=$2 where id=$1 and owner<>$3 and provider in ('openrouter','elevenlabs') and status='VERIFIED' and revision=$4 and exists(select 1 from verification_runs r where r.credential=credentials.id and r.model=$5 and r.revision=$4 and r.status='VERIFIED') returning id,provider",
          uuid.parse(parts[3]),
          v.decision,
          owner,
          v.revision,
          v.model,
        );
        check(c);
        if (c.provider === "elevenlabs" && v.decision === "APPROVED") {
          const latest = await d.one(
            "select e.details->>'tier' tier from verification_runs r join verification_evidence e on e.run=r.id where r.credential=$1 and r.revision=$2 and r.model=$3 and r.status='VERIFIED' order by r.created desc limit 1",
            c.id,
            v.revision,
            v.model,
          );
          check(v.tier && latest?.tier === v.tier, 409, "SUBSCRIPTION_CHANGED");
        }
        return d.one(
          "insert into authorization_reviews(credential,reviewer,decision,evidence_ref,policy_version,expires,revision,model,control_ref,funding_exception,config_version,subscription_tier) select $1,$2,$3,$4,policy_version,$5,$6,$7,$8,$9,config_version,$11 from providers where id=$10 and enabled returning id",
          c.id,
          owner,
          v.decision,
          v.evidence,
          v.expires,
          v.revision,
          v.model,
          v.control,
          v.fundingException,
          c.provider,
          c.provider === "elevenlabs" ? v.tier : null,
        );
      });
    }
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
        reviews: await reviews(),
        verification: await db.rows(
          "select distinct on(c.id,r.model) c.id,c.provider,c.permission,c.status,c.reason,c.checked_at,c.revision,r.model,e.details->>'tier' tier from credentials c join verification_runs r on r.credential=c.id and r.revision=c.revision and r.status='VERIFIED' join verification_evidence e on e.run=r.id where c.provider in ('openrouter','elevenlabs') order by c.id,r.model,r.created desc",
        ),
        metrics: await db.rows(
          "select status,reason,count(*) from verification_runs group by status,reason",
        ),
        liabilities: await db.rows(
          "select kind,state,count(*),min(due) oldest from outbox_jobs group by kind,state",
        ),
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
    if (post && id === "offers" && parts[4] === "restore")
      return db.rows(
        "update offers set reason=null where id=$1 and reason='ADMIN_SUSPENDED' returning id",
        parts[3],
      );
    if (post && id === "offers")
      return db.rows(
        "update offers set status='PAUSED',reason='ADMIN_SUSPENDED' where id=$1 returning id",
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
await app.listen(
  Number(env.API_PORT || 4000),
  demo || ["localhost", "127.0.0.1"].includes(new URL(env.WEB_ORIGIN!).hostname)
    ? "127.0.0.1"
    : "0.0.0.0",
);
console.log(
  "Exchange API ready",
  demo ? "local simulation" : "Stellar Testnet",
);
