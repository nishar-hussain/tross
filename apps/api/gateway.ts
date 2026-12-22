import {
  speech,
  speechPath,
  speechInput,
  characters,
  weather,
  weatherPath,
  weatherInput,
} from "../../packages/shared/service.ts";
import { StrKey } from "@stellar/stellar-sdk";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { encodePaymentResponseHeader } from "@x402/core/http";
import { db, demo, transaction, env } from "../../packages/database/index.ts";
import { check, chat, Fault, uuid } from "../../packages/shared/core.ts";
import {
  estimate,
  execute,
  hash,
  seal,
  open,
} from "../../packages/providers/index.ts";
import { challenge, verify, settle } from "../../packages/stellar/index.ts";
import { reserve, holdAllocation, commit, recheck } from "./market.ts";
import { unhealthy } from "./verification.ts";
import { Upstream } from "../../packages/providers/adapter.ts";
import { journal, enqueue } from "./accounting.ts";
export async function gateway(req: Request, res: Response) {
  const dataOperation = req.path.endsWith(weatherPath);
  const audio = req.path.endsWith(speechPath);
  const body = audio
      ? chat.parse({
          model: speech,
          messages: [
            { role: "user", content: speechInput.parse(req.body).input },
          ],
          max_tokens: 1,
        })
      : dataOperation
        ? chat.parse({
            model: weather,
            messages: [
              { role: "user", content: weatherInput.parse(req.body).city },
            ],
            max_tokens: 1,
          })
        : chat.parse(req.body),
    mode = req.get("X-API-Payment-Mode"),
    allocation = req.get("X-Allocation-ID"),
    idem = req.get("Idempotency-Key"),
    proof = req.get("PAYMENT-SIGNATURE"),
    profile = req.get("X-Route-Profile-ID");
  check(
    dataOperation === (body.model === weather) &&
      audio === (body.model === speech) &&
      (!(dataOperation || audio) || mode === "x402"),
    422,
    "INVALID_OPERATION",
  );
  check(mode === "x402" || mode === "allocation", 422, "MODE_REQUIRED");
  check(idem && idem.length <= 160, 422, "IDEMPOTENCY_REQUIRED");
  const input = audio
      ? characters(body.messages[0].content)
      : estimate(body.messages),
    bearer = req.get("authorization") || "";
  check(bearer.startsWith("Bearer "), 401, "INVALID_KEY");
  let { r, q, cached } = await transaction(async (d) => {
    const k = await d.one(
      "select k.*,u.wallet from api_keys k join users u on u.id=k.owner where k.hash=$1 and not revoked and (expires is null or expires>now()) for update of k",
      hash(bearer.slice(7)),
    );
    check(k && StrKey.isValidEd25519PublicKey(k.wallet), 401, "INVALID_KEY");
    const scopes = k.scopes;
    check(
      (!scopes.models || scopes.models.includes(body.model)) &&
        (!scopes.mode || scopes.mode === "both" || mode === scopes.mode),
    );
    check(!profile || !k.profile || profile === k.profile);
    const route = profile || k.profile;
    const saved =
      route &&
      (await d.one(
        "select version,policy from route_profiles where owner=$1 and id=$2",
        k.owner,
        uuid.parse(route),
      ));
    check(!route || saved);
    const policy = saved?.policy || {};
    const digest = hash(
      JSON.stringify([
        k.owner,
        body,
        mode,
        allocation,
        route,
        saved?.version,
        req.get("X-Payer") || k.wallet,
      ]),
    );
    const payerAddress = req.get("X-Payer") || k.wallet;
    check(
      payerAddress === k.wallet ||
        (await d.one(
          "select 1 from payment_wallets where owner=$1 and wallet=$2",
          k.owner,
          payerAddress,
        )),
    );
    const old = await d.one(
      "select * from api_requests where key=$1 and idem=$2",
      k.id,
      idem,
    );
    if (old) {
      check(old.digest === digest, 409, "PAYLOAD_CHANGED");
      const cache = await d.one(
        "select body from response_cache where request=$1 and expires>now()",
        old.id,
      );
      return {
        r: old,
        q: await d.one("select * from quotes where id=$1", old.quote),
        cached: cache && JSON.parse(open(cache.body, old.id)),
      };
    }
    check(!policy.mode || policy.mode === "both" || policy.mode === mode);
    await d.rows("select id from users where id=$1 for update", k.owner);
    check(!proof, 409, "QUOTE_REQUIRED");
    const count = await d.one(
      "select count(*) today,count(*) filter(where created>now()-interval '1 minute') recent from api_requests where key=$1 and created>=current_date",
      k.id,
    );
    check(
      count.recent < 10 && count.today < (scopes.daily ?? 1000),
      429,
      "RATE_LIMIT",
    );
    const id = randomUUID(),
      payer = payerAddress;
    let q;
    if (mode === "allocation") {
      check(!scopes.allocations || scopes.allocations.includes(allocation));
      q = await holdAllocation(
        d,
        uuid.parse(allocation),
        k.owner,
        body.model,
        input,
        body.max_tokens,
        id,
      );
      check(
        (!policy.model || policy.model === body.model) &&
          (!policy.allowedProviders ||
            policy.allowedProviders.includes(q.snapshot.provider)) &&
          !policy.blockedProviders?.includes(q.snapshot.provider),
      );
    } else
      q = await reserve(
        d,
        { id: k.owner, wallet: k.wallet },
        { ...policy, ...body.routing, model: body.model },
        input,
        body.max_tokens,
        undefined,
        undefined,
        [policy, scopes],
        payer,
      );
    if (mode === "x402") {
      const sum = await d.one(
        "select coalesce(sum(q.amount+q.fee),0) total,coalesce(sum(q.amount+q.fee) filter(where r.key=$2),0) scoped from api_requests r join quotes q on q.id=r.quote where r.buyer=$1 and q.mode='x402' and (q.state in ('HELD','PAYMENT_PENDING') or (q.state='COMMITTED' and r.created>now()-interval '24 hours'))",
        k.owner,
        k.id,
      );
      const amount = BigInt(q.amount) + BigInt(q.fee);
      check(
        amount <= BigInt(env.MAX_REQUEST_ATOMIC || "1000000") &&
          BigInt(sum.total) + amount <=
            BigInt(env.BUYER_DAY_ATOMIC || "100000000") &&
          BigInt(sum.scoped) + amount <=
            BigInt(scopes.budgetAtomic || env.KEY_DAY_ATOMIC || "10000000"),
        429,
        "BUDGET_EXCEEDED",
      );
      await d.rows(
        "update quotes set snapshot=snapshot||$2::jsonb where id=$1",
        q.id,
        { requestDigest: digest, profileVersion: saved?.version || null },
      );
    }
    const r = await d.one(
      "insert into api_requests values($1,$2,$3,$4,$5,$6,$7,$8) returning *",
      id,
      k.owner,
      k.id,
      idem,
      digest,
      q.id,
      mode === "x402" ? "QUOTED" : "ALLOCATION_HELD",
      mode === "x402" ? "UNPAID" : "PREPAID",
    );
    return { r, q, cached: null };
  });
  res.set("X-Request-ID", r.id);
  if (r.state === "SUCCEEDED")
    return res.json(
      cached || {
        requestId: r.id,
        state: r.state,
        payment: r.payment,
        cacheExpired: true,
      },
    );
  if (
    ["VERIFYING", "SETTLEMENT_UNKNOWN", "PAID", "EXECUTING"].includes(r.state)
  )
    return res
      .status(202)
      .json({ requestId: r.id, state: r.state, payment: r.payment });
  if (mode === "x402") {
    check(
      (r.state !== "EXPIRED" && q.expires > new Date()) ||
        (q.state !== "HELD" && q.state !== "EXPIRED"),
      410,
      "EXPIRED",
    );
    check(
      r.state === "QUOTED" && q.state === "HELD",
      409,
      "IN_FLIGHT_OR_CLOSED",
    );
    res.set("X-Quote-ID", q.id);
    if (!proof) {
      if (!demo) res.set("PAYMENT-REQUIRED", challenge(q));
      return res.status(402).json({
        error: {
          code: "PAYMENT_REQUIRED",
          message: "Authorize fixed request",
          retryable: true,
          request_id: r.id,
        },
        quoteId: q.id,
        amount: q.amount,
        offer: q.snapshot.label,
        expires: q.expires,
        simulation: demo,
      });
    }
    check(req.get("X-Quote-ID") === q.id);
    await transaction(async (d) => {
      await recheck(d, q);
      check(
        await d.one(
          "update api_requests set state='VERIFYING',claimed_at=now() where id=$1 and state='QUOTED' returning id",
          r.id,
        ),
        409,
        "IN_FLIGHT",
      );
    });
    try {
      const verified = await verify(q, proof);
      await transaction(async (d) => {
        check(
          await d.one(
            "update quotes set state='PAYMENT_PENDING' where id=$1 and state='HELD' and expires>now() returning id",
            q.id,
          ),
          409,
          "QUOTE_UNAVAILABLE",
        );
        await recheck(d, q);
        check(
          await d.one(
            "select 1 from api_requests where id=$1 and state='VERIFYING' for update",
            r.id,
          ),
          409,
          "CLAIM_EXPIRED",
        );
        await d.rows(
          "insert into payments(id,proof,state,authorization_id) values($1,$2,'SUBMITTED',$3)",
          q.id,
          verified.digest,
          verified.authorization,
        );
      });
      const result = await settle(q, verified.payload);
      await transaction(async (d) => {
        await d.rows(
          "update payments set state='CONFIRMED',confirmed_at=now() where id=$1",
          q.id,
        );
        check(
          await d.one(
            "update quotes set state='COMMITTED',tx=$2 where id=$1 and state='PAYMENT_PENDING' returning id",
            q.id,
            result?.transaction,
          ),
          409,
          "PAYMENT_PENDING",
        );
        await d.rows(
          "update api_requests set state='PAID',payment='PAID' where id=$1",
          r.id,
        );
        await journal(
          d,
          "PAY:" + q.id,
          "treasury",
          "unearned:" + q.id,
          q.amount,
        );
      });
      if (result) {
        res.set("PAYMENT-RESPONSE", encodePaymentResponseHeader(result));
        q.tx = result.transaction;
      }
    } catch (e: any) {
      const pending = await db.one(
        "update api_requests set state='SETTLEMENT_UNKNOWN',payment='PAYMENT_PENDING' where id=$1 and state='VERIFYING' and exists(select 1 from payments where id=$2) returning id",
        r.id,
        q.id,
      );
      if (pending)
        return res
          .status(202)
          .json({ requestId: r.id, state: "PAYMENT_PENDING" });
      await db.rows(
        "update api_requests set state='QUOTED' where id=$1 and state='VERIFYING'",
        r.id,
      );
      if (e instanceof Fault) throw e;
      throw new Fault(
        409,
        e.code === "23505" ? "PAYMENT_REPLAY" : "PAYMENT_INVALID",
      );
    }
  } else check(r.state === "ALLOCATION_HELD", 409, "IN_FLIGHT_OR_CLOSED");
  await transaction(async (d) => {
    check(
      await d.one(
        "update api_requests set state='EXECUTING',claimed_at=now() where id=$1 and state in ('PAID','ALLOCATION_HELD') returning id",
        r.id,
      ),
      409,
      "IN_FLIGHT",
    );
    await d.rows(
      "insert into request_attempts values($1,1,$2,'EXECUTING')",
      r.id,
      q.offer,
    );
  });
  const start = Date.now();
  const attempt = 1;
  let usage;
  try {
    if (mode === "x402") await recheck(db, q);
    usage = await execute(q.snapshot, body.messages, body.max_tokens);
  } catch (e) {
    const definite =
      e instanceof Fault && !(e instanceof Upstream && e.uncertain);
    await transaction(async (d) => {
      if (
        e instanceof Upstream &&
        [
          "AUTH_INVALID",
          "ACCESS_DENIED",
          "INTEGRITY_FAILURE",
          "QUOTA_EXHAUSTED",
          "MODEL_UNAVAILABLE",
        ].includes(e.code)
      ) {
        await d.rows(
          "insert into classified_outcomes(request,seller,model,outcome) values($1,$2,$3,$4)",
          r.id,
          q.seller,
          q.snapshot.model,
          e.code,
        );
        if (e.code === "INTEGRITY_FAILURE")
          await d.rows(
            "insert into integrity_incidents(offer,reason) values($1,$2)",
            q.offer,
            e.code,
          );
      }
      if (definite) await commit(d, q, r.id, "0");
      else if (mode === "allocation")
        await d.rows("update allocations set state='FROZEN' where id=$1", q.id);
      if (mode === "x402") await enqueue(d, q, "REFUND", { amount: q.amount });
      await d.rows(
        "update api_requests set state=$2,payment=$3 where id=$1",
        r.id,
        definite ? "FAILED" : "UNKNOWN",
        mode === "x402" ? "REFUND_PENDING" : "PREPAID",
      );
      await d.rows(
        "update request_attempts set state=$2 where request=$1 and attempt=$3",
        r.id,
        definite ? "FAILED" : "UNKNOWN",
        attempt,
      );
    });
    if (!(e instanceof Fault && e.message === "VERIFICATION_STALE"))
      await unhealthy(q.offer, e);
    throw new Fault(
      definite ? 503 : 504,
      definite ? "PROVIDER_UNAVAILABLE" : "UPSTREAM_UNKNOWN",
    );
  }
  const { input: i, output, actual, text } = usage;
  const response = {
    id: r.id,
    ...(audio
      ? {
          object: "audio.speech",
          model: speech,
          audio: text,
          format: "mp3",
          encoding: "base64",
          usage: { characters: i },
        }
      : dataOperation
        ? {
            object: "service.result",
            service: weather,
            result: JSON.parse(text),
            usage: { requests: 1 },
          }
        : {
            object: "chat.completion",
            model: body.model,
            choices: [
              {
                index: 0,
                finish_reason: usage.finish,
                message: { role: "assistant", content: text },
              },
            ],
            usage: {
              prompt_tokens: i,
              completion_tokens: output,
              total_tokens: i + output,
            },
          }),
    exchange: {
      requestId: r.id,
      offerId: q.offer,
      mode,
      actualRefAtomic: actual,
      chargedAtomic: mode === "x402" ? q.amount : "0",
      attempts: attempt,
      routeReason: q.snapshot.objective,
      paymentState: demo ? "SIMULATED" : mode === "x402" ? "PAID" : "PREPAID",
      transactionHash: q.tx,
    },
  };
  await transaction(async (d) => {
    const a = await commit(d, q, r.id, actual);
    await d.rows(
      "insert into classified_outcomes(request,seller,model,outcome) values($1,$2,$3,'SUCCEEDED')",
      r.id,
      q.seller,
      q.snapshot.model,
    );
    await d.rows(
      "insert into usage_records values($1,$2,$3,$4)",
      r.id,
      i,
      output,
      actual,
    );
    await d.rows(
      "insert into response_cache values($1,$2)",
      r.id,
      seal(JSON.stringify(response), r.id),
    );
    check(
      await d.one(
        "update api_requests set state='SUCCEEDED',delivered_at=now(),response_digest=$2 where id=$1 and state='EXECUTING' returning id",
        r.id,
        hash(JSON.stringify(response)),
      ),
      409,
      "CLAIM_EXPIRED",
    );
    await d.rows(
      "update request_attempts set state='SUCCEEDED' where request=$1 and attempt=$2",
      r.id,
      attempt,
    );
    await d.rows(
      "insert into offer_health(offer,history,ms,updated) values($1,'1',$2,now()) on conflict(offer) do update set history=right(offer_health.history||'1',100),ms=coalesce(offer_health.ms*0.8+excluded.ms*0.2,excluded.ms),updated=now(),failures=0",
      q.offer,
      Date.now() - start,
    );
    if (mode === "x402" && Math.random() < 0.01)
      await d.rows(
        "update probe_consents set due=least(due,now()+interval '15 seconds') where credential=(select credential from supply_pools where id=$1) and model=$2 and revoked is null and remaining>0 and expires>now()",
        q.pool,
        q.snapshot.model,
      );
    if (a) await enqueue(d, q, "RELEASE", { used: a.consumed, seq: a.seq });
    else {
      await journal(
        d,
        "EARN:" + q.id,
        "unearned:" + q.id,
        "seller:" + q.seller,
        q.amount,
      );
      await enqueue(d, q, "PAYOUT", { amount: q.amount });
    }
  });
  return res.json(response);
}
