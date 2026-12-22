import { writeFileSync, existsSync } from "node:fs";
import { speech, weather } from "../packages/shared/service.ts";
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
if (e.EXCHANGE_MODEL === speech && existsSync("speech.mp3"))
  throw Error("Move speech.mp3 before paying for another request.");
const result =
  e.EXCHANGE_MODEL === speech
    ? await client.speech({ input: e.EXCHANGE_TEXT || "Hello Tross" })
    : e.EXCHANGE_MODEL === weather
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
if (e.EXCHANGE_MODEL === speech) {
  writeFileSync("speech.mp3", Buffer.from(result.audio, "base64"), {
    mode: 0o600,
    flag: "wx",
  });
  console.log("Saved speech.mp3");
}
console.log(result.exchange);
