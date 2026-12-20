import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, transaction, env } from "../../packages/database/index.ts";
import { seal, reveal } from "../../packages/providers/index.ts";
import {
  inspect,
  paid,
  chatCall,
  fingerprint,
  sandbox,
  enabled,
  Upstream,
} from "../../packages/providers/adapter.ts";
import { check, Fault, uuid, atomic } from "../../packages/shared/core.ts";
const modelId = z.string().min(1).max(160);
const ttl = z.coerce
  .number()
  .int()
  .min(60)
  .max(3600)
  .parse(env.EVIDENCE_TTL_SECONDS || 900);
const cap = (p: string, n: string) =>
  p === sandbox
    ? n
    : String(
        [
          BigInt(n),
          BigInt(atomic.parse(env.PILOT_CAP_ATOMIC || "10000000")),
        ].reduce((a, b) => (a < b ? a : b)),
      );
export async function draft(owner: string, body: any, replace?: string) {
  const { provider, secret } = z
    .strictObject({
      provider: z.enum([sandbox, "openrouter"]),
      secret: z.string().regex(/^[!-~]{12,512}$/),
      attest: z.literal(true),
    })
    .parse(body);
  check(
    enabled(provider) &&
      (await db.one(
        "select id from providers where id=$1 and enabled",
        provider,
      )),
    403,
    "PROVIDER_DISABLED",
  );
  const identity = fingerprint(secret);
  const old = await db.one(
    "select id,owner,status from credentials where identity=$1",
    identity,
  );
  check(
    !old || (old.owner === owner && old.status === "VERIFIED"),
    409,
    "DUPLICATE_CREDENTIAL",
  );
  const meta = await inspect(provider, secret);
  check(BigInt(meta.remaining) > 0n, 422, "QUOTA_EXHAUSTED");
  if (replace) {
    check(!old, 409, "DUPLICATE_CREDENTIAL");
    const id = uuid.parse(replace);
    await transaction(async (d) => {
      const pool = await d.one(
        "select * from supply_pools where credential=$1 and owner=$2 for update",
        id,
        owner,
      );
      check(
        !pool ||
          (!BigInt(pool.reserved) &&
            !BigInt(pool.held) &&
            BigInt(pool.available) <= BigInt(cap(provider, meta.remaining))),
        409,
        "POOL_IN_USE_OR_CAP_EXCEEDED",
      );
      const c = await d.one(
        "select * from credentials where id=$1 and owner=$2 and provider=$3 and status<>'REVOKED' for update",
        id,
        owner,
        provider,
      );
      check(c, 404, "CREDENTIAL_NOT_FOUND");
      const revision = c.revision + 1;
      await d.rows(
        "update credentials set identity=$2,secret=$3,revision=$4,domain_ref=$5,quota=$6,status='VERIFIED',permission=$7,reason=null,checked_at=now(),next_check=now()+interval '5 minutes' where id=$1",
        id,
        identity,
        seal(secret, id + owner + provider + ":v" + revision),
        revision,
        meta.domain,
        cap(provider, meta.remaining),
        provider === sandbox ? "APPROVED" : "PENDING_REVIEW",
      );
      await d.rows(
        "update authorization_reviews set expires=least(expires,now()) where credential=$1",
        id,
      );
      if (pool)
        await d.rows(
          "update offers set revision=$2,status='PAUSED',version=version+1 where pool=$1 and status<>'ARCHIVED'",
          pool.id,
          revision,
        );
    });
    return {
      id,
      provider,
      models: meta.models,
      allowance: meta.remaining,
      balance: meta.balance,
      maximum: cap(provider, meta.remaining),
    };
  }
  if (!old && meta.domain) {
    const existing = await db.one(
      "select id,owner,status from credentials where provider=$1 and domain_ref=$2 and status<>'REVOKED'",
      provider,
      meta.domain,
    );
    if (existing) {
      check(
        existing.owner === owner && existing.status === "VERIFIED",
        409,
        "DUPLICATE_CREDENTIAL",
      );
      throw new Fault(409, "USE_EXISTING_POOL_KEY");
    }
  }
  const id = old?.id || randomUUID();
  if (!old)
    await transaction(async (d) => {
      await d.rows("update users set seller=true where id=$1", owner);
      await d.rows(
        "insert into credentials(id,owner,provider,secret,identity,status,quota,domain_ref,revision,checked_at,next_check,permission) values($1,$2,$3,$4,$5,'VERIFIED',$6,$7,1,now(),now()+interval '5 minutes',$8)",
        id,
        owner,
        provider,
        seal(secret, id + owner + provider + ":v1"),
        identity,
        cap(provider, meta.remaining),
        meta.domain,
        provider === sandbox ? "APPROVED" : "PENDING_REVIEW",
      );
    }).catch((e) => {
      if (e.code === "23505") throw new Fault(409, "DUPLICATE_CREDENTIAL");
      throw e;
    });
  return {
    id,
    provider,
    models: meta.models,
    allowance: meta.remaining,
    balance: meta.balance,
    maximum: cap(provider, meta.remaining),
  };
}
export async function evidence(owner: string, id: string, model?: string) {
  const row = await db.one(
    `select r.status,r.reason,r.model,e.details,e.observed,e.expires,c.provider,c.permission,c.status credential,c.quota,
 (c.provider='controlled-demo' or exists(select 1 from authorization_reviews a where a.credential=c.id and a.expires>now() and a.decision='APPROVED' and a.policy_version=pr.policy_version)) authorized
 from credentials c join providers pr on pr.id=c.provider and pr.enabled join verification_runs r on r.credential=c.id and r.revision=c.revision left join verification_evidence e on e.run=r.id where c.id=$1 and c.owner=$2 and ($3::text is null or r.model=$3) order by r.created desc limit 1`,
    uuid.parse(id),
    owner,
    model,
  );
  check(row, 404, "VERIFY_FIRST");
  const valid =
    row.status === "VERIFIED" &&
    row.expires > new Date() &&
    row.credential === "VERIFIED" &&
    BigInt(row.quota) > 0n;
  const x402 = valid && row.permission === "APPROVED" && row.authorized;
  return {
    ...row,
    eligibility: {
      x402,
      bulk: x402 && row.provider === sandbox,
      reasons: [
        ...(!valid ? [row.reason || "VERIFICATION_STALE"] : []),
        ...(!x402 && valid ? ["PERMISSION_REQUIRED"] : []),
        ...(row.provider !== sandbox
          ? ["BALANCE_UNKNOWN", "BULK_CAPACITY_UNVERIFIED"]
          : []),
      ],
    },
  };
}
