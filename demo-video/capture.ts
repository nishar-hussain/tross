import { chromium, type Page } from "@playwright/test";
import {
  Keypair,
  Networks,
  Transaction,
  WebAuth,
} from "@stellar/stellar-sdk";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { createExchangeClient } from "../packages/x402-client/index.ts";
import { createEd25519Signer } from "@x402/stellar";
import { controlledKey } from "../scripts/fixtures.ts";

const root = new URL(".", import.meta.url).pathname;
const out = root + "capture";
const shots = out + "/shots";
mkdirSync(shots, { recursive: true });

const seller = Keypair.fromSecret(process.env.SELLER_SECRET!);
const buyer = Keypair.fromSecret(process.env.AGENT_SECRET!);
const treasury = Keypair.fromSecret(process.env.TREASURY_SECRET!).publicKey();
const auth = Keypair.fromSecret(process.env.AUTH_SECRET!);

let active = seller;
const log: string[] = [];
const note = (line: string) => {
  log.push(line);
  console.log(line);
};

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false });
}

async function installWallet(page: Page) {
  await page.exposeFunction("demoPublicKey", () => active.publicKey());
  await page.exposeFunction("demoSignTransaction", (txXdr: string) => {
    const tx = new Transaction(txXdr, Networks.TESTNET);
    tx.sign(active);
    return tx.toXDR();
  });
  await page.addInitScript({
    content: `(() => {
      const reply = (messageId, payload) => {
        window.postMessage({
          source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
          messagedId: messageId,
          ...payload,
        }, location.origin);
      };
      window.addEventListener("message", async (event) => {
        if (event.origin !== location.origin || event.source !== window) return;
        if (!event.data || event.data.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        const { type, messageId, transactionXdr } = event.data;
        const networkDetails = {
          network: "TESTNET",
          networkName: "TESTNET",
          networkUrl: "https://horizon-testnet.stellar.org",
          networkPassphrase: "Test SDF Network ; September 2015",
          sorobanRpcUrl: "https://soroban-testnet.stellar.org",
        };
        try {
          const publicKey = await window.demoPublicKey();
          if (type === "REQUEST_CONNECTION_STATUS") return reply(messageId, { isConnected: true });
          if (type === "REQUEST_ALLOWED_STATUS" || type === "SET_ALLOWED_STATUS") return reply(messageId, { isAllowed: true });
          if (type === "REQUEST_ACCESS" || type === "REQUEST_PUBLIC_KEY") return reply(messageId, { publicKey });
          if (type === "REQUEST_NETWORK") return reply(messageId, { network: "TESTNET", networkPassphrase: networkDetails.networkPassphrase });
          if (type === "REQUEST_NETWORK_DETAILS") return reply(messageId, { networkDetails });
          if (type === "SUBMIT_TRANSACTION") {
            const signedTransaction = await window.demoSignTransaction(transactionXdr);
            return reply(messageId, { signedTransaction, signerAddress: publicKey });
          }
          reply(messageId, {});
        } catch (error) {
          reply(messageId, { apiError: { code: -1, message: error && error.message ? error.message : "Wallet failed" } });
        }
      });
    })();`,
  });
}

async function connect(page: Page) {
  await page.getByRole("button", { name: /Connect wallet|Switch wallet/ }).first().click();
  const freighter = page.getByText("Freighter (Varial)", { exact: true }).first();
  await freighter.waitFor({ timeout: 10000 });
  await freighter.click();
  await page
    .locator("button.wallet")
    .filter({ hasText: active.publicKey().slice(0, 4) })
    .waitFor({ timeout: 20000 });
}

async function apiSession(key: Keypair) {
  const wallet = key.publicKey();
  const challengeResponse = await fetch("http://localhost:3000/api/v1/auth/challenge", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
    },
    body: JSON.stringify({ wallet }),
  });
  const challenge = await challengeResponse.json();
  if (!challengeResponse.ok || !challenge.xdr)
    throw new Error("Challenge failed " + (challenge.error?.code || challengeResponse.status));
  const tx = new Transaction(challenge.xdr, Networks.TESTNET);
  WebAuth.readChallengeTx(
    challenge.xdr,
    auth.publicKey(),
    Networks.TESTNET,
    "localhost",
    "localhost",
  );
  tx.sign(key);
  const verified = await fetch("http://localhost:3000/api/v1/auth/verify", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
    },
    body: JSON.stringify({ wallet, xdr: tx.toXDR() }),
  });
  const cookie = verified.headers.get("set-cookie")?.split(";")[0];
  if (!verified.ok || !cookie) throw new Error("Wallet session failed");
  return async (path: string, body?: unknown, method = body ? "POST" : "GET") => {
    const response = await fetch("http://localhost:3000/api/v1/" + path, {
      method,
      headers: {
        cookie,
        origin: "http://localhost:3000",
        "content-type": "application/json",
        "idempotency-key": crypto.randomUUID(),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    if (!response.ok)
      throw new Error(path + " " + (data.error?.code || response.status));
    return data;
  };
}

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: out + "/video", size: { width: 1440, height: 900 } },
});
const page = await context.newPage();
page.setDefaultTimeout(30000);
page.on("pageerror", (error) => console.error("page", error.message));

try {
  await installWallet(page);
  await page.goto("http://localhost:3000/", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: /API capacity/ }).waitFor();
  await page.waitForTimeout(1400);
  await shot(page, "01-landing");
  note("landing");

  await page.getByRole("link", { name: "Sell capacity" }).click();
  await page.getByRole("heading", { name: "Sell capacity" }).waitFor();
  await shot(page, "02-sell-signed-out");
  active = seller;
  await connect(page);
  await page.getByText("Stellar Testnet · Test assets only").waitFor();
  await shot(page, "03-seller-connected");
  note("seller connected");

  const sell = await apiSession(seller);
  const model = "demo-chat-v1";
  const credential = await sell("seller/credentials", {
    provider: "controlled-demo",
    attest: true,
    secret: controlledKey(),
  });
  const job = await sell("seller/credentials/" + credential.id + "/verify", {
    model,
    budget: "100000",
    expectedCredentialRevision: credential.revision,
    consent: true,
    async: true,
  });
  let verified: any;
  for (let i = 0; i < 40; i++) {
    verified = await sell(job.poll);
    if (verified.status === "VERIFIED" || verified.status === "FAILED") break;
    await wait(1000);
  }
  if (verified?.status !== "VERIFIED")
    throw new Error("Seller verification failed");
  note("seller api verified");

  const expiresAt = new Date(Date.now() + 7 * 86400000);
  const pool = await sell("seller/pools", {
    credentialId: credential.id,
    capacity: "1000000",
    expiresAt,
  });
  const offer = await sell("seller/offers", {
    poolId: pool.id,
    providerModelId: model,
    label: "Hackathon route",
    multiplierBps: 7000,
    allowPayPerUse: true,
    allowBulk: true,
    dailyCapRefAtomic: "1000000",
    expiresAt,
  });
  const prepared = await sell("seller/offers/" + offer.id + "/prepare", {});
  const listingTx = new Transaction(prepared.xdr, Networks.TESTNET);
  if (BigInt(listingTx.fee) >= 200000000n)
    throw new Error("Listing fee is too high for this demo");
  listingTx.sign(seller);
  const listed = await sell("seller/offers/" + offer.id + "/submit", {
    xdr: listingTx.toXDR(),
  });
  if (listed.status !== "ACTIVE") throw new Error("Listing did not become active");
  note("listing " + listed.listing_tx);

  await page.reload({ waitUntil: "networkidle" });
  await page.getByText("Hackathon route").first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1000);
  await shot(page, "04-listing-published");

  await page.locator("button.wallet").click();
  active = buyer;
  await page.getByRole("button", { name: "Switch wallet" }).click();
  const freighter = page.getByText("Freighter (Varial)", { exact: true }).first();
  await freighter.waitFor({ timeout: 10000 });
  await freighter.click();
  await page
    .locator("button.wallet")
    .filter({ hasText: buyer.publicKey().slice(0, 4) })
    .waitFor({ timeout: 20000 });
  note("buyer connected");

  await page.getByRole("link", { name: "Swap", exact: true }).click();
  await page.getByText("Hackathon route").first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(1200);
  await shot(page, "05-swap-route");

  await page.getByRole("button", { name: "Get API credentials" }).click();
  await page.getByText("Copy your key now").waitFor({ timeout: 30000 });
  const secretText = await page.locator(".secret").innerText();
  const apiKey = secretText
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length >= 20 && !line.includes(" "));
  if (!apiKey) throw new Error("API key was not shown");
  writeFileSync(out + "/buyer-key.txt", apiKey, { mode: 0o600 });
  await shot(page, "06-credentials");
  await page.getByRole("button", { name: "Hide key" }).click();
  note("buyer credentials created");

  const client = createExchangeClient({
    baseURL: "http://localhost:3000",
    apiKey,
    signer: createEd25519Signer(process.env.AGENT_SECRET!, "stellar:testnet"),
    recipient: treasury,
    maxPaymentAtomic: "100000",
    budgetAtomic: "100000",
  });
  const paid = await client.chat({
    model,
    messages: [{ role: "user", content: "Hello Tross" }],
    max_tokens: 128,
    stream: false,
  });
  note("paid request completed");

  const buy = await apiSession(buyer);
  let receipt: any;
  for (let i = 0; i < 40; i++) {
    const rows = await buy("requests");
    receipt = rows.find((row: any) => row.payouts?.[0]?.tx || row.tx);
    if (receipt?.payouts?.[0]?.tx) break;
    await wait(1500);
  }

  await page.getByRole("link", { name: "Portfolio", exact: true }).click();
  await page.waitForTimeout(1800);
  await shot(page, "07-buyer-portfolio");

  await page.locator("button.wallet").click();
  active = seller;
  await page.getByRole("button", { name: "Switch wallet" }).click();
  const again = page.getByText("Freighter (Varial)", { exact: true }).first();
  await again.waitFor({ timeout: 10000 });
  await again.click();
  await page
    .locator("button.wallet")
    .filter({ hasText: seller.publicKey().slice(0, 4) })
    .waitFor({ timeout: 20000 });
  await page.getByRole("link", { name: "Sell", exact: true }).click();
  await page.waitForTimeout(1800);
  await shot(page, "08-seller-earnings");

  const evidence = {
    listing: listed.listing_tx,
    payment: receipt?.tx || null,
    payout: receipt?.payouts?.[0]?.tx || null,
    amount: receipt?.amount || null,
    model,
    reply: paid.choices?.[0]?.message?.content || null,
  };
  writeFileSync(out + "/evidence.json", JSON.stringify(evidence, null, 2));
  note("evidence " + JSON.stringify(evidence));

  if (listed.listing_tx) {
    await page.goto(
      "https://stellar.expert/explorer/testnet/tx/" + listed.listing_tx,
      { waitUntil: "domcontentloaded" },
    );
    await page.waitForTimeout(3500);
    await shot(page, "09-listing-tx");
  }
  if (evidence.payment) {
    await page.goto(
      "https://stellar.expert/explorer/testnet/tx/" + evidence.payment,
      { waitUntil: "domcontentloaded" },
    );
    await page.waitForTimeout(3500);
    await shot(page, "10-payment-tx");
  }

  await page.goto("https://tross-nine.vercel.app/", {
    waitUntil: "domcontentloaded",
  });
  await page.getByRole("heading", { name: /API capacity/ }).waitFor({
    timeout: 30000,
  });
  await page.waitForTimeout(1500);
  await shot(page, "11-hosted-landing");
  await page.goto("https://tross-nine.vercel.app/swap", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForTimeout(2000);
  await shot(page, "12-hosted-swap");
  note("hosted site captured");
} catch (error) {
  await shot(page, "error").catch(() => {});
  writeFileSync(
    out + "/error.txt",
    error instanceof Error ? error.stack || error.message : String(error),
  );
  throw error;
} finally {
  writeFileSync(out + "/log.txt", log.join("\n") + "\n");
  await context.close();
  await browser.close();
}
