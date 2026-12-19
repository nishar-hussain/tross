# Tross API Exchange

A two-sided API exchange with one scoped gateway key, pay-per-request quotes and prepaid allocations. Catalog models and offers are created by sellers. The default build uses **local simulated settlement** and a deterministic sandbox inference adapter. The deployed Testnet contract is separate. Simulation sends no payments and generates no chain hashes.

[Implementation plan](IMPLEMENTATION_PLAN.md) · [Evidence and gaps](docs/STATUS.md) · [Landing](docs/landing.png) · [Swap](docs/swap.png) · [Mobile landing](docs/landing-mobile.png) · [Mobile Swap](docs/swap-mobile.png) · [Route inventory](docs/openapi.json)

## Run locally

Use Node 24, pnpm 10 and a running Docker daemon. Ports 3000, 4000 and 55439 must be free. From the project root run

```sh
pnpm install --frozen-lockfile && pnpm dev
```

This generates a private local configuration on first launch, starts PostgreSQL 19, applies SQL, launches the API and worker, and serves [Tross](http://localhost:3000). In development, localhost and 127.0.0.1 work on the configured port. Sign in again if you switch hosts. Keep the database volume and .env together. The vault key is required to decrypt existing records. Use Stellar Wallets Kit with Freighter (Varial) or xBull to sign the Stellar Testnet challenge. For x402 authorization choose Freighter. LOCAL_DEMO controls simulated settlement and sandbox provisioning. Admin access requires the verified wallet matching ADMIN_ADDRESS. Seed and test scripts sign challenges with isolated test identities under .local/wallets. Never expose the local simulator to a public network.

1. First connect a seller wallet and publish a model listing under Sell. Then open Swap, connect a wallet, approve the Testnet challenge and select **Get API credentials**. Save the one-time key privately. No stock or USDC is reserved during setup.
2. Expand **Test API request**. The simulated 402 challenge asks for explicit approval. The successful fixed price covers the requested bound, even when the actual output is shorter.
3. Select **Buy capacity**, review and confirm. Send another request using the selected allocation. The worker pays cumulative usage. Portfolio shows the allocation, releases and activity. After a reload enter the saved key again.
4. Use Sell with your own wallet to publish an offer, pause new sales or review earnings. Visit /admin with the configured administrator wallet for reconciliation.
5. The automated demo below creates temporary test listings in its isolated test database. Interactive allocations last up to a day.

## Programmatic access

Set EXCHANGE_API_KEY in the client environment. LOCAL_DEMO=true pnpm agent uses the local confirmation path. For prepaid use also set ALLOCATION_ID. The reusable TypeScript wrapper is in packages/x402-client. It checks the configured recipient and per-call and instance budgets. A restarted instance has a fresh budget. For Testnet the agent needs its own restricted AGENT_SECRET, TREASURY_ADDRESS, EXCHANGE_API_URL and an authorized payer address. No wallet secret belongs in an HTTP request.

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

## Verification

Use a disposable local demo database for integration checks. These scripts create test data, modify their own sandbox quota and force expiry. Keep API, worker and web running. Run the production build separately from the development server.

```sh
pnpm check
pnpm test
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
