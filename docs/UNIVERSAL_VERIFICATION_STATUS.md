# Universal verification and trust engine · 22 December 2026

## Testnet acceptance

The seller published a controlled sandbox listing on Stellar Testnet. The first quote expired unpaid when the sponsored fee exceeded the facilitator ceiling. Two subsequent x402 transfers succeeded. Each was 959 atomic units (0.0000959 Testnet USDC). The first request delivered the controlled response and paid the seller once. A forced provider HTTP 402 on the second request produced one full refund and no seller payout. The test offer was closed. USDC moved on Stellar. The upstream computation used a deterministic fixture.

| Event | Stellar Testnet transaction | Network fee in Testnet XLM |
| --- | --- | ---: |
| Registry instance lifetime extension | [ecbb1a7118](https://stellar.expert/explorer/testnet/tx/ecbb1a71186a944ec72ad6b7e6b8612fb2310582ef1df9fa4331efb03cbe043a) | 0.5391334 |
| Registry code lifetime extension | [b63f1f0a50](https://stellar.expert/explorer/testnet/tx/b63f1f0a50bd6aae5e33ccdb24d733e4fd4c352068cdcd130020db28ee0558a4) | 316.5098163 |
| Seller publication | [949575b1f9](https://stellar.expert/explorer/testnet/tx/949575b1f9612229cda67b0f1e6ab5ce6bafce0f3b31b3c25f33dfe4b5326271) | 12.3291955 |
| First buyer payment | [ea5bdf6f0e](https://stellar.expert/explorer/testnet/tx/ea5bdf6f0e11a6adef073ca9f70607a5d7f64713174bda3a0bbb39043ddf4ac9) | 0.0078177 |
| Seller payout | [a2ccde56cc](https://stellar.expert/explorer/testnet/tx/a2ccde56ccc25d130f49c80fa8d12a46ed1578885c4d6d992c29001285800776) | 0.0007244 |
| Second buyer payment | [65c92e90d8](https://stellar.expert/explorer/testnet/tx/65c92e90d89a36e648558f2da8cd3efd2df625258a413826dbe9e06b0b9ba4d2) | 0.0078177 |
| Buyer refund | [b541dfbe86](https://stellar.expert/explorer/testnet/tx/b541dfbe86630d2affd257451d423e6d328b0315e8f0a94275129d8cc406d803) | 0.0007244 |

RPC returned SUCCESS for all seven transactions. The four token events matched the configured asset, buyer, treasury, seller and amounts. Reconciliation reported zero unbalanced journals, stock mismatches, pending or unresolved jobs, and no treasury or escrow discrepancy.

Use this read-only command with the same Testnet account configuration while the RPC retains those transactions. It makes no payments.

```sh
pnpm test:trust:testnet --verify ea5bdf6f0e11a6adef073ca9f70607a5d7f64713174bda3a0bbb39043ddf4ac9 a2ccde56ccc25d130f49c80fa8d12a46ed1578885c4d6d992c29001285800776 65c92e90d89a36e648558f2da8cd3efd2df625258a413826dbe9e06b0b9ba4d2 b541dfbe86630d2affd257451d423e6d328b0315e8f0a94275129d8cc406d803
```

## Operator runbook

1. Use isolated Testnet signers in the ignored .env.testnet file. The paid acceptance script uses AGENT, SELLER, TREASURY and AUTH secret variables with the _SECRET suffix. Keep them outside source control. Start Docker and run `npm run demo:usdc`. The launcher migrates the separate Testnet database. Check /health/ready on port 4000 for ready=true and simulation=false.
2. Review sales controls and the admin verification dashboard. Inspect stale evidence, unconfirmed probe spend, incidents, failures and overdue jobs. Run `node --env-file=.env.usdc --import tsx scripts/reconcile.ts` before resuming paused sales. Investigate RPC availability and treasury solvency first. A pending settlement requires reconciliation before any retry.
3. Check the registry code and instance lifetimes before publication. The existing contract may request a costly lifetime extension below 100,000 remaining ledgers. Simulate and review costs before renewal. The acceptance script rejects a publication fee of 20 Testnet XLM or more. X402_MAX_TRANSACTION_FEE_STROOPS caps the embedded facilitator's sponsored fee per transaction. New USDC demos use 200000, other profiles default to 50000.
4. To intentionally create a fresh paid acceptance run, use `pnpm test:trust:testnet` with the local controlled fixture and funded dedicated accounts. This signs a new listing and two payments with a combined ceiling of 0.002 Testnet USDC. Record the hashes. If interrupted, inspect the request and outbox states before starting anything new.
5. For legacy offers marked REVERIFY_REQUIRED, obtain fresh seller consent and verify the current credential revision and specific service. Resolve any review or price change first. Monitoring requires a separate budget and can be revoked. Never approve a provider solely on a submitted URL or an uploaded specification.

## Implemented and tested scope

- Versioned provider configuration, credential fingerprints, encrypted submissions, immutable service snapshots, queued verification, consent limits, monitoring and incident review. A separate REVIEWER_ADDRESS can co-sign lower probe ceilings.
- Publication, routing and payment checks depend on current evidence. Seller history contributes reliability only after ten classified outcomes. Controlled quota earns no purchased-balance points. OpenRouter requires explicit authorization and remains restricted to service access.
- Seller, buyer and admin views show verification state and eligibility. JSON OpenAPI imports produce review candidates without fetching remote resources. The optional controlled weather operation uses fixed request units and requires ENABLE_GENERIC_ADAPTERS=true on the API, worker and fixture.
- Passed TypeScript, Prisma validation, 11 unit tests, isolated verification, trust, security, failure, ambiguity, weather and browser suites. The browser exercise used simulated settlement for bulk. The paid flow above used Testnet x402. CI now includes trust and weather integration checks.

## Remaining release gates

Independent third-party funding and isolation evidence, a live authorized OpenRouter run, additional provider and metering adapters, general reviewed OpenAPI execution, delegated reservations, live bulk escrow acceptance, exhaustive T01–T45 coverage and external alert delivery remain outstanding. Unknown providers stay blocked. The operator dashboard surfaces alerts in the application. Production readiness and an independent audit remain separate release decisions.
