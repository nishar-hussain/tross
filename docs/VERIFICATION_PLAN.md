# Tross V2 addendum delivery plan

The current API accepts arbitrary provider names and seller prices, issues synthetic credentials, and routes after settlement to a second offer on failure. The gateway already supports SEP-10, exact Stellar signatures, pool locks, cached receipts and an accounting outbox. Keep those and Soroban allocations. No new navigation or contract.

1. A · Extend the SQL runner with a Prisma migration. Preserve legacy history, deny new quotes without current proof. Implement two fixed adapters, isolated quota, HMAC deduplication, encrypted drafts, evidence and operator decisions. Exercise V01–10 with invalid, free, duplicate, inflated and unknown evidence.
2. B · Centralize publication and eligibility across catalog, preview and locks. Add expiry, revocation, refresh and breaker rules. Integrate masked Sell checks, Swap badges and inventory disclosure. Exercise V11–15 and X19–20 including concurrent holds.
3. C · Keep official exact SDK orchestration. Bind request version and spending limits, claim proof once, reconcile uncertainty and eliminate paid fallback. Check X01–12, X16–18 and X24 with isolated wallets.
4. D · Persist delivery and recovery evidence, surface receipts and protect liabilities. Exercise X13–15 and X21–25 with failure injection, browser checks and separate funded Testnet rehearsal. Only confirmed buyer, seller and refund transactions count as live evidence.

Deploy with sales paused. Inventory report before migration: group credentials and offers by status, count pending payments and outstanding allocations. Apply additive DDL first, deploy API and worker together, reverify and inspect eligible rows before reopening. On failure keep sales paused, preserve journals, secrets and holds, drain funded obligations with compatible worker and roll forward. Never restore the unrestricted publisher against migrated data.

## Operation and release checks

The existing pnpm db:migrate runner applies the baseline and the additive SQL in packages/database/migrations/20261220_verification in one transaction. Prisma reflects the resulting schema. Existing credentials have revision zero and no qualifying evidence. Review old allocations individually before enabling sales. Preserve the previous worker and adapter for any funded legacy allocation until drained. Old synthetic credentials cannot authenticate to the new provider.

For development run pnpm dev. This starts the private controlled HTTP service on loopback port 4197. Its two initial credentials and service access token are generated once in .local/controlled.json. Keep .local/quota.json and that file private and persistent. Only the operator may change an account's failure HTTP code or revoked flag there. Restore failure to zero after a drill. The service debits probes, so a 10-unit account has slightly less than 10 units immediately after verification. Use a ceiling of 8 for the walkthrough.

Run standalone controlled inference with pnpm exec tsx scripts/controlled.ts in the same private network namespace and working directory as the API and worker. For hosted use mount the persistent private directory with owner-only access. Restrict service ingress to local processes. Configure outbound firewall rules for the approved provider, Stellar Testnet and trusted facilitator. Block all other internal and metadata traffic. Never put provider keys or payment signer secrets in frontend environment variables.

OpenRouter requires a TLS origin, OPENROUTER_ENABLED=true and independent approval for the intended use before operating. Only offer this option after reviewing provider terms. A dedicated key needs a positive finite limit. The API checks /key and /models and makes a bounded /chat/completions probe only after consent. No /credits or management key. Model prices come from the provider. The pilot limits the exposed cap even when the key limit is higher. Sellers attest to resale permission when submitting the credential. Tross checks the service without a manual review. Reject promotional or prohibited supply. Permission does not unlock bulk. A second key in a known domain must use the existing pool credential or replace it after obligations drain. Unknown domains never qualify for bulk. Explicitly reverify commercial models after failures to avoid unattended paid probes.

Review GET /api/v1/admin/reconcile for liabilities, jobs and verification outcomes. POST /api/v1/admin/providers/{id} with an enabled boolean toggles a provider. POST /api/v1/admin/offers/{id}/suspend stops sales. Restore with /restore then reverify and resume. A payment without a reliable transaction reference stays pending for operator reconciliation. Do not issue another charge. Requests that crash after funding and before delivery are conservatively refunded by the sweeper. Unknown provider costs keep their holds. Resolve only with independent evidence of zero usage.

## Short demonstration

1. On Sell try an invalid key, then a dedicated sandbox key and a free model. After the probe cooldown choose a paid model. Try 100 units then lower the ceiling to 8.
2. Publish a second seller at a different multiplier. On Swap compare rates, pause the cheaper offer and refresh. Save a profile and issue a key without authorizing payment.
3. Send a request and inspect Portfolio. Verify the exact fixed charge, actual usage, and separate payout. Exercise a bulk purchase on isolated inventory from the same model.
4. Set the chosen controlled account's failure to 402 after verification. Run another call. Check one attempt and full refund with no seller earnings. Restore the account, then reverify.

## Testnet evidence

The read-only rehearsal on 20 December 2026 confirmed the contract settings at ledger 6342588 and local official facilitator registration for exact Stellar Testnet with sponsored fees. The buyer had zero Testnet USDC. No buyer, payout or refund transaction hashes were generated. The existing deployment hash is not payment evidence.

For a funded run follow the README Testnet setup. Use a separate database, new vault and fingerprint secrets, funded fee accounts, the correct USDC trustlines and a dedicated buyer with Testnet USDC. Set X402_FACILITATOR_URL only for an independently trusted HTTPS facilitator supporting exact stellar:testnet. Otherwise the embedded SDK uses its own supported kinds registry. Use the authorized agent with EXCHANGE_MODEL, EXCHANGE_API_KEY, EXCHANGE_ROUTE_PROFILE, EXCHANGE_API_URL, TREASURY_ADDRESS, AGENT_SECRET, MAX_ATOMIC and BUDGET_ATOMIC. Repeat steps 3 and 4, recording distinct confirmed buyer, payout and refund transaction references from receipts. Compare actual payer, treasury, destination and atomic amounts. A simulation, pending status or deployment hash cannot complete X03, X13 or X25.

The local automated suite exercises verification, pricing, duplicate and stale inventory, signed retry concurrency, budgets, error handling, reconciliation and browser flows. Remaining release checks include live provider authorization and metering, external facilitator interoperability, funded transfer event validation and payout recovery, end-to-end network failure injection, production egress controls and operational monitoring.
