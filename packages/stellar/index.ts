import {
  Address,
  StrKey,
  Asset,
  authorizeEntry,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  Transaction,
  nativeToScVal as sc,
  scValToNative,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import { weather, weatherPath, speech, speechPath } from "../shared/service.ts";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { x402Facilitator } from "@x402/core/facilitator";
import { ExactStellarScheme } from "@x402/stellar/exact/facilitator";
import { createEd25519Signer, getUsdcAddress } from "@x402/stellar";
import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
} from "@x402/core/http";
import { db, env, demo } from "../database/index.ts";
import { check } from "../shared/core.ts";
import { hash, seal, open } from "../providers/index.ts";
export const network = "stellar:testnet",
  pass = Networks.TESTNET,
  server = new rpc.Server(
    env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org",
  );
const key = (role: string) => Keypair.fromSecret(env[role + "_SECRET"]!);
export const token = getUsdcAddress(network),
  treasury = demo ? "local-simulator" : key("TREASURY").publicKey();
const escrow = () => new Contract(env.CAPACITY_ESCROW_CONTRACT_ID!);
if (env.X402_FACILITATOR_URL)
  check(
    new URL(env.X402_FACILITATOR_URL).protocol === "https:",
    503,
    "HTTPS_REQUIRED",
  );
const maxTransactionFeeStroops = Number(
  env.X402_MAX_TRANSACTION_FEE_STROOPS ?? 50000,
);
if (
  !Number.isSafeInteger(maxTransactionFeeStroops) ||
  maxTransactionFeeStroops < 100 ||
  maxTransactionFeeStroops > 1000000
)
  throw Error("Invalid x402 sponsored fee ceiling");
const facilitator = demo
  ? null
  : env.X402_FACILITATOR_URL
    ? new HTTPFacilitatorClient({ url: env.X402_FACILITATOR_URL })
    : new x402Facilitator().register(
        network,
        new ExactStellarScheme(
          [createEd25519Signer(env.FACILITATOR_SECRET!, network)],
          { rpcConfig: { url: env.STELLAR_RPC_URL }, maxTransactionFeeStroops },
        ),
      );
const addr = (v: string) => new Address(v).toScVal(),
  num = (v: any, type: "u64" | "i128" = "i128") => sc(BigInt(v), { type }),
  id = (v: string) => sc(Buffer.from(hash(v), "hex"));
const sec = (v: any) => Math.floor(+new Date(v) / 1000);
async function build(user: string, op: any, timeout = 90) {
  return new TransactionBuilder(await server.getAccount(user), {
    fee: "10000",
    networkPassphrase: pass,
  })
    .addOperation(op)
    .setTimeout(timeout)
    .build();
}
export async function read(method: string, ...args: any[]) {
  const t = await build(
    key("OPERATOR").publicKey(),
    escrow().call(method, ...args),
  );
  const r = await server.simulateTransaction(t);
  check(rpc.Api.isSimulationSuccess(r) && r.result, 503, "SIMULATION_FAILED");
  return scValToNative(r.result.retval);
}
export async function ready() {
  if (demo) return;
  check((await server.getNetwork()).passphrase === pass, 503, "WRONG_NETWORK");
  const support = await facilitator!.getSupported();
  check(
    new Asset(
      "USDC",
      "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    ).contractId(pass) === token &&
      (!env.STELLAR_USDC_CONTRACT_ID ||
        env.STELLAR_USDC_CONTRACT_ID === token) &&
      (!env.TREASURY_ADDRESS || env.TREASURY_ADDRESS === treasury) &&
      support.kinds.some(
        (k) =>
          k.x402Version === 2 &&
          k.network === network &&
          k.scheme === "exact" &&
          k.extra?.areFeesSponsored === true,
      ),
    503,
    "UNSUPPORTED_FACILITATOR",
  );
  const cfg = await read("settings");
  check(
    cfg.operator === key("OPERATOR").publicKey() &&
      cfg.token === token &&
      cfg.recipient === treasury &&
      !cfg.paused,
    503,
    "CONFIG_MISMATCH",
  );
}
export function requirements(q: any) {
  return {
    scheme: "exact",
    network,
    asset: token,
    amount: String(BigInt(q.amount) + BigInt(q.fee)),
    payTo: treasury,
    maxTimeoutSeconds: 120,
    extra: { areFeesSponsored: true, quoteId: q.id },
  } as const;
}
export function challenge(q: any) {
  return encodePaymentRequiredHeader({
    x402Version: 2,
    resource: {
      url:
        env.WEB_ORIGIN +
        (q.snapshot.model === speech
          ? speechPath
          : q.snapshot.model === weather
            ? weatherPath
            : "/v1/chat/completions"),
      description: "Fixed price request",
      mimeType: "application/json",
    },
    accepts: [requirements(q)],
  });
}
export async function verify(q: any, proof: string) {
  if (demo) {
    check(proof === "local:" + q.id);
    return { digest: hash(proof), authorization: hash(proof), payload: null };
  }
  const payload = decodePaymentSignatureHeader(proof),
    r = requirements(q);
  check(
    payload.x402Version === 2 &&
      payload.accepted?.extra?.quoteId === q.id &&
      payload.accepted.scheme === "exact" &&
      payload.accepted.network === network &&
      payload.accepted.asset === token &&
      payload.accepted.amount === r.amount &&
      payload.accepted.payTo === treasury,
  );
  const verified = await facilitator!.verify(payload, r);
  check(
    verified.invalidReason !==
      "invalid_exact_stellar_payload_fee_exceeds_maximum",
    503,
    "SPONSOR_FEE_LIMIT",
  );
  check(verified.isValid && verified.payer === q.payer, 403, "INVALID_PROOF");
  const tx = new Transaction(String(payload.payload.transaction), pass);
  const op = tx.operations[0];
  check(
    op.type === "invokeHostFunction" && op.auth?.length === 1,
    403,
    "INVALID_PROOF",
  );
  const auth = op.auth[0].credentials;
  const address =
    "address" in auth
      ? auth.address
      : "addressV2" in auth
        ? auth.addressV2
        : null;
  check(address, 403, "INVALID_PROOF");
  const authorization = hash(q.payer + ":" + address.nonce.toString());
  return {
    authorization,
    digest: Buffer.from(tx.hash()).toString("hex"),
    payload,
  };
}
export async function confirm(tx: string) {
  for (let n = 0; n < 20; n++) {
    const result = await server.getTransaction(tx);
    if (result.status === "SUCCESS") {
      await db.rows(
        "insert into chain_events values($1,0,$2) on conflict do nothing",
        tx,
        result.ledger,
      );
      return result;
    }
    check(result.status !== "FAILED", 409, "CHAIN_FAILED");
    await new Promise((r) => setTimeout(r, 1600));
  }
  throw Error("unknown");
}
export async function settle(q: any, payload: any) {
  if (demo) return null;
  const r = await facilitator!.settle(payload, requirements(q));
  check(
    r.success && r.payer === q.payer && r.network === network && r.transaction,
    409,
    "UNKNOWN_PAYMENT",
  );
  await db.rows("update payments set tx=$2 where id=$1", q.id, r.transaction);
  await confirmPayment(q, r.transaction);
  return r;
}
export async function prepare(q: any) {
  if (demo) return "local:" + q.id;
  const operator = key("OPERATOR"),
    end = sec(q.snapshot.end);
  const fields = {
    buyer: addr(q.payer),
    deadline: num(sec(q.expires), "u64"),
    expires: num(end, "u64"),
    fee: num(q.fee),
    grace: num(end + 86400, "u64"),
    principal: num(q.amount),
    quantity: num(q.units),
    seller: addr(q.destination),
  };
  const terms = xdr.ScVal.scvMap(
    Object.entries(fields).map(
      ([k, v]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: v }),
    ),
  );
  const remaining = sec(q.expires) - sec(Date.now());
  check(remaining > 0, 410, "EXPIRED");
  const raw = await build(
    q.payer,
    escrow().call("buy", id(q.id), terms),
    remaining,
  );
  const tx = await server.prepareTransaction(raw),
    envelope = tx.toEnvelope();
  check(envelope.type === "envelopeTypeTx");
  const body = envelope.v1.tx.operations[0].body;
  check(body.type === "invokeHostFunction");
  const op = body.invokeHostFunctionOp;
  const auth = op.auth,
    ledger = await server.getLatestLedger();
  let signed = false;
  for (let i = 0; i < auth.length; i++) {
    const c = auth[i].credentials;
    if (
      c.type === "sorobanCredentialsAddress" &&
      Address.fromScAddress(c.address.address).toString() ===
        operator.publicKey()
    ) {
      auth[i] = await authorizeEntry(
        auth[i],
        operator,
        ledger.sequence + 120,
        pass,
      );
      signed = true;
    }
  }
  check(signed, 503, "MISSING_OPERATOR_AUTH");

  return envelope.toXDR("base64");
}
export function match(q: any, signed: string) {
  if (demo) {
    check(signed === "local:" + q.id);
    return null;
  }
  const tx = new Transaction(signed, pass);
  check(
    Buffer.from(tx.hash()).toString("hex") === q.tx &&
      tx.source === q.payer &&
      tx.signatures.some((s) =>
        Keypair.fromPublicKey(q.payer).verify(tx.hash(), s.signature.value),
      ),
  );
  return tx;
}
export async function sendOnce(
  name: string,
  create: () => Promise<Transaction>,
) {
  if (demo) return null;
  let row = await db.one("select * from chain_transactions where id=$1", name);
  if (!row) {
    const t = await create();
    row = await db.one(
      "insert into chain_transactions values($1,$2,$3,'SUBMITTED') on conflict(id) do update set id=excluded.id returning *",
      name,
      Buffer.from(t.hash()).toString("hex"),
      seal(t.toXDR(), name),
    );
  }
  if (row.state !== "CONFIRMED") {
    const tx = new Transaction(open(row.envelope, name), pass);
    if ((await server.getTransaction(row.tx)).status === "NOT_FOUND")
      await server.sendTransaction(tx);
    await confirm(row.tx);
    await db.rows(
      "update chain_transactions set state='CONFIRMED' where id=$1",
      name,
    );
  }
  return row.tx;
}
export async function checkDeal(q: any) {
  if (demo) return;
  const deal = await read("get_deal", id(q.id)),
    t = deal.terms;
  check(
    !deal.closed &&
      t.buyer === q.payer &&
      t.seller === q.destination &&
      t.principal === BigInt(q.amount) &&
      t.quantity === BigInt(q.units) &&
      t.fee === BigInt(q.fee) &&
      t.expires === BigInt(sec(q.snapshot.end)),
    409,
    "DEAL_MISMATCH",
  );
}
export async function transfer(j: any, q: any) {
  return sendOnce(j.id, async () => {
    const service = ["RELEASE", "CLOSE"].includes(j.kind),
      k = key(service ? "OPERATOR" : "TREASURY");
    const op =
      j.kind === "RELEASE"
        ? escrow().call(
            "settle_usage",
            id(q.id),
            num(j.data.used),
            num(j.data.seq, "u64"),
            id(j.id),
          )
        : j.kind === "CLOSE"
          ? escrow().call("close", id(q.id), sc(!!j.data.failure))
          : new Contract(token).call(
              "transfer",
              addr(treasury),
              addr(j.kind === "REFUND" ? q.payer : q.destination),
              num(j.data.amount),
            );
    const tx = await server.prepareTransaction(await build(k.publicKey(), op));
    tx.sign(k);
    return tx;
  });
}
export async function purchased(q: any) {
  if (demo || !q.prepared) return false;
  const current = await server.getLatestLedger();
  if (current.sequence <= 0) throw Error("No ledger");
  const raw = await build(
    key("OPERATOR").publicKey(),
    escrow().call("get_deal", id(q.id)),
  );
  const r = await server.simulateTransaction(raw);
  if (rpc.Api.isSimulationSuccess(r) && r.result) return true;
  // A simulation failure cannot alone prove absence. Check persistent storage at a closed ledger.
  const ledgerKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(escrow().contractId()).toScAddress(),
      key: id(q.id),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const state = await server.getLedgerEntries(ledgerKey);
  const ledger = await server.getLedgers({
    startLedger: state.latestLedger,
    pagination: { limit: 1 },
  });
  check(
    Number(ledger.ledgers[0].ledgerCloseTime) > sec(q.expires),
    409,
    "LEDGER_PENDING",
  );
  return state.entries.length > 0;
}

export async function solvent() {
  if (demo) return true;
  const t = await build(
    key("OPERATOR").publicKey(),
    new Contract(token).call("balance", addr(treasury)),
  );
  const r = await server.simulateTransaction(t);
  check(
    rpc.Api.isSimulationSuccess(r) && r.result,
    503,
    "TREASURY_UNAVAILABLE",
  );
  const liability = await db.one(
    "select coalesce(sum(delta),0) n from ledger_entries where account='treasury'",
  );
  return BigInt(scValToNative(r.result.retval)) >= BigInt(liability.n);
}

export async function confirmPayment(q: any, tx: string) {
  const result = await confirm(tx);
  const envelope = TransactionBuilder.fromXDR(
    result.envelopeXdr.toXDR("base64"),
    pass,
  );
  const inner =
    "innerTransaction" in envelope ? envelope.innerTransaction : envelope;
  const op = inner.operations[0];
  check(
    op.type === "invokeHostFunction" && op.auth?.length === 1,
    409,
    "TRANSFER_MISMATCH",
  );
  const auth = op.auth[0].credentials;
  const address =
    "address" in auth
      ? auth.address
      : "addressV2" in auth
        ? auth.addressV2
        : null;
  check(
    address &&
      (await db.one(
        "select 1 from payments where id=$1 and authorization_id=$2",
        q.id,
        hash(q.payer + ":" + address.nonce.toString()),
      )),
    409,
    "AUTHORIZATION_MISMATCH",
  );
  const events = result.events.contractEventsXdr.flat().filter((event) => {
    if (
      !event.contractId ||
      StrKey.encodeContract(Buffer.from(event.contractId.value)) !== token
    )
      return false;
    const { topics, data } = event.body.v0;
    const [action, from, to] = topics.map((x) => scValToNative(x));
    const value = scValToNative(data);
    return (
      action === "transfer" &&
      from === q.payer &&
      to === treasury &&
      String(value?.amount ?? value) === requirements(q).amount
    );
  });
  check(events.length === 1, 409, "TRANSFER_MISMATCH");
}
