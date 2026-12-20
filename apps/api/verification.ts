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
