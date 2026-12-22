import { weather, speech, characters } from "../../packages/shared/service.ts";
import { trust } from "./trust.ts";
import { units } from "../../packages/shared/core.ts";
import { estimate } from "../../packages/providers/index.ts";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, transaction, env } from "../../packages/database/index.ts";
import { seal, reveal } from "../../packages/providers/index.ts";
import {
  readSpeechCredits,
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
const providerKey = z.string().regex(/^[!-~]{12,512}$/);
export async function checkCredits(owner: string, body: unknown) {
  const input = z
    .union([
      z.strictObject({ secret: providerKey }),
      z.strictObject({ credential: uuid }),
    ])
    .parse(body);
  check(
    enabled("elevenlabs") &&
      (await db.one(
        "select id from providers where id='elevenlabs' and enabled",
      )),
    403,
    "PROVIDER_DISABLED",
  );
  if ("secret" in input) return readSpeechCredits(input.secret);
  const saved = await db.one(
    "select * from credentials where id=$1 and owner=$2 and provider='elevenlabs' and status='VERIFIED'",
    input.credential,
    owner,
  );
  check(saved, 404, "CREDENTIAL_NOT_FOUND");
  return readSpeechCredits(reveal(saved));
}
export async function draft(owner: string, body: any, replace?: string) {
  const { provider, secret } = z
    .strictObject({
      provider: z.enum([sandbox, "openrouter", "elevenlabs"]),
      secret: providerKey,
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
  const identity = fingerprint(provider + ":" + secret);
  const old = await db.one(
    "select id,owner,status from credentials where identity in ($1,$2) and provider=$3",
    identity,
    fingerprint(secret),
    provider,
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
          "update offers set revision=$2,status=case when status in ('DRAFT','SUBMITTED') then status else 'PAUSED' end,version=version+1 where pool=$1 and status<>'ARCHIVED'",
          pool.id,
          revision,
        );
    });
    return {
      id,
      provider,
      revision: (
        await db.one("select revision from credentials where id=$1", id)
      ).revision,
      models: meta.models,
      remainingCharacters:
        "remainingCharacters" in meta ? meta.remainingCharacters : undefined,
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
    revision: (await db.one("select revision from credentials where id=$1", id))
      .revision,
    models: meta.models,
    remainingCharacters:
      "remainingCharacters" in meta ? meta.remainingCharacters : undefined,
    allowance: meta.remaining,
    balance: meta.balance,
    maximum: cap(provider, meta.remaining),
  };
}
export async function evidence(
  owner: string,
  id: string,
  model?: string,
  runId?: string,
) {
  const row = await db.one(
    `select r.id run_id,r.charged,r.budget,r.status,r.reason,r.model,r.config_version=pr.config_version and r.policy_version=pr.policy_version as current_config,c.checked_at,c.revision,c.id,c.owner,pr.config_version,pr.policy_version,e.details,e.observed,e.expires,vs.expires snapshot_expires,vs.grade,vs.score,vs.checks,c.provider,c.permission,c.status credential,c.quota,
 (c.provider='controlled-demo' or exists(select 1 from authorization_reviews a where a.credential=c.id and a.expires>now() and a.decision='APPROVED' and a.policy_version=pr.policy_version)) authorized
 from credentials c join providers pr on pr.id=c.provider and pr.enabled join verification_runs r on r.credential=c.id and r.revision=c.revision left join verification_evidence e on e.run=r.id left join verification_snapshots vs on vs.run=r.id where c.id=$1 and c.owner=$2 and ($3::text is null or r.model=$3) and ($4::uuid is null or r.id=$4) order by r.created desc limit 1`,
    uuid.parse(id),
    owner,
    model,
    runId && uuid.parse(runId),
  );
  check(row, 404, "VERIFY_FIRST");
  const assessment = await trust(db, row, row.model, row.details?.tier);
  const blocked = await db.one(
    "select 1 from offers o join supply_pools p on p.id=o.pool left join offer_health h on h.offer=o.id where p.credential=$1 and o.model=$2 and o.status<>'ARCHIVED' and (o.reason is not null or h.blocked>now() or exists(select 1 from integrity_incidents i where i.offer=o.id and i.resolved is null))",
    id,
    row.model,
  );
  const valid =
    !blocked &&
    row.current_config &&
    enabled(row.provider) &&
    row.checked_at > new Date(Date.now() - 300000) &&
    row.status === "VERIFIED" &&
    row.expires > new Date() &&
    row.snapshot_expires > new Date() &&
    row.grade &&
    row.credential === "VERIFIED" &&
    BigInt(row.quota) > 0n;
  const x402 = Boolean(
    valid &&
    row.permission === "APPROVED" &&
    assessment.authorized &&
    row.grade === assessment.grade &&
    row.checks?.authorization === "PASS" &&
    (row.provider === sandbox || row.checks.review === assessment.review),
  );
  return {
    ...row,
    expires:
      row.snapshot_expires && row.expires
        ? new Date(Math.min(+row.snapshot_expires, +row.expires))
        : null,
    authorized: assessment.authorized,
    grade: x402
      ? assessment.grade
      : row.status === "FAILED"
        ? "REJECTED"
        : row.status === "VERIFIED" && !valid
          ? "SUSPENDED"
          : "PENDING",
    score: x402 ? assessment.score : null,
    eligibility: {
      x402,
      bulk: x402 && row.provider === sandbox && row.model !== weather,
      reasons: [
        ...(!valid ? [row.reason || "VERIFICATION_STALE"] : []),
        ...(!x402 && valid
          ? [
              assessment.authorized
                ? "REVERIFY_REQUIRED"
                : "PERMISSION_REQUIRED",
            ]
          : []),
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
  idem = randomUUID() as string,
) {
  const {
    model,
    budget,
    monitor,
    expectedCredentialRevision,
    async: queued,
  } = z
    .strictObject({
      model: modelId,
      consent: z.literal(true),
      budget: atomic.optional(),
      monitor: z
        .string()
        .regex(/^(0|[1-9]\d{0,8})$/)
        .default("0"),
      expectedCredentialRevision: z.int().positive().optional(),
      async: z.boolean().default(false),
    })
    .parse(body);
  const { c, run, replay } = await transaction(async (d) => {
    uuid.parse(id);
    await d.one("select id from users where id=$1 for update", owner);
    const outstanding = await d.one(
      "select reserved+held n from supply_pools where credential=$1 and owner=$2 for update",
      id,
      owner,
    );
    const c = await d.one(
      "select c.*,pr.config_version,pr.policy_version from credentials c join providers pr on pr.id=c.provider and pr.enabled where c.id=$1 and c.owner=$2 and c.status='VERIFIED' for update of c",
      uuid.parse(id),
      owner,
    );
    check(c, 404, "INVALID_PROVIDER_KEY");
    check(
      enabled(c.provider) &&
        (!expectedCredentialRevision ||
          c.revision === expectedCredentialRevision),
      409,
      "REVISION_CHANGED",
    );
    check(
      c.provider === sandbox ||
        (budget && expectedCredentialRevision && queued),
      422,
      "PROBE_CONSENT_REQUIRED",
    );
    const prior = await d.one(
      "select * from verification_runs where credential=$1 and idem=$2",
      id,
      z.string().min(1).max(160).parse(idem),
    );
    if (prior) {
      check(
        prior.revision === c.revision &&
          prior.model === model &&
          prior.monitor === monitor &&
          prior.budget === (budget || "100000"),
        409,
        "PAYLOAD_CHANGED",
      );
      return { c, run: prior, replay: true };
    }
    const attempts = await d.one(
      "select count(*)::int n from verification_runs r join credentials x on x.id=r.credential where x.owner=$1 and not r.automatic and r.created>now()-interval '10 minutes'",
      owner,
    );
    check(recovery || attempts.n < 5, 429, "PROBE_BUDGET_EXCEEDED");
    check(
      !outstanding || BigInt(outstanding.n) === 0n,
      409,
      "OBLIGATIONS_ACTIVE",
    );
    const recent = await d.one(
      "select status,model from verification_runs where credential=$1 and revision=$2 and (created>now()-interval '10 seconds' or status in ('QUEUED','PROBING')) order by created desc limit 1",
      id,
      c.revision,
    );
    if (
      !queued &&
      !recovery &&
      recent?.status === "VERIFIED" &&
      recent.model === model
    )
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
    let permission;
    if (recovery) {
      permission = await d.one(
        "select * from probe_consents where credential=$1 and model=$2 and revision=$3 and config_version=$4 and policy_version=$5 and revoked is null and expires>now() and remaining>0 for update",
        id,
        model,
        c.revision,
        c.config_version,
        c.policy_version,
      );
      check(permission, 409, "MONITORING_DISABLED");
    } else {
      await d.rows(
        "update probe_consents set revoked=now() where credential=$1 and model=$2 and revoked is null",
        id,
        model,
      );
      permission = await d.one(
        "insert into probe_consents(credential,revision,model,config_version,policy_version,per_check,remaining,expires,due) values($1,$2,$3,$4,$5,$6,$7,now()+interval '24 hours',now()+make_interval(secs=>$8)) returning id",
        id,
        c.revision,
        model,
        c.config_version,
        c.policy_version,
        budget || "100000",
        monitor,
        Math.floor(Math.min(ttl, 900) * 0.75),
      );
    }
    return {
      c,
      run: await d.one(
        "insert into verification_runs(credential,revision,model,status,config_version,policy_version,idem,budget,automatic,consent_until,consent_id,monitor,inline_only) values($1,$2,$3,'QUEUED',$4,$5,$6,$7,$8,now()+interval '5 minutes',$9,$10,$11) returning *",
        id,
        c.revision,
        model,
        c.config_version,
        c.policy_version,
        idem,
        budget || "100000",
        recovery,
        permission.id,
        monitor,
        !queued,
      ),
    };
  });
  if (!run) return evidence(owner, id, model);
  if (queued)
    return {
      run_id: run.id,
      state: run.status,
      poll: "seller/credentials/" + id + "/verification?run=" + run.id,
    };
  if (!replay) await processProbe(run.id);
  return evidence(owner, id, model, run.id);
}
export async function processProbe(target?: string) {
  const run = await db.one(
    `update verification_runs set status='PROBING',lease_until=now()+interval '2 minutes' where id=(select id from verification_runs where status='QUEUED' and (($1::uuid is null and not inline_only) or id=$1) order by created limit 1 for update skip locked) returning *`,
    target,
  );
  if (!run) return;
  const { credential: id, model } = run;
  const c = await db.one(
    `select c.*,pr.config_version,pr.policy_version,v.capabilities from credentials c join providers pr on pr.id=c.provider and pr.enabled join provider_config_versions v on v.provider=pr.id and v.version=pr.config_version where c.id=$1 and c.revision=$2 and pr.config_version=$3 and pr.policy_version=$4 and c.status='VERIFIED'`,
    id,
    run.revision,
    run.config_version,
    run.policy_version,
  );
  if (!c || run.consent_until <= new Date()) {
    await db.rows(
      "update verification_runs set status='FAILED',reason='VERIFICATION_STALE',finished=now() where id=$1",
      run.id,
    );
    return;
  }
  try {
    const key = reveal(c),
      meta = await inspect(c.provider, key),
      m = paid(meta.models, model);
    check(BigInt(meta.remaining) > 0n, 422, "QUOTA_EXHAUSTED");
    const prompt = [
      {
        role: "user",
        content:
          model === speech
            ? "Hello Tross"
            : model === weather
              ? ["Mumbai", "Jakarta", "Kuala Lumpur"][
                  Math.floor(Math.random() * 3)
                ]
              : ["Reply OK", "Say hello", "Reply with yes"][
                  Math.floor(Math.random() * 3)
                ],
      },
    ];
    const bound = units(
      m,
      model === speech ? characters(prompt[0].content) : estimate(prompt),
      16,
    );
    check(
      bound <= BigInt(run.budget) &&
        bound <= BigInt(c.capabilities.maxProbeAtomic || 100000) &&
        bound <= BigInt(meta.remaining),
      422,
      "PROBE_BUDGET_EXCEEDED",
    );
    await transaction(async (d) => {
      check(
        await d.one(
          "select id from providers where id=$1 and enabled and config_version=$2 and policy_version=$3 for share",
          c.provider,
          c.config_version,
          c.policy_version,
        ),
        409,
        "VERIFICATION_STALE",
      );
      check(
        await d.one(
          "update probe_consents set remaining=remaining-$2 where id=$1 and remaining>=$2 and per_check>=$3 and revoked is null and expires>now() returning id",
          run.consent_id,
          run.automatic ? String(bound) : "0",
          String(bound),
        ),
        422,
        "PROBE_BUDGET_EXCEEDED",
      );
      check(
        await d.one(
          "update verification_runs r set dispatched=now() from credentials c where r.id=$1 and c.id=r.credential and c.revision=r.revision and c.status='VERIFIED' and r.status='PROBING' and r.dispatched is null and r.consent_until>now() returning r.id",
          run.id,
        ),
        409,
        "VERIFICATION_STALE",
      );
    });
    const usage = await chatCall(c.provider, key, m, prompt, 16);
    if (
      c.provider === sandbox &&
      model !== weather &&
      usage.text !== "Controlled sandbox response"
    )
      throw new Upstream("INTEGRITY_FAILURE", true);
    if (run.automatic)
      await db.rows(
        "update probe_consents set remaining=remaining+$2::numeric where id=$1",
        run.consent_id,
        String(bound - BigInt(usage.actual)),
      );
    await db.rows(
      "update verification_runs set charged=$2 where id=$1",
      run.id,
      usage.actual,
    );
    const after = await inspect(c.provider, key),
      controlled = c.provider === sandbox;
    check(
      after.domain === c.domain_ref && BigInt(after.remaining) > 0n,
      422,
      "QUOTA_EXHAUSTED",
    );
    const tier = "tier" in after ? after.tier : undefined;
    check(
      tier === ("tier" in meta ? meta.tier : undefined),
      409,
      "SUBSCRIPTION_CHANGED",
    );
    const funding = controlled
      ? "SANDBOX"
      : tier === "free"
        ? "FREE_PLAN"
        : "UNKNOWN";
    const current = paid(after.models, model);
    check(
      current.input_rate === m.input_rate &&
        current.output_rate === m.output_rate,
      409,
      "PRICE_CHANGED",
    );
    await transaction(async (d) => {
      check(
        await d.one(
          "select id from providers where id=$1 and enabled and config_version=$2 and policy_version=$3 for share",
          c.provider,
          c.config_version,
          c.policy_version,
        ),
        409,
        "VERIFICATION_STALE",
      );
      check(
        await d.one(
          "select id from verification_runs where id=$1 and status='PROBING' and lease_until>now() for update",
          run.id,
        ),
        409,
        "LEASE_EXPIRED",
      );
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
          tier,
          remainingCharacters:
            "remainingCharacters" in after
              ? after.remainingCharacters
              : undefined,
          allowance: after.remaining,
          balance: after.balance,
          funding,
          isolation: controlled ? "CONTROLLED" : "UNKNOWN",
        },
        ttl,
      );
      const decision = await trust(d, c, model, tier);
      await d.rows(
        "insert into verification_snapshots(run,credential,revision,model,grade,checks,expires,score) values($1,$2,$3,$4,$5,$6,least(now()+make_interval(secs=>$7),$8::timestamptz),$9)",
        run.id,
        id,
        c.revision,
        model,
        decision.grade,
        {
          credential: "PASS",
          service: "PASS",
          pricing: "PASS",
          provider: "PASS",
          health: "PASS",
          funding,
          balance: controlled ? "SANDBOX_QUOTA" : "UNKNOWN",
          isolation: controlled ? "PASS" : "UNKNOWN",
          authorization: decision.authorized ? "PASS" : "UNKNOWN",
          control: decision.authorized ? "PASS" : "UNKNOWN",
          review: decision.review,
          trust: decision,
        },
        Math.min(ttl, 900),
        decision.permissionExpiry,
        decision.score,
      );
      await d.rows(
        "update offer_health set blocked=null,failures=0 where offer in(select o.id from offers o join supply_pools p on p.id=o.pool where p.credential=$1 and o.model=$2)",
        id,
        model,
      );
      await d.rows(
        "update offers set reason=null where reason is distinct from 'ADMIN_SUSPENDED' and not exists(select 1 from integrity_incidents where offer=offers.id and resolved is null) and pool in(select id from supply_pools where credential=$1) and model=$2",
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
    if (reason === "INTEGRITY_FAILURE") {
      await db.rows(
        "insert into integrity_incidents(offer,reason) select o.id,$3 from offers o join supply_pools p on p.id=o.pool where p.credential=$1 and o.model=$2 and o.revision=$4 and o.status<>'ARCHIVED'",
        id,
        model,
        reason,
        c.revision,
      );
    }
    await pause(id, reason, c.revision);
    throw e;
  }
  return evidence(c.owner, id, model, run.id);
}
async function pause(id: string, reason: string, revision: number) {
  if (
    [
      "AUTH_INVALID",
      "ACCESS_DENIED",
      "QUOTA_EXHAUSTED",
      "RESTRICTED_PAID_KEY_REQUIRED",
    ].includes(reason)
  )
    await db.rows(
      "update credentials set reason=$2,status='INVALID' where id=$1 and status='VERIFIED' and revision=$3",
      id,
      reason,
      revision,
    );
}
export async function refresh() {
  const due = await db.one(
    `update probe_consents set due=now()+make_interval(secs=>$1+random()*10) where id=(select v.id from probe_consents v join credentials c on c.id=v.credential and c.revision=v.revision join supply_pools p on p.credential=c.id join offers o on o.pool=p.id and o.model=v.model left join offer_health h on h.offer=o.id join lateral(select status,reason from verification_runs where credential=v.credential and revision=v.revision and model=v.model order by created desc limit 1) last_run on true where v.revoked is null and v.expires>now() and v.remaining>0 and p.held+p.reserved=0 and c.status='VERIFIED' and o.status='ACTIVE' and o.expires>now() and (last_run.status='VERIFIED' or last_run.reason in ('TRANSIENT','RATE_LIMITED')) and ((o.reason is null and v.due<now()) or (o.reason in ('TRANSIENT','RATE_LIMITED') and h.blocked<=now() and v.due<now())) order by v.due limit 1 for update of v skip locked) returning *`,
    Math.floor(Math.min(ttl, 900) * 0.75),
  );
  if (due) {
    const c = await db.one(
      "select owner from credentials where id=$1",
      due.credential,
    );
    await verifyModel(
      c.owner,
      due.credential,
      {
        model: due.model,
        expectedCredentialRevision: due.revision,
        budget: due.per_check,
        consent: true,
        async: true,
      },
      true,
    ).catch(() => {});
  }
  const c = await db.one(
    `update credentials set next_check=now()+make_interval(secs=>200+random()*40) where id=(select c.id from credentials c join providers pr on pr.id=c.provider and pr.enabled where c.status='VERIFIED' and c.next_check<=now() and exists(select 1 from supply_pools p join offers o on o.pool=p.id where p.credential=c.id and o.status='ACTIVE' and o.expires>now()) order by next_check limit 1 for update of c skip locked) returning *`,
  );
  if (!c) return;
  try {
    const meta = await inspect(c.provider, reveal(c));
    check(
      meta.domain === c.domain_ref && BigInt(meta.remaining) > 0n,
      422,
      "QUOTA_EXHAUSTED",
    );
    await db.rows(
      "update credentials c set status='INVALID',reason='QUOTA_EXHAUSTED' from supply_pools p where c.id=$1 and c.revision=$2 and p.credential=c.id and p.reserved+p.held>$3 and not exists(select 1 from quotes q join api_requests r on r.quote=q.id where q.pool=p.id and r.state in ('EXECUTING','UNKNOWN'))",
      c.id,
      c.revision,
      meta.remaining,
    );
    await db.rows(
      "update credentials set quota=least(quota,$2),checked_at=now() where id=$1 and revision=$3",
      c.id,
      meta.remaining,
      c.revision,
    );
    for (const r of await db.rows(
      "select distinct on (model) r.*,e.details from verification_runs r join verification_evidence e on e.run=r.id where credential=$1 and revision=$2 order by model,created desc",
      c.id,
      c.revision,
    )) {
      const m = meta.models.find((m) => m.model === r.model);
      if (
        !m ||
        ("tier" in meta && meta.tier !== r.details.tier) ||
        m.request_rate !== r.details.request_rate ||
        m.input_rate !== r.details.input_rate ||
        m.output_rate !== r.details.output_rate
      )
        await db.rows(
          "update verification_evidence set expires=now() where run=$1",
          r.id,
        );
      // Metadata checks cannot renew the service probe or its immutable snapshot.
    }
  } catch (e) {
    await pause(c.id, e instanceof Fault ? e.message : "TRANSIENT", c.revision);
  }
}
export async function unhealthy(offer: string, error: unknown) {
  const reason = error instanceof Fault ? error.message : "EXECUTION_UNKNOWN";
  if (reason === "BUYER_INPUT") return;
  const c = await db.one(
    "select p.credential,o.revision from offers o join supply_pools p on p.id=o.pool where o.id=$1",
    offer,
  );
  await pause(c.credential, reason, c.revision);
  const h = await db.one(
    `insert into offer_health(offer,history,failures,blocked,updated) values($1,'0',1,now()+make_interval(secs=>$2),now()) on conflict(offer) do update set history=right(offer_health.history||'0',100),failures=offer_health.failures+1,updated=now(),blocked=case when $3='TRANSIENT' then now()+make_interval(secs=>least(300,30*power(2,least(4,offer_health.failures-2)))+random()) else excluded.blocked end returning failures`,
    offer,
    error instanceof Upstream ? error.wait : 30,
    reason,
  );
  if (reason === "RATE_LIMITED" || (reason === "TRANSIENT" && h.failures >= 3))
    await db.rows(
      "update probe_consents set due=now() where credential=$1 and model=(select model from offers where id=$2) and revoked is null",
      c.credential,
      offer,
    );
  if (reason === "TRANSIENT" && h.failures < 3)
    await db.rows("update offer_health set blocked=null where offer=$1", offer);
  if (reason !== "TRANSIENT" || h.failures >= 3)
    await db.rows("update offers set reason=$2 where id=$1", offer, reason);
}
