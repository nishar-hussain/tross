# Stellar API Exchange · End-to-end implementation plan

**Baseline** — Technical PRD v2.0, 19 December 2026 · Empty workspace · Planning only. All milestones and tests are pending. Orbit is a working name.

**Release goal** — Two independent sellers publish enforceable sandbox capacity for one common text model. A second model is discoverable. A buyer configures one scoped key for free, pays for a bounded call via Stellar x402, then buys exclusive capacity via Soroban and uses it three times. A reviewer can reconcile every hold, payment, payout and refund from durable receipts and real Testnet events.

## 1. Build strategy and critical path

The difficult part is keeping a shared pool correct while payments, provider execution and refunds finish at different times. Prove both wallet integrations immediately. Implement durable accounting and stock transitions before enabling paid traffic. Deliver each screen with its backend so the integration day can focus on recovery and usability.

- PostgreSQL owns offers, reservations, requests and journals. Stellar Testnet owns confirmed token movements and escrow state. The authorized adapter meters delivery. No single record proves all three.
- NestJS owns business rules. Next.js presents server data and requests local signatures. A separate worker resumes durable jobs. The user keeps signing secrets. The platform holds encrypted provider credentials, controls the x402 treasury and attests bulk usage. Disclose these trust assumptions.
- Only Testnet USDC moves between participants. XLM covers fees/reserves. Label sandbox responses, reference capacity and valueless test assets distinctly. Never sell credentials or imply that a connected API account proves resale rights.
- No live provider blocks the demo. Add one only after documented authorization and adapter validation. Real x402 and Soroban evidence remain mandatory even with simulated inference.

### Proposed ten-day sequence

Day numbers follow PRD §12. They are targets subject to integration results and team availability. Confirm the actual submission cutoff before assigning calendar dates. Work on the contract can start once M0 defines the network and arithmetic boundaries.

| Day | Milestone and dependencies | Exit evidence |
|---|---|---|
| 1 | M0 feasibility, M1 foundation and identity | Clean boot, wallet login, public shell, compatibility report |
| 2 | M2 supply after M1 | Two independent sellers visible, shared pool verified |
| 3 | M3 pricing, routing and inventory after M2 | Deterministic book and concurrent hold report |
| 4 | M4 gateway and x402 after M0–M3 | One confirmed exact payment, delivered result and booked liability |
| 5 | M5 escrow after M0 and shared pricing vectors | Rust tests, deployed WASM, signed purchase and refund evidence |
| 6 | M6 allocation path after M3–M5 | One funded allocation, three calls, no extra buyer payment |
| 7 | M7 settlement and recovery after M4–M6 | Confirmed payout, release, refund and reconciled balances after restart |
| 8 | M8 integrated experience after M1–M7 | Browser and agent journeys from fresh accounts |
| 9 | M9 independent release checks after M8 | All 31 cases exercised, critical defects retested |
| 10 | M10 deployment and submission after M9 | Clean deployment rehearsal and evidence package |

If time slips, drop optional providers, streaming, extra analytics and visual refinements first. Preserve both payment paths, inventory integrity, authorization, refunds and truthful evidence. Mark a partial submission incomplete if a required gate fails.

## 2. Decisions surfaced by the PRD review

These are proposed implementation choices where the PRD leaves a gap. Record them in architecture decisions before the affected milestone.

| Gap | Proposed resolution and verification |
|---|---|
| §8.2 allows settlement through the grace deadline and also forbids it at that instant | Use ledger time. Allow usage settlement strictly before grace and buyer escape at or after grace. Test one second before, exactly at and after each boundary. Use 24 hours after expiry by default and clearly disclose shorter demo timing. |
| §3 journeys need operations beyond §7 | Extend OpenAPI for session refresh, seller enrollment, pool/status reads, credential rotation/revocation, payout-wallet challenge/verify, key rotation/profile attachment, payment-wallet list/revoke, seller closure requests and audited admin freeze/resolution. Add a standalone buyer refund tool using public bindings so escape works without the backend. |
| §6 lacks several durable fields | Add pool/day counters, original hold day, evidence and approval history, validated payout destinations, immutable quote/profile versions, per-request allocation holds, settlement sequence/commitments, event cursor, reconciliation cases and unique confirmed transfer identities. Test retention through restart and rotation. |
| Multiple credentials may point to the same account | Map validated service identity to one approved budget across offers and rotations. Reject duplicate budgets. Count shared stock once in book totals. Require manual approval when identity or enforceability is uncertain. |
| §6.1 distinguishes bulk reservation and daily throughput | Commit Q once against pool stock. Enforce daily throughput on live and allocation calls. Show limits and validity before purchase. Keep existing obligations when future limits change. |
| §3.4 and §12 describe different fallback situations | Before payment, re-rank eligible supply. After payment, allow only a proven uncharged attempt and equal all-in cost with buyer consent where required. Demonstrate 0.7x to 0.8x before payment only. Use a separate equal-price fixture after payment. |
| §1.3 and §10 differ on optional controls | Include hard provider allow/block rules and the inline test accordion in P0. Defer richer preference management. Require a freshly entered or just-issued key in memory for browser tests. Never retrieve stored plaintext. |
| §1 mentions public receipts while §§7 and 9 restrict history | Link public chain evidence and opaque usage commitments. Restrict detailed receipts to authorized parties. Keep prompts, buyer identity mappings and secrets out of public metadata. |
| Delayed confirmation can arrive after a quote or allocation expires | Retain uncertain stock. Activate only a verified, still-usable purchase. Otherwise reconcile and close/refund. For late x402 funds without deliverable request data, refund without re-executing. |
| §14 leaves production policy open | Use zero fees, no discretionary early cancellation, fixed recipients and operator-approved service failure closure. Decide brand, hosting, live permissions, SLA and production policy separately. |

## 3. Implementation work packages

### M0 · Prove external dependencies first — §§4, 8, 12–15

- Confirm organizer deadline with timezone, track, team eligibility and required artifacts against the official event page. Record findings and unresolved items. Treat PRD version and event claims as candidates.
- Test stable patched Next 16.5/compatible React, Nest 12 ESM Express, Node 24 LTS, TypeScript 6, Prisma 7 and PostgreSQL 19. Check builds, Prisma generation, migrations, locks and SDK imports. Document evidence for any fallback, including PostgreSQL 18 or Node 26. Pin working versions and lockfiles after actual tests.
- Prepare isolated buyer, two sellers, restricted agent, treasury, operator, admin and fee recipient test identities. Verify network passphrase, official USDC issuer/contract, seven decimals, trustlines, balances, XLM reserves, RPC and facilitator support. Test Freighter login, authorization-entry signing, dynamic exact 402, confirmation lookup and dual-authorized Soroban simulation. Record sanitized evidence and package APIs.
- If browser signing fails, prove the restricted agent path and track the browser gap. If middleware obscures quote or settlement state, use official resource-server APIs. Block affected paid operations on any capability mismatch. Never replace a failed chain test with mock evidence.

### M1 · Workspace, persistence, identity and shell — §§1, 3.1, 3.6, 4, 6, 9, 10, 13

- Set up pnpm workspace, strict TypeScript, ESLint, Prettier, shared Zod schemas, generated OpenAPI client, CI, Docker Compose and environment validation. Use apps/web, apps/api, apps/worker, packages/{shared,database,providers,stellar,x402-client}, contracts/capacity_escrow, infra, scripts and docs per §4.4.
- Implement §4.3 modules behind service interfaces. Stage §6 migrations by owner using the register below. Include UUIDs, FKs, UTC timestamps, nonnegative amounts, uniqueness, partial indexes, query indexes and cursor pagination by creation time and ID. Test fresh and upgraded databases.
- Define permitted §3.6 transitions for credentials, offers, quotes, requests, allocations, payouts and chain transactions. Keep payment and execution independent. Commit state, audit, journals and deduplicated outbox jobs together. Never hold a DB lock across external calls. Build lease recovery, idempotent consumers and event ingestion before the first paid flow.
- Implement one-time domain/network-bound SEP-10 challenges, expiry, signer verification, replay rejection, hashed refreshable sessions, secure HttpOnly SameSite cookies, logout, CSRF and restrictive CORS. Combine buyer/seller roles, assign admins separately. Check ownership on every object.
- Implement 256-bit named keys with one-time display, hash/prefix only, expiry, revoke/rotate, model/mode/ceiling/day/allocation scopes and versioned route profiles. Intersect request overrides with hard limits. Verify delegated payers and payout changes through fresh signatures. Pin existing obligations to their recipients.
- Build original responsive landing with identity, how-it-works anchor, routed access diagram, benefits, mode comparison, developer setup, Testnet disclosure, real links and repeated Explore Platform → /swap. App navigation contains exactly Swap, Sell, Portfolio and a separate wallet control. Keep /admin private. Use App Router, Tailwind 4, Radix/shadcn, TanStack Query and React Hook Form. Keep signing client-side.

### M2 · Seller supply and vault — §§2, 3.2, 5, 9, 10.4

- Implement ProviderAdapter validation, model discovery, maximum estimate, bounded execution and error classification. Map canonical IDs to verified native capabilities. Seed deterministic sandbox metering with independently enforced quota and controlled failure cases. Verify two separate seller identities, two offers on a common model and a second discoverable model.
- Restrict egress to adapter-owned HTTPS hosts, ports and paths. Deny custom URLs, redirects, userinfo, private/metadata targets and DNS rebinding. Bound connection pool, headers, payload, responses and deadlines. Strip upstream headers and sanitize errors.
- Encrypt immediately using AES-256-GCM, random per-secret data key and 96-bit nonce, authenticated credential/seller/provider/version context and KMS wrapping. Mount a demo key locally. Store tag and key version. Restrict decryption to authorized validation/execution. Audit access, rotate safely and remove retired secrets after obligations end. Redact forms, logs, traces and errors.
- Build Sell stepper from wallet and permitted-use attestation through validation, evidence, pool, model, multiplier, mode, minimum quantity, caps, validity, alias, review and publish. Distinguish SELF_DECLARED, PROVIDER_VERIFIED and PLATFORM_CONTROLLED. Require enforceable dedicated quota, reliable metering and review for verified bulk. Disable unauthorized integrations.
- Add listings, stock breakdown, future-only price edits, new-sales pause, rotation, closure requests, and earnings by status with receipts. Revocation must trigger recovery or unused-funds refund. Admin approves evidence and can pause affected supply.

### M3 · Price, match and reserve — §§2.1, 3.3, 5, 6.1

- Separate reference units from cash. Use NUMERIC(38,0), bigint, decimal JSON strings and checked bounded i128. One USDC equals 10,000,000 atomic units. Version input/output rates and snapshot terms. Compute reference as the sum of separately rounded-up token × rate / 1,000,000 components. Round seller value up at 500–10,000 bps, then buyer fee up on seller value at configured bps. Default fee zero. Show nominal and all-in discounts, pricing age and fees.
- Price live calls on conservative input plus maximum output and disclosed fixed costs. Record actual usage separately. No success rebate for shorter output. Absorb unexpected overage, isolate faulty supply and reconcile. For bulk budget input find the largest integer Q within stock and total including rounding and fees. Test Buy All, minimums and one-unit boundaries.
- Build searchable ask book, comparable workload, model/provider/mode/cost/discount/availability/health/evidence/expiry filters, aggregate supply and nonbinding preview. Require exact operation/model, authorized active supply, credential health, time, caps, quota, price and provider policy. Exclude unknown latency under hard ceilings. Allocation calls remain pinned to original terms.
- PRICE sorts total, descending reliability, oldest offer then ID. DISCOUNT sorts all-in discount descending then cost. LATENCY and RELIABILITY use the cheapest eligible tolerance band, then best metric and price. AUTOMATIC uses cost, health/reliability and latency. MANUAL pins the chosen eligible offer unless explicitly opted into fallback. Use stable final ties. Explain candidate counts, rejections, price, metric age, objective and fallback safely.
- Track smoothed success (successes + 10)/(attempts + 12) over last 100 within 24h, successful comparable latency EWMA α 0.2, three transient failures to open, jittered 30s doubling to 5m, single half-open probe, Retry-After and immediate credential/quota pause. Exclude buyer input errors. Avoid unauthorized probe spend.
- Lock pool first, then affected offer/day counters and allocation/holds in consistent order. Revalidate under lock and advance to next eligible candidate on contention. Preserve original UTC day across midnight. Reclaim expired holds only after excluding funding. Exercise multiple API instances and simultaneous bulk/live attempts.

| Transition | Atomic inventory effect |
|---|---|
| Quote | Available → held once for maximum or Q. Definite nonpayment reverses it. |
| Live success | Held → consumed actual, unused → available. A unique usage record prevents double commit. |
| Funded purchase | Held → reserved Q. Activate allocation with Q remaining. |
| Allocation dispatch | Remaining → inflight maximum. Pool reserved stays unchanged. |
| Allocation success | Inflight → consumed actual plus unused back to remaining. Pool reserved → consumed actual. |
| Definite uncharged failure / ambiguous usage | Reverse the call hold / freeze it until evidence resolves the attempt. |
| Confirmed close | Remaining → released. Reserved → available, with trading disabled on invalid pools. |

Assert after every transition that pool capacity equals available + held + reserved + consumed, and purchased Q equals remaining + inflight + consumed + released. Every term must remain nonnegative.

### M4 · Gateway and exact payments — §§3.3.1–3.4, 7, 8.1, 9

1. Validate the §7.1 non-streaming chat subset, key, mode, profile, payer, rate, model and bound. Reject unknown fields and streaming. Default to 10 requests/min/key, per-wallet/key/IP quote limits, 16 KiB prompts, 512 output tokens or lower model cap and 30s upstream deadline. Strip marketplace metadata before dispatch.
2. Require Idempotency-Key on paid mutations. Bind scoped key to canonical request hash including effective policy, route and mode. Persist original snapshots. Return 409 on changed payload or concurrent execution. Only the matching payment retry may advance a quoted request.
3. Hold maximum stock. Bind quote to request, buyer, verified payer, key, pool, offer, price, policy, network, asset, recipient and expiry. Return SDK-encoded x402 v2 PAYMENT-REQUIRED and X-Quote-ID with 402, typically 120s aligned with facilitator. No upstream execution.
4. On PAYMENT-SIGNATURE retry, claim the request once, validate all bindings and facilitator verification, persist unique proof digest and intent before settlement. Verify confirmed transfer identity, payer, treasury, asset and exact amount on Testnet before dispatch. On timeout, reconcile original intent. Never initiate a second debit.
5. Persist execution attempt before calling the adapter. On success commit meter, stock, liability, receipt, encrypted response and payout job. Return model/choices/usage, exchange metadata and PAYMENT-RESPONSE. Same request retrieves owner-only result for 900s, then receipt only. Never persist ordinary prompt content.
6. On proven non-chargeable failure, atomically replace the hold only under equal-cost compatible fallback policy or schedule full refund. Unknown execution retains conservative stock, forbids automatic retry and opens review. Refund undelivered live calls and assign uncertain upstream cost to the platform. Treat a crash after dispatch as ambiguous.
7. Standardize safe code, message, request_id and retryable errors. Cover 400 streaming, 401 key, 402 challenge, 403 scope, 409 conflict, 410 expiry, 422 invalid parameters, 429 limits, 503 supply and 504 ambiguous upstream. Show confirmed hashes distinctly from pending references.

### M5 · Soroban contract — §8.2

- Build one Rust escrow with one-time initialization of fixed Testnet token, admin, operator and fee recipient. Store Deal fields from §8.2 under opaque unique IDs. Preserve persistent replay tombstones, extend/restore instance, code and deal TTL. No arbitrary withdrawal or recipient overrides.
- buy requires buyer and operator authorization for identical terms, unique ID, bounded positive Q and principal, nonnegative fee and ordered purchase/expiry/grace times. Require purchase before deadline. Transfer principal plus fee via token contract and emit Purchase atomically.
- settle_usage requires active deal, operator, increasing sequence, monotonic cumulative C ≤ Q and valid time. Target each component as floor(component × C / Q), pay only delta to bound recipients and release exact remainder at exhaustion. Use checked arithmetic and shared TS/Rust boundary vectors. Emit UsageSettled with receipt commitment.
- close permits full consumption, reconciled expiry or operator-approved service failure after usage cutoff. Refund unearned balance to original buyer exactly once. refund_expired allows independent buyer escape after grace. Make close and settlement mutually consistent at deadlines. Emit Closed/Refunded. Implement get_deal, quote_remaining and admin pause_new_purchases preserving exits and earned releases.
- Test missing authorization, altered terms, wrong token, stale sequence, duplicate IDs, deadline boundaries, negative/overflow values, rounding, transfer rollback, pause and escape. Build WASM, deploy on Testnet, generate bindings, simulate, sign, confirm and compare events/state. Publish unaudited prototype and usage-oracle limitations.

### M6 · Purchase, use and close — §§3.5, 6.1, 7, 8

1. Create a five-minute single-offer binding quote, pending non-transferable allocation and one stock hold. Separate purchase deadline from allocation expiry. Constrain validity to enforceable supply. Prepare only persisted held terms with equal or earlier on-chain deadline.
2. Simulate, authorize operator terms, collect buyer signature, verify envelope against intent, submit once and poll. Validate successful contract event and deal fields before activation. Handle duplicates, declines, late funding and unknown submissions through M7.
3. Require the same scoped key, X-API-Payment-Mode allocation and X-Allocation-ID. Verify owner, ACTIVE status, exact model/provider, expiry, caps and remaining bound. Hold inside the allocation only. Never switch supply or request x402. Meter actual snapshot usage, issue receipt and enqueue cumulative settlement per demo call.
4. Serialize settlement per deal. Reconcile sequence and paid amounts before retry. Update mirrors from confirmed events. At exhaustion finalize full payment and close. At expiry stop admissions, drain calls, resolve uncertain usage, settle final cutoff and refund unused funds. Escalate approaching grace. If buyer escape wins, reconcile actual chain outcome and flag any platform shortfall.
5. Verify the PRD example at zero fees. For 100 reference units at 0.7x, deposit 70 Testnet USDC. Three calls totaling 25 units must release 17.50 cumulatively and leave 52.50 refundable. Also test indivisible amounts, full exhaustion and early service loss.

### M7 · Ledger, worker and operational controls — §§3.6, 8.3, 9, 11

| Confirmed event | Debit | Credit |
|---|---|---|
| x402 receipt | Treasury asset | Unearned buyer liability |
| Delivered live call | Unearned liability | Seller payable and earned fee |
| Seller payout | Seller payable | Treasury asset |
| Buyer refund | Buyer liability | Treasury asset |
| Bulk deposit | Contract-held mirror | Outstanding escrow obligation |
| Bulk release or refund | Escrow obligation | Contract-held mirror |

- Split bulk releases by seller and earned fee, record refunds separately and recognize earned fees once in the appropriate recipient accounts. Keep escrow separate from treasury cash. Balance immutable journals per asset and unique event. Use correcting journals for discrepancies.
- Claim outbox jobs with SKIP LOCKED and leases. Serialize treasury sequences, check coverage, save signed envelope references securely before send, reconcile by hash before resubmission and retry only when safe. Use jittered exponential backoff, bounded attempts and manual review. Recover after crashes between external writes and local commits.
- Track RPC and facilitator status, ledger cursor and event index. Deduplicate by network, transaction and event index. Verify expected contract, allocation, parties, amounts and asset. Recover cursor gaps via known transactions or historical indexer. Freeze affected sales on missing evidence. Keep valid refunds available.
- Reconcile daily and at demo end. Compare stock identities, usage receipts, journals, treasury opening balance plus flows, outstanding liability coverage, each deal and remaining escrow. Surface pending ages, discrepancies and audited recovery actions in private admin. Exercise revoke, pause, freeze, restart, refund and recovery without generic fund transfer controls.

### M8 · Buyer experience and integration — §§3, 7, 8.1.1, 10

- Swap uses a centered two-mode panel with adjacent route details and collapsible mobile summary. Include searchable model book, provider, evidence, availability, age, common workload, all objectives and advanced constraints. Explain unavailable candidates. Do not imply a guaranteed route from preview.
- Pay per use shows USDC per bounded request. Get API credentials saves a profile and creates or attaches an eligible key without a hold, transaction or fee. Display endpoint, model, profile ID, one-time key, signer guidance and code. Inline test uses the real gateway, shows exact fixed price, approval, pending, response, usage and receipt.
- Buy capacity accepts quantity, budget or Buy All. Review creates the hold and shows countdown, offer, quantity, fees, throughput, validity, refund policy and total. Show signature, pending and confirmed states. Supply allocation ID and key setup only after activation. Explain insufficient quota and expiry.
- Portfolio contains API Keys, Allocations and Activity sections. Include profiles, verified wallets, rotate/revoke confirmation, integration copy, remaining/inflight/consumed, expiry, escrow, releases, refunds, use-in-Swap and explorer links. Cross-check Sell and buyer history against the same receipts.
- Ship reusable TypeScript client using installed official SDK, agent example, curl challenge and prepaid examples and README. Use bearer key, stable idempotency, X-Route-Profile-ID and explicit payment mode. Verify scheme, network, asset, recipient, quote, per-call and cumulative limits before local signing. Reserve client budget across concurrent requests and unresolved payments. Decline safely. Allocation example needs no payment signer.
- Test keyboard, labels, contrast, modal focus, mobile book, text status alongside color, loading, actionable empty states, retry, wrong network, disconnected wallet, decline, insufficient funds, expired quote, unknown payment, exhausted stock, failure/refund and forbidden access. Poll with bounded backoff. Prevent duplicate actions. Keep secrets out of browser persistence and analytics.

### M9 · Verification and deployment rehearsal — §§9, 11, 13

- Run unit/property tests on money, routing, adapter mapping and state transitions. Use Supertest and real Postgres for ownership, concurrency and restart tests. Mix 50 simultaneous last-unit attempts across live and bulk offers, shared credentials, midnight rollover and delayed confirmation. Check conservation after each run.
- Benchmark routing alone on 1,000 seeded offers. Record hardware, dataset, warm-up, iteration count, raw samples and p50/p95. Require p95 below 100 ms excluding network, payment and provider time. Measure chain and upstream separately.
- Run Rust unit and deployed WASM tests, mocked facilitator faults, real Testnet success, browser Playwright desktop/mobile and restricted agent paths. Inspect sanitized logs, traces, public payloads and build output for leakage. Record build ID, environment, expected/actual, evidence and unresolved issues for each case below.
- Provision same-origin TLS web/API, separate worker, managed PostgreSQL, restricted secret access, backups and restore rehearsal. Validate every §13 environment variable through a typed template. Expose only public API/network/contract config. Fail closed on dependency or network mismatch. Separate liveness from DB, asset, authority and cached facilitator readiness.
- Instrument redacted Pino correlation IDs, QPS, route/upstream p50/p95, success, fallback, breaker state, holds, payment/refund age, payout lag and ledger mismatches. Alert on stuck holds, invalid inventory and insufficient funds. Rehearse affected-sales pause, app rollback, forward-safe migrations and worker resumption.
- CI gates include lint, typecheck, unit, SQL integration, Rust tests, WASM, browser tests, secret/dependency scans and container builds. Run funded smoke tests in a protected environment. Require clean setup via one documented command wrapping install, Compose, migrate, seed and dev. Verify §13 test, deploy and demo commands separately.

### M10 · Demonstration and sign-off — §§12–15

- Rehearse a 3–5 minute run. Publish A at 0.7x and B at 0.8x, show routing and outage, configure a key free, prove the 402 and payout, buy capacity, consume three times, show cumulative releases, expire, refund and reconcile. Label controlled responses throughout.
- Package deployment URL, repository, reproducible README, architecture and trust diagram, PRD, API/client docs, test report, actual network/contract IDs and transaction links, video, pitch, limitations, team and verified track details. Remove secret material and reusable signed envelopes. Verify the public links from a clean browser.
- Release only with reconciled balances, reproducible setup, both live Testnet rails and passing P0 checks. Record any incomplete submission explicitly. No mainnet claims.

## 4. Requirements audit and future scope

Sections 1–3 map to M1–M8, §4 to M0–M1, §§5–6 to M1–M3 and M6–M7, §7 to the API register, §8 to M0 and M4–M8, §9 to M1–M2 and M4–M9, §10 to M1/M2/M8, §11 to M7–M9 and the test register, §§12–15 to M0/M9/M10. The registers below track planned coverage only.

**P1 after stable P0** — Add bulk streaming only with reliable final metering, richer analytics and routing telemetry, fixed-price image adapter, provider preferences, payout batching, approved live adapters, market SSE and expanded developer docs. For lower-cost post-payment fallback require verified partial-refund accounting first.

**P2 research** — Evaluate anonymous x402, persistent bids, API swaps, transferability, auctions, more categories, inventory proof, variable authorization, independent usage attestation, multi-region operation, organizations, disputes, external audit and fiat access separately. Keep arbitrary proxying, prohibited resale, token speculation, public secrets and mainnet outside this build.

**Before any production decision** — Resolve provider partnerships, enforceability, liquidity, seller vetting, cancellation, pricing, SLA, stronger meter evidence, jurisdiction, compliance, privacy, terms, managed KMS, external security audit, operational funding and support.

### Database register · §6

Group tables by primary feature. Create dependencies earlier where needed, especially the allocation foreign keys and ledger infrastructure.

| Work package | Tables |
|---|---|
| M1 identity | `users`, `auth_challenges`, `sessions`, `api_keys`, `route_profiles`, `payment_wallets` |
| M2 supply | `providers`, `models`, `provider_models`, `model_prices`, `credentials`, `supply_pools`, `offers` |
| M3 routing | `offer_health`, `offer_daily_usage`, `quotes`, `inventory_holds` |
| M6 bulk | `allocations` |
| M4 gateway | `api_requests`, `request_attempts`, `usage_records`, `response_cache`, `payments` |
| M4–M7 transfers | `payouts`, `refunds` |
| M1 shared accounting and jobs | `ledger_accounts`, `ledger_journals`, `ledger_entries`, `chain_transactions`, `chain_events`, `outbox_jobs`, `audit_events` |

### API register · §7

| Build | Method and path | Access | Purpose |
|---|---|---|---|
| M1 | `POST /api/v1/auth/challenge` | Public | Issue wallet challenge |
| M1 | `POST /api/v1/auth/verify` | Public | Verify wallet and create session |
| M1 | `POST /api/v1/auth/logout` | Session | Revoke session |
| M1 | `GET /api/v1/me` | Session | Account, roles, wallet |
| M1 | `POST /api/v1/keys` | Session | Create marketplace key, optional route profile association |
| M1 | `POST /api/v1/route-profiles` | Session | Save model/mode/routing constraints, no payment |
| M1 | `GET /api/v1/route-profiles` | Session | List own saved profiles |
| M1 | `PATCH /api/v1/route-profiles/:id` | Owner | Update future routing preferences |
| M1 | `POST /api/v1/payment-wallets/challenge` | Session | Challenge for delegated payment address |
| M1 | `POST /api/v1/payment-wallets/verify` | Session | Verify delegated payment wallet ownership |
| M1 | `GET /api/v1/keys` | Session | List redacted keys |
| M1 | `DELETE /api/v1/keys/:id` | Session | Revoke owned key |
| M2 | `GET /api/v1/providers` | Public | Approved providers/models |
| M2 | `POST /api/v1/seller/credentials` | Seller | Encrypt and validate dedicated key |
| M2 | `POST /api/v1/seller/pools` | Seller | Propose capacity pool |
| M2 | `POST /api/v1/seller/offers` | Seller | Create offer |
| M2 | `PATCH /api/v1/seller/offers/:id` | Owner | Update future pricing/status |
| M2 | `GET /api/v1/seller/offers` | Seller | My listings |
| M7 | `GET /api/v1/seller/earnings` | Seller | Accrued and confirmed payouts |
| M3 | `GET /api/v1/market/offers` | Public | Filter/paginate |
| M3 | `GET /api/v1/market/models/:id/book` | Public | Sorted offers and aggregate supply |
| M3 | `POST /api/v1/routes/preview` | Public/rate-limited | Explain estimated route · no hold/payment |
| M6 | `POST /api/v1/bulk/quotes` | Buyer | Create binding stock hold and escrow quote |
| M6 | `POST /api/v1/bulk/quotes/:id/prepare` | Buyer | Prepare exact authorized Soroban tx |
| M6 | `POST /api/v1/bulk/quotes/:id/submit` | Buyer | Submit signed envelope · monitor async |
| M6 | `GET /api/v1/bulk/quotes/:id` | Owner | Quote/chain status |
| M6 | `GET /api/v1/allocations` | Buyer | Purchased allocations |
| M6 | `GET /api/v1/allocations/:id` | Owner | Balance/receipts |
| M6 | `POST /api/v1/allocations/:id/close` | Owner | Request eligible close/refund |
| M4 | `GET /api/v1/requests/:id` | Owner via scoped key/session | Request/settlement receipt |
| M4 | `GET /api/v1/requests` | Session | Buyer/seller permitted usage view |
| M2 | `GET /v1/models` | Public | OpenAI-compatible canonical catalog |
| M4/M6 | `POST /v1/chat/completions` | Key + x402 proof, or key + allocation | Execute bounded request |
| M7 | `GET /api/v1/admin/reconcile` | Admin | Review unresolved payments |
| M2 | `POST /api/v1/admin/pools/:id/approve` | Admin | Approve evidence/enable pool |
| M2 | `POST /api/v1/admin/offers/:id/pause` | Admin | Emergency new-sales pause |
| M1 | `GET /health/live, /health/ready` | Ops | Health and DB readiness |

### Acceptance register · §11.2

| Build | ID | Scenario | Required evidence |
|---|---|---|---|
| M1 | `T01` | Wallet challenge replay, expiry, wrong network | Rejected, no session |
| M1 | `T02` | Cross-tenant credential/allocation/request access | 403/404 · no data leak |
| M3 | `T03` | Sell offer update after quote | Old quote retains snapshots |
| M3 | `T04` | Cheapest offer unhealthy or out of stock | Next eligible offer selected |
| M3 | `T05` | Discount floor / max total / model mismatch | Rejected before funds/execution |
| M3 | `T06` | Latency/reliability route within tolerance | Expected deterministic choice |
| M3 | `T07` | 50 concurrent holds on last stock | No oversell, invariant holds |
| M4 | `T08` | Valid x402 testnet proof | Exactly one confirmed payment/execution/receipt |
| M4 | `T09` | Replay or modified body / wrong asset | Rejected, no duplicate payment/execution |
| M4 | `T10` | Payment timeout then late confirmation | Reconciles original intent, no second charge |
| M4 | `T11` | Upstream definite failure | Safe equal-cost fallback or refund · no double usage |
| M4 | `T12` | Upstream ambiguous timeout | UNKNOWN, no automatic duplicate upstream call |
| M6 | `T13` | Bulk purchase success and duplicate submit | One deal, one allocation, correct reserved stock |
| M6 | `T14` | Bulk usage partial three times | Accurate remaining, monotonic chain payout |
| M6 | `T15` | Buyer attempts use before confirmation or after expiry | Denied |
| M6 | `T16` | Bulk expiry and unspent refund | Exact refundable balance, inventory released |
| M5 | `T17` | Contract unauthorized/duplicate/bounds/overflow | All fail with no fund movement |
| M5 | `T18` | Operator disappears beyond grace | Buyer independently refunds unspent on-chain |
| M7 | `T19` | Payout worker crash after chain send | Reconcile, no duplicate payout |
| M7 | `T20` | Ledger and stock reconciliation | All journal sums zero, liabilities covered, chain mirror accurate |
| M2 | `T21` | SSRF, unknown routes, key redaction | Blocked · sanitized logs |
| M8 | `T22` | E2E seller listing → market → both buyer purchase modes | Pass on responsive browser |
| M8 | `T23` | Declined wallet, insufficient testnet balance | Visible recovery and no false activation |
| M2 | `T24` | Controlled demo quota exceeded provider-side | Reject or reconcile · no guarantee on unverified pool |
| M7 | `T25` | Expired hold with payment in-flight | Do not release until confirmed absent/settled |
| M3 | `T26` | Same credential listed in two offers | Shared pool never double allocated |
| M1 | `T27` | Landing Explore CTA and app navigation | /swap opens, exactly 3 public nav tabs · wallet action separate |
| M8 | `T28` | Configure pay-use key without an API request | No charge, no chain transaction, no stock hold |
| M4 | `T29` | x402 authorized payer mismatch or client budget exceeded | Reject before dispatch · no additional debit |
| M0 | `T30` | Testnet guard on frontend, RPC, x402 and escrow | Reject any mainnet or wrong asset/network operation |
| M6 | `T31` | Prepaid API call using active allocation | No new x402 transfer · only usage settlement |
