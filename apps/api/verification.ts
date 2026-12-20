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
export async function verifyModel(
  owner: string,
  id: string,
  body: any,
  recovery = false,
) {
  const { model } = z
    .strictObject({ model: modelId, consent: z.literal(true) })
    .parse(body);
  const { c, run } = await transaction(async (d) => {
    const c = await d.one(
      "select c.* from credentials c join providers pr on pr.id=c.provider and pr.enabled where c.id=$1 and c.owner=$2 and c.status='VERIFIED' for update of c",
      uuid.parse(id),
      owner,
    );
    check(c, 404, "INVALID_PROVIDER_KEY");
    const outstanding = await d.one(
      "select reserved+held n from supply_pools where credential=$1 for update",
      id,
    );
    check(
      !outstanding || BigInt(outstanding.n) === 0n,
      409,
      "OBLIGATIONS_ACTIVE",
    );
    const recent = await d.one(
      "select status,model from verification_runs where credential=$1 and revision=$2 and (created>now()-interval '10 seconds' or (status='PROBING' and created>now()-interval '1 minute')) order by created desc limit 1",
      id,
      c.revision,
    );
    if (!recovery && recent?.status === "VERIFIED" && recent.model === model)
      return { c, run: null };
    check(!recent, 429, "PROBE_COOLDOWN");
    check(
      recovery ||
        !(await d.one(
          "select 1 from offer_health h join offers o on o.id=h.offer join supply_pools p on p.id=o.pool where p.credential=$1 and o.model=$2 and h.blocked>now()",
          id,
          model,
        )),
      429,
      "COOLDOWN",
    );
    return {
      c,
      run: await d.one(
        "insert into verification_runs(credential,revision,model,status) values($1,$2,$3,'PROBING') returning id",
        id,
        c.revision,
        model,
      ),
    };
  });
  if (!run) return evidence(owner, id, model);
  try {
    const key = reveal(c),
      meta = await inspect(c.provider, key),
      m = paid(meta.models, model);
    check(BigInt(meta.remaining) > 0n, 422, "QUOTA_EXHAUSTED");
    await chatCall(
      c.provider,
      key,
      m,
      [{ role: "user", content: "Reply OK" }],
      16,
    );
    const after = await inspect(c.provider, key),
      controlled = c.provider === sandbox;
    check(
      after.domain === c.domain_ref && BigInt(after.remaining) > 0n,
      422,
      "QUOTA_EXHAUSTED",
    );
    await transaction(async (d) => {
      check(
        await d.one(
          "update credentials set quota=$2,checked_at=now(),reason=null,next_check=now()+interval '5 minutes' where id=$1 and status='VERIFIED' and revision=$3 returning id",
          id,
          cap(c.provider, after.remaining),
          c.revision,
        ),
      );
      await d.rows(
        "update verification_runs set status='VERIFIED',finished=now() where id=$1",
        run.id,
      );
      await d.rows(
        "insert into verification_evidence(run,source,details,expires) values($1,$2,$3,now()+make_interval(secs=>$4))",
        run.id,
        controlled ? "PLATFORM_CONTROLLED" : "PROVIDER_API",
        {
          ...m,
          allowance: after.remaining,
          balance: after.balance,
          funding: controlled ? "SANDBOX" : "UNKNOWN",
          isolation: controlled ? "CONTROLLED" : "UNKNOWN",
        },
        ttl,
      );
      await d.rows(
        "update offer_health set blocked=null,failures=0 where offer in(select o.id from offers o join supply_pools p on p.id=o.pool where p.credential=$1 and o.model=$2)",
        id,
        model,
      );
      await d.rows(
        "update offers set reason=null where reason is distinct from 'ADMIN_SUSPENDED' and pool in(select id from supply_pools where credential=$1) and model=$2",
        id,
        model,
      );
    });
  } catch (e) {
    const reason = e instanceof Fault ? e.message : "VERIFICATION_FAILED";
    await db.rows(
      "update verification_runs set status='FAILED',reason=$2,finished=now() where id=$1",
      run.id,
      reason,
    );
    await pause(id, reason);
    throw e;
  }
  return evidence(owner, id, model);
}
async function pause(id: string, reason: string) {
  if (
    [
      "AUTH_INVALID",
      "ACCESS_DENIED",
      "QUOTA_EXHAUSTED",
      "RESTRICTED_PAID_KEY_REQUIRED",
    ].includes(reason)
  )
    await db.rows(
      "update credentials set reason=$2,status='INVALID' where id=$1 and status='VERIFIED'",
      id,
      reason,
    );
}
