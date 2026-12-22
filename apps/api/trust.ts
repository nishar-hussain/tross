import { readSpecification } from "../../packages/providers/spec.ts";
import { seal } from "../../packages/providers/index.ts";
import { db, transaction, type DB } from "../../packages/database/index.ts";
import { check, uuid } from "../../packages/shared/core.ts";
import { trustScore } from "../../packages/shared/trust.ts";
import { z } from "zod";
export const historySQL = (owner: string, model: string) =>
  `select count(*)::int samples,count(*) filter(where outcome='SUCCEEDED')::int successes from (select outcome from classified_outcomes where seller=${owner} and model=${model} and created>now()-interval '30 days' order by created desc limit 100) recent`;
export async function trust(d: DB, c: any, model: string, tier?: string) {
  const { samples, successes } = await d.one(
    historySQL("$1", "$2"),
    c.owner,
    model,
  );
  const controlled = c.provider === "controlled-demo";
  const review = controlled
    ? null
    : await d.one(
        "select id,decision,expires,control_ref,funding_exception,subscription_tier from authorization_reviews where credential=$1 and revision=$2 and model=$3 and policy_version=$4 and config_version=$5 order by created desc limit 1",
        c.id,
        c.revision,
        model,
        c.policy_version,
        c.config_version,
      );
  const authorized =
    controlled ||
    Boolean(
      review?.decision === "APPROVED" &&
      (c.provider !== "elevenlabs" ||
        (!!tier && review.subscription_tier === tier)) &&
      review.expires > new Date() &&
      review.control_ref &&
      review.funding_exception,
    );
  return {
    ...trustScore(controlled, authorized, samples, successes),
    authorized,
    review: review?.id,
    permissionExpiry: review?.expires,
  };
}
const link = z
  .string()
  .max(512)
  .url()
  .refine((s) => {
    const u = new URL(s);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
    );
  });
const reason = z.string().trim().min(8).max(300);
export async function submit(owner: string, b: unknown) {
  const v = z
    .strictObject({
      name: z.string().trim().min(2).max(80),
      category: z.enum(["LLM", "Data", "Search", "RPC", "Media", "Other"]),
      docs: link,
      pricing: link,
      spec: z.string().max(65536).optional(),
      permission: z
        .string()
        .regex(/^[\w-]{3,80}$/)
        .optional(),
      meter: z.enum(["request", "tokens"]).optional(),
    })
    .parse(b);
  const candidates = v.spec ? readSpecification(v.spec) : null;
  check(!candidates || (v.permission && v.meter), 422, "PERMISSION_REQUIRED");
  return db.one(
    "insert into provider_submissions(requester,name,category,docs,pricing,candidates,artifact,permission_ref,meter) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict(requester,docs) do update set docs=excluded.docs returning id,status",
    owner,
    v.name,
    v.category,
    v.docs,
    v.pricing,
    candidates,
    v.spec ? seal(v.spec, owner + v.docs) : null,
    v.permission,
    v.meter,
  );
}
export async function reviews() {
  return {
    alerts: await db.rows(`
      select * from (
        select 'Sales paused' issue,count(*) affected from controls where paused
        union all select 'Verification waiting over two minutes',count(*) from verification_runs where status='QUEUED' and created<now()-interval '2 minutes'
        union all select 'Expired verification lease',count(*) from verification_runs where status='PROBING' and lease_until<now()
        union all select 'Unconfirmed probe cost in the past day',count(*) from verification_runs where dispatched>now()-interval '1 day' and finished is not null and charged is null
        union all select 'Unresolved integrity incident',count(*) from integrity_incidents where resolved is null
        union all select 'Payment awaiting reconciliation',count(*) from api_requests where state='SETTLEMENT_UNKNOWN'
        union all select 'Overdue or repeatedly retried settlement',count(*) from outbox_jobs where state<>'CONFIRMED' and (due<now()-interval '2 minutes' or attempts>=3)
      ) alerts where affected>0`),
    failures: await db.rows(
      `select c.provider,r.reason,count(*) failures from verification_runs r join credentials c on c.id=r.credential where r.created>now()-interval '24 hours' and r.status='FAILED' group by c.provider,r.reason order by failures desc limit 50`,
    ),
    proposals: await db.rows(
      "select t.* from config_proposals t join providers p on p.id=t.provider and p.config_version=t.base_version where approved is null order by t.created desc limit 100",
    ),
    queue: await db.rows(
      "select status,count(*) jobs,min(created) oldest from verification_runs where status in ('QUEUED','PROBING') group by status",
    ),
    spend: await db.rows(
      "select c.provider,sum(r.charged) charged,count(*) filter(where r.dispatched is not null and r.charged is null) uncertain,avg(extract(epoch from r.finished-r.created)) seconds from verification_runs r join credentials c on c.id=r.credential where r.created>now()-interval '24 hours' group by c.provider",
    ),
    submissions: await db.rows(
      "select id,requester,name,category,docs,pricing,status,reason,candidates,meter,permission_ref,created from provider_submissions order by created desc limit 100",
    ),
    incidents: await db.rows(
      "select * from integrity_incidents where resolved is null order by created desc limit 100",
    ),
    decisions: await db.rows(
      "select * from authorization_reviews order by created desc limit 100",
    ),
    stale: await db.rows(
      "select o.id,o.label,o.reason from offers o join supply_pools p on p.id=o.pool where o.status='ACTIVE' and (o.reason is not null or not exists(select 1 from verification_snapshots s where s.credential=p.credential and s.revision=o.revision and s.model=o.model and s.expires>now())) limit 100",
    ),
  };
}
export async function resolveReview(
  kind: string,
  id: string,
  actor: string,
  b: unknown,
) {
  const v = z
    .strictObject({ reason, status: z.enum(["DECLINED", "REVIEWED"]) })
    .parse(b);
  const row =
    kind === "submissions"
      ? await db.one(
          "update provider_submissions set status=$3,reviewer=$2,reason=$4,reviewed=now() where id=$1 and requester<>$2 and status='PENDING' returning id",
          uuid.parse(id),
          actor,
          v.status,
          v.reason,
        )
      : await db.one(
          "update integrity_incidents i set resolution=$3,reviewer=$2,resolved=now() from offers o where i.offer=o.id and o.owner<>$2 and i.id=$1 and i.resolved is null returning i.id",
          uuid.parse(id),
          actor,
          v.status + " " + v.reason,
        );
  check(row);
  return row;
}
// Config changes are restricted to tighter probe ceilings on built-in adapters.
export async function version(provider: string, actor: string, b: unknown) {
  const v = z
    .union([
      z.strictObject({
        evidence: z.string().regex(/^[\w-]{3,80}$/),
        maxProbeAtomic: z.int().min(1).max(100000),
      }),
      z.strictObject({ approve: uuid }),
    ])
    .parse(b);
  return transaction(async (d) => {
    const p = await d.one(
      "select * from providers where id=$1 for update",
      provider,
    );
    check(p);
    if ("evidence" in v) {
      const proposal = await d.one(
        "insert into config_proposals(provider,base_version,proposer,max_probe,evidence_ref) select provider,version,$3,$4,$5 from provider_config_versions where provider=$1 and version=$2 and coalesce((capabilities->>'maxProbeAtomic')::int,100000)>$4::int returning id",
        provider,
        p.config_version,
        actor,
        v.maxProbeAtomic,
        v.evidence,
      );
      check(proposal, 422, "INVALID_CONFIG");
      return proposal;
    }
    const proposal = await d.one(
      "update config_proposals set reviewer=$1,approved=now() where id=$2 and proposer<>$1 and approved is null and provider=$3 and base_version=$4 returning *",
      actor,
      v.approve,
      provider,
      p.config_version,
    );
    check(proposal, 403, "SECOND_REVIEW_REQUIRED");
    const row = await d.one(
      "insert into provider_config_versions(provider,version,origin,capabilities,reviewer,evidence_ref) select provider,version+1,origin,capabilities||jsonb_build_object('maxProbeAtomic',$3::int),$4,$5 from provider_config_versions where provider=$1 and version=$2 returning version",
      provider,
      p.config_version,
      proposal.max_probe,
      actor,
      proposal.evidence_ref,
    );
    check(row, 422, "INVALID_CONFIG");
    await d.rows(
      "update providers set config_version=$2 where id=$1",
      provider,
      row.version,
    );
    return row;
  });
}
