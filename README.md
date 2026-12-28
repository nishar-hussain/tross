# Tross API Exchange

A two-sided API exchange with one scoped gateway key, pay-per-request quotes and prepaid allocations. Catalog models and offers are created by sellers. The platform uses Stellar Testnet USDC for payments and the deployed Testnet contract for capacity purchases.

[Implementation plan](IMPLEMENTATION_PLAN.md) · [Evidence and gaps](docs/STATUS.md) · [Landing](docs/landing.png) · [Swap](docs/swap.png) · [Mobile landing](docs/landing-mobile.png) · [Mobile Swap](docs/swap-mobile.png) · [Route inventory](docs/openapi.json)

[Verification checklist and recovery](docs/VERIFICATION_PLAN.md)

## Run locally

Use Node 24, pnpm 10, a running Docker daemon, and the private `.env.testnet` signer configuration. Ports 3000, 4000 and 55440 must be free. From the project root run

```sh
pnpm install --frozen-lockfile && pnpm dev
```

This creates `.env.usdc` from `.env.testnet` when needed, starts the separate PostgreSQL database, applies SQL, launches the API and worker, and serves [Tross](http://localhost:3000). The API health response must report `simulation:false`. Sign in with Stellar Wallets Kit using Freighter or xBull. For x402 authorization choose Freighter. Test scripts may use isolated simulated databases, but the platform launcher always uses Stellar Testnet.

### Stellar Testnet USDC

Run `pnpm dev`. It starts the Testnet profile and a separate PostgreSQL database on port 55440. Pay per use uses Stellar Testnet USDC through x402. Capacity purchases use the deployed USDC escrow contract.

Use two different Freighter Testnet wallets for seller and buyer. The buyer must hold Testnet USDC and enough Testnet XLM for wallet fees. The seller needs Testnet XLM to publish a listing. Create and verify a seller credential in Sell, sign and publish a listing, then connect the buyer wallet in Swap and create buyer API credentials. Send requests from an application using the documented endpoint and x402 client. For capacity purchases, sign the deposit transaction in the buyer wallet. Check the transaction hashes and balances in Stellar Testnet before treating any payment as complete. The controlled provider still returns deterministic demonstration responses, while payment settlement is on Testnet.

This profile does not mint or grant USDC. Obtain Testnet USDC through an authorized Testnet faucet. Keep `.env.testnet` and `.env.usdc` private. Do not reuse the local simulation database for Testnet settlement.

### Reset platform records

Stop the app before resetting either database. The reset removes users, sessions, seller credentials, listings, buyer keys, routes, usage, payments and local payment history. It checks for unfinished quotes and payment jobs before deleting records, then restores the built-in provider catalog. Set the explicit confirmation flag for each profile:

```sh
TROSS_RESET_CONFIRM=DELETE_ALL_PLATFORM_RECORDS pnpm db:reset:local
TROSS_RESET_CONFIRM=DELETE_ALL_PLATFORM_RECORDS pnpm db:reset:usdc
```

The Testnet wallet files and their USDC balances remain usable. Transactions already recorded on Stellar are permanent and cannot be removed by a database reset. Start `pnpm demo:usdc` afterward to use the clean Testnet USDC profile. Previously issued marketplace keys and seller listings no longer work; create new ones in the active profile.

1. In Sell, connect the seller wallet, select the provider that issued your restricted API key, verify it, set the service price and capacity ceiling, then choose **Sign & publish**. The listing is published on Stellar Testnet. The seller wallet needs Testnet XLM for network fees and a Testnet USDC trustline to receive payouts. Real provider verification and API requests can use the seller’s provider credits.
2. In Swap, connect the buyer account and choose a listed model. **Get API credentials** creates a scoped Tross key; it does not charge USDC. Save the one-time key privately.
3. Send a request with the x402 client. Each request shows a fixed quote and asks a wallet to authorize payment in Testnet USDC. The paying wallet can differ from the wallet connected to the Tross account that owns the API key. The payer needs Testnet USDC and enough Testnet XLM for network fees.
4. For prepaid usage, choose **Buy capacity**, review and sign the deposit transaction, then send requests with the selected allocation. Portfolio shows the allocation and payment activity.
5. In Sell, pause or resume an offer and review earnings. Visit /admin with the configured administrator wallet for reconciliation. Check transaction hashes and balances on Stellar Testnet before treating a payment or payout as complete.

## Programmatic access

Set EXCHANGE_MODEL from /v1/models and EXCHANGE_API_KEY in the client environment. LOCAL_DEMO=true pnpm agent uses the local confirmation path. For prepaid use also set ALLOCATION_ID. The reusable TypeScript wrapper is in packages/x402-client. It checks the configured recipient and per-call and instance budgets. A restarted instance has a fresh budget. For Testnet the agent needs its own restricted AGENT_SECRET, TREASURY_ADDRESS, EXCHANGE_API_URL and an authorized payer address. No wallet secret belongs in an HTTP request.

Request a price using a fresh idempotency key. Retain that key across the payment retry. A new logical request needs a new key.

```sh
curl -i http://localhost:3000/v1/chat/completions \
  -H "Authorization: Bearer $EXCHANGE_API_KEY" \
  -H "Idempotency-Key: $(uuidgen)" \
  -H 'X-API-Payment-Mode: x402' \
  -H 'Content-Type: application/json' \
  -d '{"model":"your-listed-model","messages":[{"role":"user","content":"Hello"}],"max_tokens":128}'
```

For prepaid calls change the mode to allocation and add X-Allocation-ID. The Testnet path uses the official x402 SDK to handle PAYMENT-REQUIRED, PAYMENT-SIGNATURE and PAYMENT-RESPONSE plus X-Quote-ID. Local simulations use a clearly separate confirmation token. Never blindly retry a pending debit with a new ID.

## Architecture and operations

```mermaid
flowchart LR
  Wallet --> Web[Next.js]
  Web --> API[NestJS]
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

The API uses parameterized SQL with pool locks and conservation checks. The SQL file is authoritative. Prisma introspection and generation are available via pnpm exec prisma generate. The outbox uses leased jobs and one advisory-locked worker. The treasury handles x402 payouts and refunds separately from escrow. The operator is trusted to meter usage. A successful transfer alone does not establish delivery.

Run pnpm reconcile to compare journals, inventory and escrow. Investigate all discrepancies before resuming new sales. The authenticated admin controls under /api/v1/admin include POST sales with a paused boolean, POST jobs with a job ID for reviewed retries, and POST requests/{id}/resolve with evidence CONFIRMED_NO_USAGE for refunded live requests with independently verified zero usage. Use a matching Origin and session. Preserve all unknown holds until their disposition is known. Never release a job twice to compensate for a missing response.

For hosted rehearsal use the backend and frontend targets in infra/Dockerfile, separate API and worker processes, a single TLS origin, private PostgreSQL and a secret manager. Run pnpm db:migrate before starting either backend process. Use pnpm worker as the worker command. Back up the database and vault material separately before migrations. On failure pause sales, restore the previous compatible application, reconcile chain activity since the backup and apply a forward fix. The hosted deployment is unverified.

### Render free plan

`render.yaml` creates one free Postgres database and one free web service. The web service runs `scripts/hosted.ts`, which migrates the database and then runs the API and worker in one process. The controlled sandbox provider is disabled there, so only real providers such as ElevenLabs can be listed and prepaid capacity is unavailable. The free service sleeps after 15 minutes without traffic, and the worker pauses with it. The free database expires after 30 days. After deploying, set `API_INTERNAL_URL` on Vercel to the Render URL and redeploy the frontend.

## Verification

Use a disposable local demo database for integration checks. Start the API with LISTING_FIXTURES=true only for these automated simulations. The flag requires local demo mode and bypasses Testnet publication for fixture users. Keep it unset during manual wallet use. These scripts create test data, modify their own sandbox quota and force expiry. Keep API, worker and web running. Run the production build separately from the development server.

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

[Verified contract settings](docs/testnet.json) · [Deployment transaction](https://stellar.expert/explorer/testnet/tx/b277eaf7100e7b7519b69f32caa09a6df45c9f4bf39a0956330df63ac1cdd232) · [Stellar x402 integration guide](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide)

The Testnet deploy tool generates isolated development identities in .env.testnet, funds XLM through Friendbot, establishes USDC trustlines, uploads WASM and deploys the escrow. Run pnpm stellar:verify for a read-only settings check. Run pnpm stellar:deploy:testnet only for an intended test deployment. Never commit either environment file or distribute the combined development key file. Testnet resets can invalidate these addresses.

A funded rehearsal requires a separate empty database, LOCAL_DEMO=false, a fresh VAULT_KEY, WEB_ORIGIN with TLS, ADMIN_ADDRESS, the contract ID and isolated API/worker credentials from .env.example. Set these through the process environment. Do not run the local seed script or pnpm dev against Testnet. Provision a buyer with test USDC and a separate seller with the correct trustline. The buyer escape tool pnpm stellar:refund takes ALLOCATION_ID, CAPACITY_ESCROW_CONTRACT_ID and the original buyer’s local AGENT_SECRET after grace. Test this independently before relying on it.

**Unaudited prototype.** No public hosting, mainnet support, external provider resale permission or real-money operation is implied.

## ElevenLabs speech on Stellar Testnet

Start `npm run demo:usdc`. New profiles enable ElevenLabs. For existing profiles set `ELEVENLABS_ENABLED=true` in .env.usdc and restart the launcher. Confirm that /api/v1/providers lists elevenlabs in registry. A provider can be enabled without a public listing. Public models come from eligible seller offers only.

### Seller

1. In Sell choose ElevenLabs. Use a dedicated restricted key with access to [subscription details](https://elevenlabs.io/docs/api-reference/user/subscription/get), [model metadata](https://elevenlabs.io/docs/api-reference/models/list) and [text to speech](https://elevenlabs.io/docs/api-reference/text-to-speech/convert). Set a low credit limit with the provider. Keep the key out of chat, logs and buyer applications.
2. Optionally open **View credit balance** and select **Check credits**. User Read alone lets you see free or paid credits without saving the key or generating audio. To sell, confirm permission and select **Verify API**. Tross saves the key encrypted and checks Multilingual v2 once with “Hello Tross”. Each verification uses 11 real provider characters, even on Testnet. The form requests no recurring checks.
3. Enter the number of characters to sell and a USDC price per 1,000 characters. For example, at 0.056 USDC, a 100-character request costs 0.0056 USDC with zero fees. Buyers authorize each request through x402. Account credits are shared and the key may have a lower limit.
4. Review the public name and duration, select **Sign & publish** and check the Testnet XLM fee in your wallet. Sellers confirm their own right to offer the service under the [provider terms](https://elevenlabs.io/terms-of-use). API verification checks service access only. Tross no longer requires an operator review for x402. For a previously pending key, enter it again, confirm permission and verify once.

### Buyer

Choose the listed speech model and get a scoped marketplace key and route profile. The Tross client handles the x402 challenge for POST /v1/audio/speech with a JSON body such as `{"input":"Hello Tross"}`. Maximum length is 500 Unicode code points. The input goes to ElevenLabs. The JSON response contains base64 MP3 in audio, usage.characters and an exchange receipt. Use the same idempotency key for retries of identical input.

Configure the client process with EXCHANGE_API_KEY, EXCHANGE_ROUTE_PROFILE, AGENT_SECRET for a restricted Testnet buyer and TREASURY_ADDRESS from the trusted deployment. Use the configured WEB_ORIGIN for EXCHANGE_API_URL. Run from a directory without an existing speech.mp3.

```sh
EXCHANGE_MODEL=elevenlabs/eleven_multilingual_v2 EXCHANGE_TEXT="Hello Tross" pnpm agent
```

The [reference tariff](https://elevenlabs.io/pricing/api) is pinned at USD 0.08 per 1,000 characters. Each character costs 800 reference atomic units. At 7000 basis points, 11 characters cost 0.000616 Testnet USDC before fees. A seller's actual subscription cost may differ. Review the tariff before provider pricing changes and disable the provider if it no longer matches.

### Verification

Run `pnpm test` for pricing, input, subscription and MP3 validation. Run `LISTING_FIXTURES=true pnpm exec tsx scripts/speech-integration.ts` only against a disposable migrated simulator database with no other running API or worker. This test intercepts provider requests inside the test process, uses simulated settlement, and checks one-step verification and seller attestation, publication, buyer response, replay and refund queue. It makes no live ElevenLabs calls.
