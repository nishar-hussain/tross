> See the [22 December verification report](UNIVERSAL_VERIFICATION_STATUS.md) for the confirmed Testnet payment, payout and refund. The earlier milestone record follows.

# Implementation evidence · 19 December 2026

**Local demo working. Funded Testnet acceptance pending.** This report separates checks run on the Mac from planned release gates. No test USDC payment was sent during this run. The local payment simulator was selected by the user.

## Milestones

| Milestone | Implemented and exercised | Remaining work |
|---|---|---|
| M0 | Node 24.11.1, pnpm 10.33, Next 16.5.3, Nest 12.7.3, TS 6, PostgreSQL 19, Prisma 7.10.1 generation, SDK imports, RPC and account provisioning | Verify organizer rules and deadline, real wallet and funded handshake |
| M1 | Fresh database startup, migrations, shell, SDK SEP-10 challenge tests, sessions, scopes and route profiles | Full access-control matrix, generated typed REST client, finer Nest domain module split |
| M2 | Controlled quota, encrypted sandbox credentials, pool and offer lifecycle, seller listing, two sellers and two models | Provider permissions, managed KMS and third-party integration. No arbitrary provider key submission |
| M3 | Integer pricing, six objectives, preview, locks, daily counters and shared-stock test | Full transient error breaker and half-open probes, 24-hour health aging, comprehensive search and pagination |
| M4 | Gateway, local 402 confirmation, replay protection, encrypted cache, bound seller, refund path, embedded SDK facilitator code | Real exact proof, live transfer event verification, late facilitator recovery, external interoperability tests |
| M5 | Rust escrow, unit lifecycle test, release WASM, real deployment and verified settings | Funded contract run, independent audit, TTL restoration rehearsal, generated bindings in place of hand-written calls |
| M6 | Local binding purchase, repeat submission, allocation usage, three releases, expiry and refund | Freighter dual authorization, real confirmation and independent buyer escape on Testnet |
| M7 | Transactional journals and outbox, retry, admin review, stock and escrow checks | Full chain cursor backfill, operational alerts, crash-after-send and sequence recovery proof, external close detection |
| M8 | Browser desktop seller and mobile buyer flows, key and profile, test panel, Portfolio, agent wrapper | Freighter walkthrough, full keyboard and accessibility audit, broader error and polling UX |
| M9 | Local combined suite, compilation, production Next build, dependency audit, Docker Postgres. Added CI and container definitions | Run hosted CI and container builds, restore drills, penetration and privacy review, metrics and alerting |
| M10 | Runbook, screenshots, route inventory, contract address, deployment hash and test record | Hosted URL, verified event rules, team details, funded demo video and final submission |

The app uses raw SQL for its runtime and an introspected Prisma schema. The web UI uses React state, CSS and fetch. The OpenAPI file is a route inventory generated from the PRD register, not exhaustive request and response validation. The simulator supports zero fees. The external rail must remain gated until the remaining checks pass.

## Acceptance test trace

| PRD cases | Observed outcome |
|---|---|
| T01 | Signed challenge accepted once. Replay, wrong network and expiry rejected. |
| T02–03 | Cross-account offer modification and quote read denied. Price update did not change the previous fixed quote. Other object pairs need coverage. |
| T04–06 | Passed deterministic health, budget, discount, model, latency and reliability tests. |
| T07, T26 | Two offers shared a pool. Nine of 50 competing one-million-unit holds succeeded after earlier consumption. Stock returned after expiry. |
| T08–10 | Local challenge and idempotency passed. Altered payload returned conflict. Live proof, wrong asset and late chain confirmation remain unverified. |
| T11–12 | Single-attempt execution, definite failure refund and conservative UNKNOWN handling passed. Used an unreadable fixture credential to force uncertainty. Real upstream billing ambiguity remains untested. |
| T13–16 | Local duplicate submission, premature use rejection, three partial calls, expiry rejection and precise remainder refund passed. |
| T17–18 | Rust lifecycle covered authorization rejection, duplicate ID, overflow, pause, bounds, stale sequence, early close, grace boundary and one-time buyer escape. Funded independent exit remains open. |
| T19–20 | Worker retry observed after correcting a SQL error. Final local reconciliation found zero unbalanced journals, inventory mismatches, pending jobs or unresolved payments. Crash after a real send remains open. |
| T21 | Controlled adapter has no caller-selected destination. Receipt and key redaction checks passed. Full egress and log audit remains open. |
| T22–24 | Playwright completed seller listing and both local buyer modes. Quota exhaustion exercised. Freighter rejection and insufficient USDC remain open. |
| T25 | Expired quote held during simulated PAYMENT_PENDING. Real delayed chain evidence remains open. |
| T27–29 | CTA and three navigation links checked. Key setup held no stock. Invalid payer and excess client spend rejected. |
| T30 | Wrong network challenge rejected and deployed Testnet configuration read back. Full wrong-network/asset matrix pending. |
| T31 | Allocation requests generated usage releases without an additional simulated payment. Live event verification pending. |

Routing performance on Apple Silicon with Node 24 measured **1.29 ms p50 and 1.57 ms p95** for 100 in-memory ranking runs over 1,000 offers after ten warm-ups. Database, payment, HTTP and provider latency are excluded. Reproduce with pnpm test.

## Demo sequence

1. Open Sell with a verified seller wallet. Verify two separate sandbox credentials and publish offers at different prices. Compare the resulting listings in Swap.
2. Connect a separate buyer wallet using Freighter. Compare price and discount policies. Save a route and explain the separate wallet authorization. Keep the key hidden in recordings.
3. Authorize an individual sandbox request. Explain fixed price and actual metered usage. Inspect the seller receipt.
4. Buy capacity and use the allocation three times. Show the cumulative releases and remaining reference units in Portfolio.
5. Show accelerated expiry via pnpm demo and the accounting report via pnpm reconcile. Identify all simulated settlement clearly. Show the deployed settings separately. Replace this segment with confirmed transaction evidence before presenting the project as a live payment demonstration.
