import { weather } from "../packages/shared/service.ts";
import { createExchangeClient } from "../packages/x402-client/index.ts";
import { createEd25519Signer } from "@x402/stellar";
const e = process.env;
if (!e.EXCHANGE_MODEL) throw Error("Set EXCHANGE_MODEL from /v1/models");
if (!e.EXCHANGE_API_KEY)
  throw Error("Set EXCHANGE_API_KEY in the client process");
const client = createExchangeClient({
  baseURL: e.EXCHANGE_API_URL || "http://localhost:3000",
  apiKey: e.EXCHANGE_API_KEY,
  local: e.LOCAL_DEMO === "true",
  profile: e.EXCHANGE_ROUTE_PROFILE,
  signer: e.AGENT_SECRET
    ? createEd25519Signer(e.AGENT_SECRET, "stellar:testnet")
    : undefined,
  recipient: e.TREASURY_ADDRESS,
  maxPaymentAtomic: e.MAX_ATOMIC || "100000",
  budgetAtomic: e.BUDGET_ATOMIC || "100000",
});
const result =
  e.EXCHANGE_MODEL === weather
    ? await client.weather({ city: "Mumbai" })
    : await client.chat(
        {
          model: e.EXCHANGE_MODEL,
          messages: [{ role: "user", content: "Hello Tross" }],
          max_tokens: 128,
          stream: false,
        },
        e.ALLOCATION_ID,
      );
console.log(result.exchange);
