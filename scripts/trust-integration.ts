import assert from "node:assert/strict";
import { actor, controlledKey } from "./fixtures.ts";
import { db, pool, demo } from "../packages/database/index.ts";
import { setTimeout as wait } from "node:timers/promises";
assert(demo);
const seller = await actor("TrustSeller"),
  other = await actor("TrustOther");
const path = "/seller/credentials",
  model = "demo-chat-v1";
const request = await seller("/providers/requests", {
  name: "Data review",
  category: "Data",
  docs: "https://example.org/docs",
  pricing: "https://example.org/pricing",
});
assert.equal(request.status, "PENDING");
await other("/providers/requests/" + request.id, undefined, 404);
await other("/admin/verification/reviews", undefined, 403);
await seller(
  "/providers/requests",
  {
    name: "Invalid",
    category: "Data",
    docs: "file:///foo",
    pricing: "https://example.org",
  },
  422,
);
for (const budget of ["1", "100000"]) {
  const c = await seller(path, {
    provider: "controlled-demo",
    secret: controlledKey(),
    attest: true,
  });
  const params = {
    model,
    budget,
    async: true,
    monitor: "100000",
    expectedCredentialRevision: c.revision,
    consent: true,
  };
  const h = { "Idempotency-Key": crypto.randomUUID() },
    url = path + "/" + c.id + "/verify";
  const job = await seller(url, params, 202, h);
  assert.equal((await seller(url, params, 202, h)).run_id, job.run_id);
  await seller(url, { ...params, model: "demo-mini" }, 409, h);
  await other("/" + job.poll, undefined, 404);
  let r;
  for (let i = 0; i < 60; i++) {
    r = await seller("/" + job.poll);
    if (["VERIFIED", "FAILED"].includes(r.status)) break;
    await wait(200);
  }
  if (budget === "1") {
    assert.equal(r.reason, "PROBE_BUDGET_EXCEEDED");
    assert.equal(
      (
        await db.one(
          "select dispatched from verification_runs where id=$1",
          job.run_id,
        )
      ).dispatched,
      null,
    );
  } else {
    assert.equal(r.status, "VERIFIED");
    assert.equal(r.score, 60);
    assert.equal(r.eligibility.bulk, true);
    assert.equal(r.checks.funding, "SANDBOX");
    assert.equal(
      (await seller("/seller/trust")).find((v: any) => v.id === job.run_id)
        .monitoring,
      "100000",
    );
    await seller("/seller/monitoring/revoke", { credential: c.id, model });
    assert.equal(
      (await seller("/seller/trust")).find((v: any) => v.id === job.run_id)
        .monitoring,
      null,
    );
    await assert.rejects(
      db.rows(
        "update verification_snapshots set score=100 where run=$1",
        job.run_id,
      ),
      /immutable/,
    );
  }
}
await pool.end();
console.log(
  "Probe queue, consent, idempotency, isolation and review access passed",
);
