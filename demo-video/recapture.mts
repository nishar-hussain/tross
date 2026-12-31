import { chromium, type Locator, type Page } from "@playwright/test";
import { Keypair, Networks, Transaction, WebAuth } from "@stellar/stellar-sdk";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";
import { createExchangeClient } from "../packages/x402-client/index.ts";
import { createEd25519Signer } from "@x402/stellar";
import { controlledKey } from "../scripts/fixtures.ts";

const root = new URL(".", import.meta.url).pathname;
const out = root + "capture/walkthrough";
mkdirSync(out, { recursive: true });

const seller = Keypair.fromSecret(process.env.SELLER_SECRET!);
const buyer = Keypair.fromSecret(process.env.AGENT_SECRET!);
const treasury = Keypair.fromSecret(process.env.TREASURY_SECRET!).publicKey();
const auth = Keypair.fromSecret(process.env.AUTH_SECRET!);

let active = seller;
let capturedKey = "";
const marks: { name: string; t: number }[] = [];
let started = 0;
const mark = (name: string) => {
  marks.push({ name, t: started ? (Date.now() - started) / 1000 : 0 });
  console.log(name);
};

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
    if (!response.ok) throw new Error(path + " " + (data.error?.code || response.status));
    return data;
  };
}

async function marketReady() {
  const response = await fetch("http://localhost:3000/api/v1/market/offers");
  const data = await response.json();
  return (data.offers || []).some(
    (offer: { model?: string; label?: string }) =>
      offer.model === "demo-chat-v1" || offer.label === "Hackathon route",
  );
}

async function prepareMarket() {
  if (await marketReady()) return null;
  const sell = await apiSession(seller);
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const existing = await db.query(
    `select c.id, c.revision from credentials c
     join users u on u.id=c.owner
     where u.wallet=$1 and c.provider='controlled-demo' and c.status='VERIFIED'
     order by c.checked_at desc nulls last limit 1`,
    [seller.publicKey()],
  );
  await db.end();

  const verify = async (id: string, revision: number) => {
    const job = await sell("seller/credentials/" + id + "/verify", {
      model: "demo-chat-v1",
      budget: "100000",
      expectedCredentialRevision: revision,
      consent: true,
      async: true,
    });
    for (let i = 0; i < 50; i++) {
      const verified = await sell(job.poll);
      if (verified.status === "VERIFIED" || verified.status === "FAILED") return verified;
      await wait(1000);
    }
    throw new Error("Verification timed out");
  };

  if (existing.rows[0]) {
    const verified = await verify(existing.rows[0].id, existing.rows[0].revision);
    if (verified.status !== "VERIFIED") throw new Error("Existing credential failed verification");
  }

  for (let i = 0; i < 20; i++) {
    if (await marketReady()) return null;
    await wait(500);
  }

  const credential = await sell("seller/credentials", {
    provider: "controlled-demo",
    attest: true,
    secret: controlledKey(),
  });
  const verified = await verify(credential.id, credential.revision);
  if (verified.status !== "VERIFIED") throw new Error("New credential failed verification");
  const expiresAt = new Date(Date.now() + 7 * 86400000);
  const pool = await sell("seller/pools", {
    credentialId: credential.id,
    capacity: "1000000",
    expiresAt,
  });
  const offer = await sell("seller/offers", {
    poolId: pool.id,
    providerModelId: "demo-chat-v1",
    label: "Hackathon route",
    multiplierBps: 7000,
    allowPayPerUse: true,
    allowBulk: true,
    dailyCapRefAtomic: "1000000",
    expiresAt,
  });
  const prepared = await sell("seller/offers/" + offer.id + "/prepare", {});
  const listingTx = new Transaction(prepared.xdr, Networks.TESTNET);
  if (BigInt(listingTx.fee) >= 200000000n) throw new Error("Listing fee is too high");
  listingTx.sign(seller);
  const listed = await sell("seller/offers/" + offer.id + "/submit", {
    xdr: listingTx.toXDR(),
  });
  if (listed.status !== "ACTIVE") throw new Error("Listing did not become active");
  for (let i = 0; i < 20; i++) {
    if (await marketReady()) return listed.listing_tx as string;
    await wait(500);
  }
  throw new Error("Market stayed empty after listing");
}

async function installStage(page: Page) {
  await page.exposeFunction("demoPublicKey", () => active.publicKey());
  await page.exposeFunction("demoRememberKey", (value: string) => {
    if (typeof value === "string" && value.trim().length >= 16) capturedKey = value.trim();
  });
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
      const style = document.createElement("style");
      style.textContent = "nextjs-portal,[data-next-badge-root],#__next-build-watcher{display:none!important}.secret .clip code{filter:blur(16px)!important}#demo-cursor{position:fixed;width:22px;height:22px;border-radius:50%;border:2px solid #fff;background:rgba(250,80,24,.92);box-shadow:0 2px 10px rgba(0,0,0,.28);pointer-events:none;z-index:2147483647;transform:translate(-30%,-30%);left:40px;top:40px}";
      const mount = () => {
        if (!document.getElementById("demo-style")) {
          style.id = "demo-style";
          document.documentElement.appendChild(style);
        }
        if (!document.getElementById("demo-cursor")) {
          const cursor = document.createElement("div");
          cursor.id = "demo-cursor";
          document.documentElement.appendChild(cursor);
        }
      };
      const remember = () => {
        const code = document.querySelector(".secret .clip code");
        const value = code && code.textContent ? code.textContent.trim() : "";
        if (value.length >= 16 && value !== "hidden") {
          window.__demoSecret = value;
          if (window.demoRememberKey) window.demoRememberKey(value);
        }
      };
      const redact = () => {
        remember();
        const secret = window.__demoSecret || "";
        if (!secret || !document.body) return;
        const walk = (node) => {
          if (!node) return;
          if (node.nodeType === Node.TEXT_NODE) {
            if ((node.nodeValue || "").includes(secret)) node.nodeValue = "hidden";
            return;
          }
          if (node.nodeType === Node.ELEMENT_NODE && node.childNodes) {
            node.childNodes.forEach(walk);
          }
        };
        walk(document.body);
        document.querySelectorAll("code, .clip, input, textarea").forEach((el) => {
          const text = (el.textContent || "") + (el.value || "");
          if (text.includes(secret)) {
            el.style.filter = "blur(16px)";
            el.style.userSelect = "none";
          }
        });
      };
      document.addEventListener("mousemove", (event) => {
        const cursor = document.getElementById("demo-cursor");
        if (!cursor) return;
        cursor.style.left = event.clientX + "px";
        cursor.style.top = event.clientY + "px";
      }, true);
      const start = () => {
        mount();
        redact();
        new MutationObserver(() => { mount(); redact(); }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
        setInterval(redact, 40);
      };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
      else start();
    })();`,
  });
}

async function point(page: Page, locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("Missing target");
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 24), {
    steps: 22,
  });
  await page.waitForTimeout(220);
}

async function click(page: Page, locator: Locator) {
  await point(page, locator);
  await locator.click();
}

async function connect(page: Page) {
  await click(page, page.getByRole("button", { name: /Connect wallet|Switch wallet/ }).first());
  const freighter = page.getByText("Freighter (Varial)", { exact: true }).first();
  await freighter.waitFor({ timeout: 10000 });
  await page.waitForTimeout(700);
  await click(page, freighter);
  await page
    .locator("button.wallet")
    .filter({ hasText: active.publicKey().slice(0, 4) })
    .waitFor({ timeout: 20000 });
}

const listingHint = await prepareMarket();
console.log("market ready");

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: out, size: { width: 1920, height: 1080 } },
  deviceScaleFactor: 1,
});
const page = await context.newPage();
page.setDefaultTimeout(30000);
started = Date.now();

try {
  await installStage(page);
  mark("landing");
  await page.goto("http://localhost:3000/", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: /API capacity/ }).waitFor();
  await page.getByText("demo-chat-v1").first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(2800);
  await page.mouse.move(980, 640, { steps: 36 });
  await page.mouse.wheel(0, 420);
  await page.waitForTimeout(2800);
  mark("market");

  await click(page, page.getByRole("link", { name: "Sell capacity" }));
  await page.getByRole("heading", { name: "Sell capacity" }).waitFor();
  await page.waitForTimeout(1200);
  mark("sell-signed-out");
  active = seller;
  await connect(page);
  await page.evaluate("document.documentElement.style.zoom = '0.72'");
  await page.evaluate("window.scrollTo(0, 0)");
  await page.getByText("Hackathon route · ACTIVE").first().waitFor({ timeout: 25000 });
  await page.waitForTimeout(2600);
  mark("seller");

  await page.evaluate("document.documentElement.style.zoom = '1'");
  await click(page, page.locator("button.wallet"));
  await page.waitForTimeout(500);
  active = buyer;
  await click(page, page.getByRole("button", { name: "Switch wallet" }));
  const freighter = page.getByText("Freighter (Varial)", { exact: true }).first();
  await freighter.waitFor({ timeout: 10000 });
  await click(page, freighter);
  await page
    .locator("button.wallet")
    .filter({ hasText: buyer.publicKey().slice(0, 4) })
    .waitFor({ timeout: 20000 });
  mark("buyer");

  await click(page, page.getByRole("link", { name: "Swap", exact: true }));
  await page.getByText("Hackathon route").first().waitFor({ timeout: 30000 });
  await page.evaluate("document.documentElement.style.zoom = '0.8'");
  await page.evaluate("window.scrollTo({ top: 0, behavior: 'smooth' })");
  await page.waitForTimeout(700);
  await point(page, page.getByText("Hackathon route").first());
  await page.waitForTimeout(2600);
  mark("swap");

  await click(page, page.getByRole("button", { name: "Get API credentials" }));
  await page.getByText("Copy your key now").waitFor({ timeout: 30000 });
  await page.evaluate(`(() => {
    const secret = document.querySelector(".secret");
    if (!secret) return;
    const box = secret.getBoundingClientRect();
    const overflow = box.bottom - (window.innerHeight - 28);
    if (overflow > 0) window.scrollBy({ top: overflow, behavior: "smooth" });
    if (box.top < 88) window.scrollBy({ top: box.top - 96, behavior: "smooth" });
  })()`);
  await page.waitForTimeout(500);
  for (let i = 0; i < 40 && capturedKey.length < 16; i++) await page.waitForTimeout(100);
  if (capturedKey.length < 16) throw new Error("API key was not created");
  await page.waitForTimeout(2600);
  const hide = page.getByRole("button", { name: "Hide key" });
  if (await hide.count()) await click(page, hide);
  await page.evaluate(`(() => {
    const endpoint = [...document.querySelectorAll("code, .clip, div")].find((el) =>
      (el.textContent || "").includes("/v1/chat/completions"),
    );
    if (!endpoint) return;
    const box = endpoint.getBoundingClientRect();
    const overflow = box.bottom - (window.innerHeight - 36);
    if (overflow > 0) window.scrollBy({ top: overflow, behavior: "smooth" });
  })()`);
  await page.waitForTimeout(2200);
  mark("credentials");

  mark("request-start");
  const client = createExchangeClient({
    baseURL: "http://localhost:3000",
    apiKey: capturedKey,
    signer: createEd25519Signer(process.env.AGENT_SECRET!, "stellar:testnet"),
    recipient: treasury,
    maxPaymentAtomic: "100000",
    budgetAtomic: "100000",
  });
  const paid = await client.chat({
    model: "demo-chat-v1",
    messages: [{ role: "user", content: "Hello Tross" }],
    max_tokens: 128,
    stream: false,
  });
  await page.waitForTimeout(900);
  mark("request-done");

  await click(page, page.getByRole("link", { name: "Portfolio", exact: true }));
  await page.getByRole("heading", { name: "Portfolio" }).waitFor();
  const buy = await apiSession(buyer);
  let receipt: any;
  for (let i = 0; i < 40; i++) {
    const rows = await buy("requests");
    const latest = rows[0];
    if (latest?.payouts?.[0]?.tx && latest?.state === "SUCCEEDED") {
      receipt = latest;
      break;
    }
    await page.waitForTimeout(800);
  }
  if (!receipt?.payouts?.[0]?.tx) throw new Error("Payout did not confirm");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Portfolio" }).waitFor({ timeout: 20000 });
  await page.getByText(String(receipt.tx).slice(0, 6)).first().waitFor({ timeout: 20000 });
  await page.getByText("CONFIRMED").first().waitFor({ timeout: 20000 });
  await page.evaluate("document.documentElement.style.zoom = '1'");
  await page.evaluate("window.scrollTo({ top: 0, behavior: 'smooth' })");
  await page.waitForTimeout(2800);
  mark("portfolio");

  await click(page, page.locator("button.wallet"));
  active = seller;
  await click(page, page.getByRole("button", { name: "Switch wallet" }));
  const again = page.getByText("Freighter (Varial)", { exact: true }).first();
  await again.waitFor({ timeout: 10000 });
  await click(page, again);
  await page
    .locator("button.wallet")
    .filter({ hasText: seller.publicKey().slice(0, 4) })
    .waitFor({ timeout: 20000 });
  await click(page, page.getByRole("link", { name: "Sell", exact: true }));
  await page.getByText("Paid · USDC").waitFor();
  await page.evaluate("document.documentElement.style.zoom = '0.72'");
  await page.evaluate("window.scrollTo(0, 0)");
  await page.getByText("Hackathon route · ACTIVE").first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(2600);
  mark("earnings");

  const sell = await apiSession(seller);
  const offers = await sell("seller/offers").catch(() => []);
  const offerRows = Array.isArray(offers) ? offers : offers.offers || [];
  const live = offerRows.find((row: any) => row.label === "Hackathon route" && row.listing_tx);
  let listingHash = live?.listing_tx || listingHint;
  if (!listingHash) {
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const row = await db.query(
      `select listing_tx from offers where label='Hackathon route' and listing_tx is not null order by created desc limit 1`,
    );
    listingHash = row.rows[0]?.listing_tx || null;
    await db.end();
  }
  const evidence = {
    listing: listingHash || null,
    payment: receipt?.tx || null,
    payout: receipt?.payouts?.[0]?.tx || null,
    amount: receipt?.amount || null,
    reply: paid.choices?.[0]?.message?.content || null,
  };
  writeFileSync(out + "/evidence.json", JSON.stringify(evidence, null, 2));
  mark("evidence");

  if (evidence.listing) {
    await page.goto("https://stellar.expert/explorer/testnet/tx/" + evidence.listing, {
      waitUntil: "domcontentloaded",
    });
    await page.getByText(evidence.listing).first().waitFor({ timeout: 30000 });
    await page.getByText("Successful").first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(2200);
    mark("listing-tx");
  }
  if (evidence.payment) {
    await page.goto("https://stellar.expert/explorer/testnet/tx/" + evidence.payment, {
      waitUntil: "domcontentloaded",
    });
    await page.getByText(evidence.payment).first().waitFor({ timeout: 30000 });
    await page.getByText("Successful").first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(2200);
    mark("payment-tx");
  }

  await page.goto("https://tross-nine.vercel.app/", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: /API capacity/ }).waitFor({ timeout: 30000 });
  await page.evaluate("window.scrollTo(0, 0)");
  await page.waitForTimeout(2800);
  mark("hosted");
  await page.waitForTimeout(400);
  mark("end");
  writeFileSync(out + "/timeline.json", JSON.stringify({ marks, evidence }, null, 2));
  console.log("captured");
} catch (error) {
  await page.screenshot({ path: out + "/error.png" }).catch(() => {});
  writeFileSync(
    out + "/error.txt",
    error instanceof Error ? error.stack || error.message : String(error),
  );
  throw error;
} finally {
  await context.close();
  await browser.close();
}
