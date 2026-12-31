# Tross

Tross is a two-sided API capacity exchange on Stellar Testnet. Sellers verify an upstream API key and publish priced supply. Buyers use the routing engine to compare eligible offers, create one scoped gateway key, and pay for each request in Testnet USDC.

**Live exchange:** [https://tross-nine.vercel.app](https://tross-nine.vercel.app)  
**API health:** [https://tross-api.onrender.com/health/ready](https://tross-api.onrender.com/health/ready)  
**Source:** [https://github.com/nishar-hussain/tross](https://github.com/nishar-hussain/tross)

![Tross landing page on Stellar Testnet](docs/landing.png)

Testnet USDC and XLM have no monetary value. Tross is an unaudited Testnet prototype. It does not provide mainnet settlement or real-money payments.

## What the platform does

- Sellers connect a Stellar wallet, verify a dedicated provider key, set price and capacity, and publish a listing.
- The routing engine ranks eligible offers and rejects any offer that fails the buyer’s rules.
- Buyers create a scoped Tross key for free. The key is shown once.
- Each pay-per-request call receives a fixed quote and settles through x402.
- Portfolio records request status, payment, and payout. Sellers see earnings after a successful call.
- Local Testnet runs can also reserve prepaid capacity through the Soroban escrow. The hosted deployment currently offers pay-per-request listings.

## Seller flow

1. Open **Sell** and connect a seller wallet on Stellar Testnet. The wallet needs Testnet XLM for network fees and a Testnet USDC trustline for payouts.
2. Choose an approved provider and enter a dedicated API key. Confirm that you have permission to list the capacity and store the encrypted key.
3. For ElevenLabs, open **View credit balance** and choose **Check credits**. Tross shows the plan, remaining credits, used credits, the next reset, and the last checked time. A credit check can run before the key is saved, and it does not generate audio.
4. Choose **Verify API**. Tross stores the key encrypted and checks the service. ElevenLabs verification uses 11 real Multilingual v2 characters. After verification, the seller can refresh the credit balance and see whether the current allowance can support a listing.
5. Set the offer. Speech listings use a character allowance and a USDC price per 1,000 characters. Other models use a spending ceiling, a discount from the reference price, a daily limit, and the allowed payment modes.
6. Add a public name and validity period, then choose **Sign & publish**. The listing is recorded on Stellar Testnet.
7. After publication, pause or resume a listing, replace a key, or cancel an offer. Sell shows active listings, reserved units, paid USDC, and earnings. A listing that is no longer eligible appears as off market until it is checked and resumed.

Upstream keys stay encrypted. Buyers never receive the seller’s provider credential.

## Routing engine

In **Swap**, the buyer chooses a model and a routing rule. The engine evaluates current offers and keeps only those that satisfy the request.

| Rule | Result |
| --- | --- |
| Cheapest price | Lowest eligible request price |
| Highest discount | Largest discount from the reference price |
| Fastest | Lowest recorded latency inside the price tolerance |
| Most reliable | Highest smoothed success rate inside the price tolerance |
| Automatic | Price first, then reliability, then latency |
| Manual offer | One seller pinned from the order book |

Advanced filters can set a minimum discount, a maximum USDC amount per request, a price tolerance, a latency ceiling, and an allowed provider. The route preview shows the selected offer, fixed price, discount, latency, reliability, and the number of eligible offers. The order book shows available units, rate, discount, verification state, and trust score. An offer that fails a check shows the reason, such as capacity, price, latency, provider policy, or an open circuit.

## Buyer flow

1. Open **Swap**, connect a buyer wallet, choose a listed model, and review the route preview.
2. Choose **Get API credentials**. Creating the key does not charge USDC. Save the one-time key privately.
3. Call the Tross gateway from an application. Each request uses a fresh idempotency key. Keep that key when retrying the same payment.
4. Authorize the fixed quote in Testnet USDC. The paying wallet can differ from the wallet connected to the Tross account.
5. Open **Portfolio** to review keys, request status, payment, and payout. Keys can be rotated or revoked.

For prepaid use in the local Testnet profile, choose **Buy capacity**, sign the escrow deposit, and send later requests against that allocation. Unused funds return when the allocation closes.

## Hosted deployment

The public frontend runs on Vercel at [https://tross-nine.vercel.app](https://tross-nine.vercel.app). It proxies API traffic to the Render service at `https://tross-api.onrender.com`.

The hosted profile uses Stellar Testnet with `simulation: false`. The controlled sandbox provider is disabled, and ElevenLabs is the enabled provider. Public models appear only when a seller listing is currently eligible. Hosted offers are pay per request. Prepaid capacity remains available in the local Testnet profile with the controlled sandbox provider.

The Render service uses the free plan. It sleeps after 15 minutes without traffic, and the worker pauses with it. The first request after a sleep can take longer while the service starts. The free database expires after 30 days.

`render.yaml` defines the database and web service. The web service runs `scripts/hosted.ts`, which applies migrations and then starts the API and worker in one process. After a backend URL change, set `API_INTERNAL_URL` on Vercel to the Render URL and redeploy the frontend.

## Run locally

Use Node 24, pnpm 10, a running Docker daemon, and the private `.env.testnet` signer configuration. Ports 3000, 4000, and 55440 must be free.

```sh
pnpm install --frozen-lockfile && pnpm dev
```

This creates `.env.usdc` from `.env.testnet` when needed, starts PostgreSQL, applies SQL, launches the API and worker, and serves Tross at [http://localhost:3000](http://localhost:3000). The API health response must report `simulation: false`.

Sign in with Stellar Wallets Kit using Freighter or xBull. Use Freighter for x402 authorization. Use two different Freighter Testnet wallets for seller and buyer. The buyer needs Testnet USDC and enough Testnet XLM for wallet fees. This profile does not mint USDC. Obtain Testnet USDC from an authorized Testnet faucet.

Keep `.env.testnet` and `.env.usdc` private. Do not reuse the local simulation database for Testnet settlement.

### Reset platform records

Stop the app before a reset. The reset removes users, sessions, seller credentials, listings, buyer keys, routes, usage, payments, and local payment history. It refuses to continue while quotes or payment jobs are unfinished.

```sh
TROSS_RESET_CONFIRM=DELETE_ALL_PLATFORM_RECORDS pnpm db:reset:local
TROSS_RESET_CONFIRM=DELETE_ALL_PLATFORM_RECORDS pnpm db:reset:usdc
```

Wallet files and Testnet balances remain usable. Transactions already recorded on Stellar stay on chain. Start `pnpm demo:usdc` after a Testnet reset and create new listings and buyer keys.

## Programmatic access

Set `EXCHANGE_MODEL` from `/v1/models` and `EXCHANGE_API_KEY` in the client environment. The reusable TypeScript wrapper is in `packages/x402-client`. It checks the configured recipient and the per-call and instance budgets. A restarted instance starts with a fresh budget.

For Testnet, the agent also needs a restricted `AGENT_SECRET`, `TREASURY_ADDRESS`, `EXCHANGE_API_URL`, and an authorized payer address. No wallet secret belongs in an HTTP request.

Use the hosted exchange URL, or `http://localhost:3000` for a local run:

```sh
curl -i https://tross-nine.vercel.app/v1/audio/speech \
  -H "Authorization: Bearer $EXCHANGE_API_KEY" \
  -H "Idempotency-Key: $(uuidgen)" \
  -H "X-API-Payment-Mode: x402" \
  -H "Content-Type: application/json" \
  -d '{"input":"Hello Tross"}'
```

Speech input is limited to 500 Unicode code points. The JSON response contains base64 MP3 audio, character usage, and an exchange receipt.

For a local chat request:

```sh
curl -i http://localhost:3000/v1/chat/completions \
  -H "Authorization: Bearer $EXCHANGE_API_KEY" \
  -H "Idempotency-Key: $(uuidgen)" \
  -H "X-API-Payment-Mode: x402" \
  -H "Content-Type: application/json" \
  -d '{"model":"your-listed-model","messages":[{"role":"user","content":"Hello"}],"max_tokens":128}'
```

For prepaid calls, set the payment mode to `allocation` and add `X-Allocation-ID`. The Testnet path uses the official x402 SDK for `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE`, and `X-Quote-ID`. Do not retry a pending debit with a new idempotency key.

## Architecture

```mermaid
flowchart LR
  Wallet --> Web[Next.js on Vercel]
  Web --> API[NestJS on Render]
  Agent --> API
  API --> DB[(PostgreSQL)]
  API --> Vault[Envelope encryption]
  Vault --> Provider[Provider adapter]
  API --> Payment[Stellar exact facilitator]
  Payment --> Stellar[Stellar Testnet]
  DB --> Worker[Outbox worker]
  Worker --> Stellar
  API --> Escrow[Soroban escrow]
  Worker --> Escrow
```

The API uses parameterized SQL, pool locks, and conservation checks. The SQL files are authoritative. Prisma is used for introspection and generation. The outbox uses leased jobs and one advisory-locked worker. The treasury handles x402 payouts and refunds separately from escrow. Tross meters usage. A successful transfer alone does not prove delivery.

## Operations

Run `pnpm reconcile` to compare journals, inventory, and escrow. Investigate any discrepancy before resuming sales.

Authenticated admin controls under `/api/v1/admin` include:

- `POST sales` with a `paused` boolean
- `POST jobs` with a job ID for a reviewed retry
- `POST requests/{id}/resolve` with evidence `CONFIRMED_NO_USAGE` for a refunded live request whose usage was independently confirmed as zero

Use a matching Origin and session. Keep unknown holds in place until their disposition is known. Do not release the same job twice to compensate for a missing response.

## Verification

Use a disposable local database for integration checks. Set `LISTING_FIXTURES=true` only for automated simulations. That flag requires local demo mode and bypasses Testnet publication for fixture users. Leave it unset during manual wallet use.

```sh
pnpm check
pnpm test
pnpm test:verification
pnpm demo
pnpm test:security
pnpm test:wallet
pnpm test:failures
pnpm test:ambiguity
pnpm exec playwright install chromium
pnpm test:e2e
pnpm reconcile
pnpm audit --prod
pnpm build
rustup target add wasm32v1-none
pnpm test:contract
pnpm build:contract
```

## Stellar Testnet

- [Verified contract settings](docs/testnet.json)
- [Escrow deployment transaction](https://stellar.expert/explorer/testnet/tx/b277eaf7100e7b7519b69f32caa09a6df45c9f4bf39a0956330df63ac1cdd232)
- [Stellar x402 integration guide](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide)
- [Implementation evidence](docs/STATUS.md)
- [Testnet payment, payout, and refund evidence](docs/UNIVERSAL_VERIFICATION_STATUS.md)
- [Verification checklist and recovery](docs/VERIFICATION_PLAN.md)
- [Original implementation plan](IMPLEMENTATION_PLAN.md)
- [Route inventory](docs/openapi.json)

`pnpm stellar:verify` performs a read-only settings check. Run `pnpm stellar:deploy:testnet` only for an intended test deployment. Never commit `.env.testnet` or `.env.usdc`. Testnet resets can invalidate deployed addresses.

## ElevenLabs speech

ElevenLabs is enabled in new local Testnet profiles and on the hosted deployment. A provider can be enabled without a public listing. Public models come only from eligible seller offers.

Use a dedicated restricted key with access to subscription details, model metadata, and text to speech. Set a low credit limit with the provider. Keep the key out of chat, logs, and buyer applications. Sellers confirm their own right to offer the service under the [ElevenLabs terms](https://elevenlabs.io/terms-of-use). API verification checks service access. It does not grant resale permission.

The [reference tariff](https://elevenlabs.io/pricing/api) is pinned at USD 0.08 per 1,000 characters. Review that tariff before provider pricing changes, and disable the provider if the pinned rate no longer matches.

For a local agent call:

```sh
EXCHANGE_MODEL=elevenlabs/eleven_multilingual_v2 EXCHANGE_TEXT="Hello Tross" pnpm agent
```

Configure `EXCHANGE_API_KEY`, `EXCHANGE_ROUTE_PROFILE`, `AGENT_SECRET`, `TREASURY_ADDRESS`, and `EXCHANGE_API_URL` in the client process. Run the command from a directory that does not already contain `speech.mp3`.
