"use client";
import { useState, useEffect, useRef } from "react";
import {
  ArrowRight,
  Plus,
  Activity,
  Box,
  Boxes,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Database,
  ChevronDown,
  Search,
  X as Close,
  LockKeyhole,
  Route,
  Server,
  ShieldCheck,
  Zap,
  Wallet,
  Check,
  Copy,
  SlidersHorizontal,
  Layers,
  ArrowDownUp,
  BriefcaseBusiness,
  KeyRound,
} from "lucide-react";
import { budget, price } from "../../../packages/shared/core";
import {
  speech,
  speechPath,
  speechRate,
  weather,
  weatherPath,
  weatherCost,
} from "../../../packages/shared/service";
import Brand from "./brand";

const fmt = (v: any = 0) => {
  const n = BigInt(v || 0);
  return (
    String(n / 10000000n) +
    (n % 10000000n
      ? "." +
        String(n % 10000000n)
          .padStart(7, "0")
          .replace(/0+$/, "")
      : "")
  );
};
function atomic(v: string) {
  if (!/^\d{1,10}(\.\d{0,7})?$/.test(v)) return "0";
  const [a, b = ""] = v.split(".");
  return String(BigInt(a + b.padEnd(7, "0")));
}
const short = (s: string) =>
  s.length < 17 ? s : s.slice(0, 7) + "…" + s.slice(-5);
const time = (v: string) => new Date(v).toLocaleString();
const tx = (v: string) =>
  v ? (
    <a
      className="blue"
      target="_blank"
      rel="noreferrer"
      href={"https://stellar.expert/explorer/testnet/tx/" + v}
    >
      {short(v)} ↗
    </a>
  ) : null;
async function api(path: string, body?: any, method = body ? "POST" : "GET") {
  const r = await fetch("/api/v1/" + path, {
    body: JSON.stringify(body),
    method,
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
  });
  const data = await r.json();
  if (!r.ok) {
    const messages: Record<string, string> = {
      TESTNET_ACCOUNT_REQUIRED:
        "Could not load your Stellar Testnet account. Check that it has Testnet XLM for fees and retry.",
      INVALID_LISTING_SIGNATURE:
        "Sign with the Stellar account connected to Tross.",
      STELLAR_REJECTED:
        "Stellar rejected the transaction. Check your Testnet XLM balance and sign the draft again.",
      LISTING_CHANGED:
        "This draft changed or the signature expired. Refresh and sign again.",
      ELEVENLABS_USER_READ_REQUIRED:
        "ElevenLabs denied subscription access. Enable User Read on this key and try again.",
      ELEVENLABS_MODELS_READ_REQUIRED:
        "ElevenLabs denied model access. Enable Models Read on this key and try again.",
      ELEVENLABS_MODEL_UNAVAILABLE:
        "This account does not list Multilingual v2 for text to speech.",
      ELEVENLABS_USAGE_UNKNOWN:
        "ElevenLabs did not return usable subscription limits. Check your account usage and retry.",
      SUBSCRIPTION_INACTIVE:
        "Check that your ElevenLabs subscription is active and supported.",
      SUBSCRIPTION_CHANGED:
        "The plan changed. Refresh credits and verify the model again.",
      ACCESS_DENIED:
        "Check that your dedicated key has the required permissions.",
      QUOTA_EXHAUSTED:
        "Provider quota exhausted. Check your subscription and key limits.",
      AUTH_INVALID: "Replace this key. The provider rejected it.",
      MODEL_NOT_AVAILABLE: "Select a model from the provider catalogue.",
      FREE_MODEL_INELIGIBLE:
        "Select a paid model. Free models cannot be listed.",
      VERIFIED_CAP_EXCEEDED: "Lower the ceiling to the verified allowance.",
      DUPLICATE_CREDENTIAL: "This key or quota domain is already registered.",
      VERIFICATION_STALE: "Refresh verification before continuing.",
      ORIGIN_NOT_ALLOWED:
        "Open the platform from its configured web address and retry.",
      CHALLENGE_EXPIRED_OR_USED:
        "The sign-in request expired. Connect again for a new challenge.",
      INVALID_WALLET_CHALLENGE:
        "Sign-in failed. Check that the selected account is on Stellar Testnet and reconnect.",
      WALLET_SIGNATURE_MISMATCH:
        "The signature did not match your selected Stellar account.",
    };
    throw Error(
      messages[data.error?.code] || data.error?.message || "Unable to connect",
    );
  }
  return data;
}
function Field({ label, value, set, options, type = "text" }: any) {
  return (
    <label>
      {label}
      {options ? (
        <select value={value} onChange={(e) => set(e.target.value)}>
          {options.map((o: any) => (
            <option key={o.id || o} value={o.id || o}>
              {o.name || o}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={type}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </label>
  );
}
function Clip({ value }: { value: string }) {
  const [done, set] = useState(false);
  return (
    <button
      className="clip"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        set(true);
        setTimeout(() => set(false), 1600);
      }}
    >
      <code>{value}</code>
      {done ? <Check /> : <Copy />}
    </button>
  );
}
type ModelRate = { model: string; input_rate: string; output_rate: string };
function ModelPicker({
  models,
  model,
  set,
}: {
  models: ModelRate[];
  model: string;
  set: (model: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [filter, search] = useState("");
  const results = models.filter((m) =>
    m.model.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const current = models.find((m) => m.model === model);
  return (
    <div className="picker">
      <span>Model</span>
      <button
        className="modelTrigger"
        aria-label={"Choose model, " + model}
        aria-haspopup="dialog"
        onClick={() => {
          search("");
          dialog.current?.showModal();
          input.current?.focus();
        }}
      >
        <span className="modelIcon">
          {model.includes("mini") ? <Box /> : <Boxes />}
        </span>
        <span>
          {model}
          <span className="subtext">Seller listed</span>
        </span>
        <ChevronDown />
      </button>
      {current && (
        <p className="rate">
          {model === speech ? (
            "ElevenLabs speech · $0.08 per 1,000 characters"
          ) : model === weather ? (
            fmt(weatherCost) + " USD per weather request"
          ) : (
            <>
              Reference per 1M tokens · {fmt(current.input_rate)} in /{" "}
              {fmt(current.output_rate)} out
            </>
          )}
        </p>
      )}
      <dialog
        ref={dialog}
        className="wallet-dialog models"
        aria-label="Select a model"
      >
        <div className="line">
          <h3>Select a model</h3>
          <button aria-label="Close" onClick={() => dialog.current?.close()}>
            <Close />
          </button>
        </div>
        <div className="search">
          <Search size={17} />
          <input
            ref={input}
            placeholder="Search models"
            aria-label="Search models"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {results.map((m) => (
          <button
            key={m.model}
            aria-pressed={model === m.model}
            onClick={() => {
              set(m.model);
              dialog.current?.close();
            }}
          >
            <span>
              {m.model}
              <span className="subtext">
                {m.model === speech ? (
                  "$0.08 per 1,000 characters"
                ) : m.model === weather ? (
                  fmt(weatherCost) + " USD per request"
                ) : (
                  <>
                    {fmt(m.input_rate)} in / {fmt(m.output_rate)} out per 1M
                    tokens
                  </>
                )}
              </span>
            </span>
            {model === m.model ? <Check /> : <ChevronRight />}
          </button>
        ))}
        {!results.length && <p>No matching models.</p>}
      </dialog>
    </div>
  );
}
type Credits = {
  tier: string;
  total: number;
  used: number;
  remaining: number;
  resetAt: string | null;
  checkedAt: string;
  restriction: string | null;
};
function CreditSummary({
  credits: c,
  saved,
}: {
  credits: Credits;
  saved: boolean;
}) {
  const percent = c.total ? (c.used / c.total) * 100 : null;
  const count = (v: number) => v.toLocaleString();
  return (
    <section className="credits" aria-label="ElevenLabs credit usage">
      <div className="line">
        <strong>ElevenLabs</strong>
        <span className="credit-plan">{c.tier.replaceAll("_", " ")} plan</span>
      </div>
      <div className="credit-valid">
        <CheckCircle2 size={15} /> Key verified for credit checks
      </div>
      <div className="credit-balance">
        <strong>{count(c.remaining)}</strong> credits remaining
      </div>
      <div className="line">
        <span>
          {count(c.used)} used of {count(c.total)}
        </span>
        <b>
          {percent === null
            ? "No allowance"
            : percent.toLocaleString(undefined, { maximumFractionDigits: 2 }) +
              "% used"}
        </b>
      </div>
      <progress
        aria-label="Credits used"
        max={c.total || 1}
        value={Math.min(c.total, c.used)}
      />
      <div className="line">
        <span>Next reset</span>
        <b>{c.resetAt ? time(c.resetAt) : "Not reported"}</b>
      </div>
      <div className="line">
        <span>Last checked</span>
        <span>{time(c.checkedAt)}</span>
      </div>
      <p>
        These credits are shared across the account. This key may have a lower
        spending limit.
      </p>
      <div className="credit-rule">
        <strong>
          {c.restriction
            ? "Listing unavailable"
            : "Pay per use · Stellar Testnet"}
        </strong>
        <p>
          {c.restriction === "QUOTA_EXHAUSTED"
            ? "Refresh after your credits reset."
            : c.restriction
              ? "Check your subscription status."
              : c.tier === "free"
                ? "Free plans can configure and verify speech. ElevenLabs limits standard free use to noncommercial purposes. Publishing requires permission covering this use."
                : "Publishing requires a successful speech check and resale approval."}{" "}
          {!saved && "This check did not save your key."}
        </p>
      </div>
    </section>
  );
}
function SpeechPricing({
  bps,
  setBps,
}: {
  bps: string;
  setBps: (value: string) => void;
}) {
  const [length, setLength] = useState("100");
  const rate = Number(bps);
  const valid = Number.isInteger(rate) && rate >= 500 && rate <= 10000;
  const chars = Number(length);
  const amount =
    valid && Number.isInteger(chars) && chars >= 1 && chars <= 500
      ? price(speechRate * BigInt(chars), rate)
      : null;
  return (
    <section className="speech-pricing" aria-label="Speech pricing">
      <h3>What buyers pay</h3>
      <p>
        Multilingual v2 · {fmt(speechRate * 1000n)} USDC per 1,000 characters
        before your discount.
      </p>
      <Field
        label="Price multiplier · basis points"
        value={bps}
        set={setBps}
        type="number"
      />
      <div className="credit-actions">
        {[5000, 7000, 9000, 10000].map((b) => (
          <button
            type="button"
            key={b}
            aria-pressed={rate === b}
            onClick={() => setBps(String(b))}
          >
            {b === 10000 ? "Full price" : (10000 - b) / 100 + "% off"}
          </button>
        ))}
      </div>
      <Field
        label="Example request · characters (1–500)"
        type="number"
        value={length}
        set={setLength}
      />
      <div aria-live="polite" className="speech-quote">
        {amount ? (
          <>
            <div className="line">
              <span>Buyer pays</span>
              <b>{fmt(amount.total)} USDC</b>
            </div>
            <div className="line">
              <span>Buyer discount</span>
              <b>{(10000 - rate) / 100}%</b>
            </div>
            <div className="line">
              <span>Platform fee</span>
              <b>{fmt(amount.fee)} USDC</b>
            </div>
            <div className="line">
              <span>You receive</span>
              <b>{fmt(amount.amount)} USDC</b>
            </div>
            <p>
              Example for one successful request. The actual price depends on
              text length. Provider costs are separate.
            </p>
          </>
        ) : (
          <p>
            {valid
              ? "Enter 1 to 500 whole characters."
              : "Enter 500 to 10,000 whole basis points."}
          </p>
        )}
      </div>
    </section>
  );
}
function Meter({ remaining, total }: { remaining: string; total: string }) {
  const pct =
    BigInt(total) > 0n
      ? Number((BigInt(remaining) * 10000n) / BigInt(total)) / 100
      : 0;
  return (
    <div
      className="meter"
      role="meter"
      aria-label="Remaining capacity"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div style={{ width: pct + "%" }} />
    </div>
  );
}
export default function Exchange({ page }: { page: string }) {
  const [data, D] = useState<any>({ offers: [], models: [] }),
    [busy, B] = useState(false),
    [walletStep, setWalletStep] = useState(""),
    [notice, N] = useState(""),
    [menu, M] = useState(false),
    [secret, S] = useState(""),
    [model, A] = useState(""),
    [bulk, T] = useState(false),
    [objective, O] = useState("PRICE"),
    [offer, F] = useState(""),
    [min, I] = useState("0"),
    [max, X] = useState("0.01"),
    [tol, L] = useState("10"),
    [latency, H] = useState(""),
    [provider, V] = useState("Any approved"),
    [quantity, Q] = useState("10"),
    [byCash, Y] = useState(false),
    [route, R] = useState<any>(),
    [quote, U] = useState<any>(),
    [clock, C] = useState(0),
    [profile, P] = useState(""),
    [existing, E] = useState("New key"),
    [allocation, J] = useState(""),
    [label, Label] = useState(""),
    [probeBudget, setProbeBudget] = useState("0.01"),
    [monitorBudget, setMonitorBudget] = useState("0"),
    [probeMessage, probeStatus] = useState(""),
    [support, supportStatus] = useState(""),
    [sellerProvider, SellerProvider] = useState("controlled-demo"),
    [credential, setCredential] = useState<any>(),
    [rotation, setRotation] = useState(""),
    [providerSecret, setProviderSecret] = useState(""),
    [credits, setCredits] = useState<Credits | null>(null),
    [readingCredits, setReadingCredits] = useState(false),
    [validatingKey, setValidatingKey] = useState(false),
    [keyError, setKeyError] = useState(""),
    [proof, setProof] = useState<any>(),
    [sellerModel, SellerModel] = useState(""),
    [cap, Cap] = useState(""),
    [publishing, setPublishing] = useState(false),
    [listingMessage, setListingMessage] = useState(""),
    [publishNotice, setPublishNotice] = useState(false),
    [bps, Bps] = useState("7000"),
    [days, Days] = useState("7"),
    [attest, Attest] = useState(false),
    [modes, Modes] = useState("Both"),
    [floor, Floor] = useState("0.01"),
    [limit, Limit] = useState("100"),
    [origin, Origin] = useState("");
  const user = data.user,
    local = data.simulation;
  const lookup = (a: string) => data.allocations?.find((o: any) => o.id === a);
  const allowed = data.offers.filter(
    (o: any) => o.model === model && (bulk ? o.bulk : o.live),
  );
  const candidate =
    (objective === "MANUAL" && allowed.find((o: any) => o.id === offer)) ||
    allowed[0];
  const units =
    bulk && byCash && candidate
      ? String(
          budget(
            BigInt(atomic(quantity)),
            BigInt(candidate.available),
            candidate.bps,
          ),
        )
      : atomic(quantity);
  const policy = {
    model,
    objective,
    offerId: objective === "MANUAL" ? offer || undefined : undefined,
    minDiscountBps: Math.round(+min * 100),
    maxTotalAtomic: bulk
      ? byCash
        ? atomic(quantity)
        : undefined
      : atomic(max),
    priceToleranceBps: Math.round(+tol * 100),
    maxLatencyMs: latency ? +latency : undefined,
    allowedProviders: provider === "Any approved" ? undefined : [provider],
  };
  async function load() {
    const [catalog, market, user] = await Promise.all([
      api("providers"),
      api("market/offers"),
      api("me").catch(() => null),
    ]);
    const d: any = { ...catalog, ...market, user };
    if (
      !catalog.models.some((m: any) => m.model === requestedModel) &&
      catalog.models.length &&
      page === "Swap"
    )
      A((current) =>
        catalog.models.some((m: any) => m.model === current)
          ? current
          : catalog.models[0].model,
      );
    if (
      requestedModel &&
      catalog.models.some((m: any) => m.model === requestedModel)
    )
      A((current) => current || requestedModel);
    if (user)
      await Promise.all(
        [
          "keys",
          "route-profiles",
          "allocations",
          "requests",
          "seller/pools",
          "seller/offers",
          "seller/trust",
          "seller/probes",
          "providers/requests",
          ...(page === "Admin" && user.reviewer
            ? ["admin/verification/reviews"]
            : []),
          "seller/earnings",
          "payment-wallets",
          ...(page === "Admin" && user.admin ? ["admin/reconcile"] : []),
        ].map(async (path) => (d[path] = await api(path))),
      );
    const requested = new URLSearchParams(location.search).get("allocation");
    const found = d.allocations?.find(
      (a: any) => a.id === requested && a.state === "ACTIVE",
    );
    if (found) {
      J(found.id);
      A(found.snapshot.model);
      history.replaceState(null, "", location.pathname);
    }
    D(d);
  }
  async function run(f: () => Promise<any>) {
    if (busy) return;
    setPublishNotice(f === publish);
    B(true);
    N("");
    try {
      await f();
      await load();
    } catch (e: any) {
      N(e.message || "Check wallet and try again");
    } finally {
      setWalletStep("");
      B(false);
    }
  }
  useEffect(() => {
    setListingMessage("");
    setRotation("");
    setProviderSecret("");
    setKeyError("");
    setProof(null);
    setCredential(null);
    setCredits(null);
  }, [user?.id]);
  const requestedModel =
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("model");
  useEffect(() => {
    Origin(location.origin);
    if (requestedModel) A(requestedModel);
    run(load);
    const timer = setInterval(() => {
      if (!document.hidden)
        load().catch(() => N("Connection interrupted. Retrying…"));
    }, 10000);
    return () => clearInterval(timer);
  }, []);
  const prefs = JSON.stringify({
    policy,
    mode: bulk ? "bulk" : "x402",
    quantity: bulk ? units : undefined,
  });
  useEffect(() => {
    let active = true;
    R(undefined);
    const t = setTimeout(
      () =>
        api("routes/preview", JSON.parse(prefs))
          .then((r) => active && R(r))
          .catch(() => active && R({ ranked: [] })),
      180,
    );
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [prefs, JSON.stringify(data.offers)]);
  useEffect(() => {
    if (!quote) return;
    C(Date.now());
    const t = setInterval(() => C(Date.now()), 1000);
    return () => clearInterval(t);
  }, [quote]);
  useEffect(() => {
    U(null);
  }, [prefs]);
  const best = route?.ranked?.[0];
  const walletDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = walletDialog.current;
    if (menu) dialog?.showModal();
    else dialog?.close();
  }, [menu]);
  function openWallet() {
    N("");
    if (user) M(true);
    else void run(() => wallet());
  }
  async function wallet(scope = "auth") {
    M(false);
    walletDialog.current?.close();
    setWalletStep("Opening wallet picker…");
    const kit = await import("./wallet");
    setWalletStep("Choose a wallet and approve account access.");
    const wallet = await kit.chooseWallet();
    setWalletStep("Requesting a Stellar Testnet challenge…");
    const { xdr } = await api(scope + "/challenge", { wallet });
    setWalletStep(
      "Open your wallet and sign the Testnet challenge. No payment is required.",
    );
    const signedTxXdr = await kit.signTransaction(xdr, wallet);
    setWalletStep("Verifying wallet signature…");
    await api(scope + "/verify", { wallet, xdr: signedTxXdr });
    setWalletStep("Loading your account…");
    S("");
    P("");
    E("New key");
    setCredential(null);
    setCredits(null);
    setProof(null);
    setProviderSecret("");
    setKeyError("");
    U(null);
    J("");
    M(false);
  }
  async function probe(
    id: string,
    model: string,
    revision: number,
    monitor = "0",
  ) {
    probeStatus("Waiting for verification…");
    try {
      const job = await api("seller/credentials/" + id + "/verify", {
        model,
        consent: true,
        async: true,
        budget: atomic(probeBudget),
        monitor: atomic(monitor),
        expectedCredentialRevision: revision,
      });
      for (let i = 0; i < 90; i++) {
        const result = await api(job.poll);
        if (result.status === "VERIFIED") {
          probeStatus("");
          return result;
        }
        if (result.status === "FAILED")
          throw Error(
            result.reason?.replaceAll("_", " ") || "Verification failed",
          );
        probeStatus(
          result.status === "QUEUED"
            ? "Waiting for the verification worker…"
            : "Checking model and usage…",
        );
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      throw Error(
        "Verification is still pending. Check Portfolio for updates.",
      );
    } catch (e: any) {
      probeStatus(e.message);
      throw e;
    }
  }
  async function configure() {
    const p = await api("route-profiles", { ...policy, mode: "both" });
    P(p.id);
    if (existing === "New key") {
      const k = await api("keys", {
        profile: p.id,
        scopes: { models: [model], mode: "both", maxTotalAtomic: atomic(max) },
      });
      S(k.key);
    } else {
      await api("keys/" + existing, { profile: p.id }, "PATCH");
      S("");
    }
    N("Route saved. No payment or capacity hold.");
  }
  async function buy() {
    const path = "bulk/quotes/" + quote.id;
    const prepared = await api(path + "/prepare", {});
    let xdr = prepared.xdr;
    if (!local) {
      const kit = await import("./wallet");
      xdr = await kit.signTransaction(xdr, user.wallet);
    }
    const a = await api(path + "/submit", { xdr });
    if (a.state !== "ACTIVE" && a.state !== "COMMITTED")
      throw Error("Waiting for confirmation");
    J(a.id);
    A(quote.snapshot.model);
    U(null);
    T(false);
    N("Allocation active. Use a scoped key below.");
  }
  const cleanKey = providerSecret.trim();
  const keyFormatHint = !cleanKey
    ? "Enter your dedicated provider key above."
    : !/^[!-~]{12,512}$/.test(cleanKey)
      ? "Paste the complete API key without spaces or a Bearer prefix."
      : "";
  const isSpeech = sellerProvider === "elevenlabs";
  const showSave =
    !isSpeech || (!!credits && !credits.restriction && !credential);
  const keyHint =
    keyFormatHint ||
    (!attest
      ? "Confirm permission using the checkbox above to enable validation."
      : "");
  async function checkCredits() {
    setReadingCredits(true);
    setKeyError("");
    try {
      const report = await api(
        "seller/credentials/credits",
        credential ? { credential: credential.id } : { secret: cleanKey },
      );
      setCredits(report);
      if (
        credential &&
        proof?.details?.tier &&
        proof.details.tier !== report.tier
      )
        setProof(null);
    } catch (error) {
      setCredits(null);
      setKeyError(
        error instanceof Error &&
          !(error instanceof TypeError || error instanceof SyntaxError)
          ? error.message
          : "Could not reach ElevenLabs. Retry the credit check.",
      );
    } finally {
      setReadingCredits(false);
    }
  }
  async function validateKey() {
    if (keyHint) return;
    setValidatingKey(true);
    setKeyError("");
    try {
      const c = await api(
        "seller/credentials" + (rotation ? "/" + rotation : ""),
        { provider: sellerProvider, secret: cleanKey, attest },
      );
      setRotation("");
      setProviderSecret("");
      setCredential(c);
      SellerModel(isSpeech ? speech : "");
      setProof(null);
      Cap("");
    } catch (e) {
      setKeyError(
        e instanceof Error &&
          !(e instanceof TypeError || e instanceof SyntaxError)
          ? e.message
          : "Could not reach the validation service. Check the connection and retry.",
      );
    } finally {
      setValidatingKey(false);
    }
  }
  const sellerPool =
    credential &&
    data["seller/pools"]?.find((x: any) => x.credential === credential.id);
  const maximum = proof?.quota ?? credential?.maximum;
  function publicationProblem() {
    if (isSpeech && !credits)
      return "Check your ElevenLabs credits to continue.";
    if (isSpeech && credits?.restriction)
      return "This subscription is restricted from selling.";
    if (!attest) return "Confirm permission to list this capacity.";
    if (!credential) return "Validate and save your provider key first.";
    if (!sellerModel || proof?.model !== sellerModel)
      return "Select a model and click Verify model.";
    if (!proof.eligibility.x402)
      return "Check the verification results and refresh the permission decision.";
    if (Date.parse(proof.expires) <= Date.now())
      return "Verification expired. Click Verify model again.";
    if (modes !== "Per use only" && !proof.eligibility.bulk)
      return "Select Per use only. This key is not eligible for bulk.";
    if (!sellerPool) {
      if (
        atomic(cap.trim()) === "0" ||
        BigInt(atomic(cap.trim())) > BigInt(maximum)
      )
        return (
          "Enter a spending ceiling above 0 and at most " +
          fmt(maximum) +
          " units (up to 7 decimal places)."
        );
    } else if (Date.parse(sellerPool.expires) <= Date.now()) {
      return "This supply pool has expired. Use a new dedicated key.";
    }
    if (!label.trim() || label.trim().length > 40)
      return "Enter a public listing name of 1 to 40 characters.";
    if (!Number.isInteger(+bps) || +bps < 500 || +bps > 10000)
      return "Enter a whole price multiplier from 500 to 10000 basis points.";
    if (modes !== "Per use only" && atomic(floor.trim()) === "0")
      return "Enter a positive minimum bulk quantity.";
    if (atomic(limit.trim()) === "0") return "Enter a positive daily limit.";
    if (
      !(+days > 0) ||
      !Number.isFinite(new Date(Date.now() + Number(days) * 86400000).getTime())
    )
      return "Enter a valid number of days above zero.";
    return "";
  }
  const publishHint = page === "Sell" && user ? publicationProblem() : "";
  async function publish() {
    const problem = publicationProblem();
    if (problem) throw Error(problem);
    setListingMessage("");
    setPublishing(true);
    try {
      await submitListing();
    } catch (error) {
      // A pool can already exist if the offer step failed. Reuse it on retry.
      await load().catch(() => {});
      throw error;
    } finally {
      setPublishing(false);
    }
  }
  async function signListing(id: string) {
    const path = "seller/offers/" + id;
    N("Preparing your Stellar Testnet transaction…");
    const prepared = await api(path + "/prepare", {});
    if (!prepared.xdr) return prepared;
    const wallet = await import("./wallet");
    N(
      "Approve the listing in your wallet. Maximum fee " +
        fmt(prepared.fee) +
        " Testnet XLM.",
    );
    let xdr: string;
    try {
      xdr = await wallet.signTransaction(prepared.xdr, user.wallet);
    } catch (e) {
      throw Error(
        (e instanceof Error ? e.message : "Wallet approval cancelled.") +
          " Your draft is saved under Your listings.",
      );
    }
    N("Waiting for Stellar Testnet confirmation…");
    return api(path + "/submit", { xdr });
  }
  async function finishListing(id: string) {
    const result = await signListing(id);
    if (result.status === "DRAFT")
      throw Error(
        "Stellar did not confirm this listing. Sign the draft again.",
      );
    N(
      result.status === "SUBMITTED"
        ? "Submitted to Testnet. Follow confirmation under Your listings."
        : result.status === "PAUSED"
          ? "Recorded on Testnet. Reverify before resuming sales."
          : "Offer published on Stellar Testnet.",
    );
  }
  async function submitListing() {
    const expiresAt = new Date(Date.now() + Number(days) * 86400000);
    const listingModel = sellerModel.trim();
    if (!listingModel) throw Error("Enter a model name");
    if (!/^[-a-zA-Z0-9.:_/]{1,120}$/.test(listingModel))
      throw Error(
        "Use letters, numbers, dots, slashes, underscores or hyphens for the model name",
      );
    if (!proof?.eligibility.x402 || proof.model !== listingModel)
      throw Error("Verify this model first");
    let poolId = sellerPool?.id;
    if (!poolId) {
      poolId = (
        await api("seller/pools", {
          credentialId: credential.id,
          capacity: atomic(cap.trim()),
          expiresAt,
        })
      ).id;
    }
    const current = sellerPool;
    const pending = data["seller/offers"].find(
      (o: any) =>
        o.pool === poolId && o.model === listingModel && o.status === "DRAFT",
    );
    if (pending)
      throw Error(
        "A draft exists for this model. Use Sign and publish under Your listings, or cancel it to change the terms.",
      );
    const saved = await api("seller/offers", {
      poolId,
      label,
      providerModelId: listingModel,

      multiplierBps: +bps,
      allowPayPerUse: modes !== "Bulk only",
      allowBulk: modes !== "Per use only",
      minBulkRefAtomic: modes === "Per use only" ? "1" : atomic(floor.trim()),
      dailyCapRefAtomic: atomic(limit.trim()),
      expiresAt:
        current && new Date(current.expires) < expiresAt
          ? current.expires
          : expiresAt,
    });
    if (saved.status === "DRAFT") await finishListing(saved.id);
    else N("Offer published");
    Label("");
    setProof(null);
    setCredential(null);
    setCredits(null);
    SellerModel("");
    Cap("");
    Attest(false);
  }
  const listingForm = useRef<HTMLElement>(null);
  function startListing() {
    if (
      (providerSecret || credential || label.trim() || rotation) &&
      !confirm(
        "Clear the current form and start another listing? Saved drafts and listings will stay in Your listings.",
      )
    )
      return;
    setRotation("");
    setProviderSecret("");
    setKeyError("");
    setCredential(null);
    setCredits(null);
    setProof(null);
    SellerProvider(data.registry?.[0] || "controlled-demo");
    SellerModel("");
    Label("");
    Cap("");
    Bps("7000");
    Modes("Both");
    Floor("0.01");
    Limit("100");
    Days("7");
    Attest(false);
    setListingMessage("");
    setPublishNotice(false);
    N("");
    listingForm.current
      ?.querySelector("select")
      ?.focus({ preventScroll: true });
    listingForm.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function cancelListing(o: any) {
    const draft = o.status === "DRAFT";
    if (
      !confirm(
        draft
          ? "Cancel the draft “" +
              o.label +
              "”? This removes it from Your listings."
          : "Cancel “" +
              o.label +
              "” and stop new sales? Existing allocations and the Stellar publication record will remain.",
      )
    )
      return;
    void run(async () => {
      setListingMessage("");
      try {
        const rows = await api("seller/offers/" + o.id + "/close", {});
        setListingMessage(
          rows.some((row: any) => row.id === o.id)
            ? (draft ? "Draft cancelled: " : "Listing cancelled: ") + o.label
            : "This offer changed. Check its current status before cancelling again.",
        );
      } catch (error) {
        setListingMessage(
          error instanceof Error
            ? error.message
            : "Cancellation failed. Please try again.",
        );
      }
    });
  }
  const connect = (
    <button className="primary full" disabled={busy} onClick={openWallet}>
      Connect wallet <Wallet />
    </button>
  );
  const models = (
    <>
      {!data.models.some((m: any) => m.model === model) && (
        <p className="empty">
          No seller listed models yet. Ask a seller to publish an offer.
        </p>
      )}
      {data.models.some((m: any) => m.model === model) && (
        <ModelPicker
          model={model}
          models={data.models}
          set={(m) => {
            A(m);
            F("");
            J("");
            U(null);
            if (objective === "MANUAL") O("PRICE");
          }}
        />
      )}
    </>
  );
  const keys =
    data.keys
      ?.filter((k: any) => !k.revoked)
      .map((k: any) => ({ id: k.id, name: k.name + " · " + k.prefix })) || [];
  const secretBox = secret && (
    <section className="secret">
      <b>Copy your key now. It won’t be shown again.</b>
      <Clip value={secret} />
      <button onClick={() => S("")}>Hide key</button>
    </section>
  );
  const proposals = (reviews: any) =>
    reviews?.proposals?.map((item: any) => (
      <article key={item.id}>
        <b>
          {item.provider} · lower check ceiling to {fmt(item.max_probe)} USD
        </b>
        <p>
          Review {item.evidence_ref} · version {item.base_version}
        </p>
        <button
          disabled={item.proposer === user?.id}
          onClick={() =>
            run(() =>
              api("admin/providers/" + item.provider + "/config-versions", {
                approve: item.id,
              }),
            )
          }
        >
          Approve and require fresh verification
        </button>
      </article>
    ));
  return (
    <main className="exchange">
      <header>
        <div className="bar wrap">
          <Brand />
          <nav>
            {["Swap", "Sell", "Portfolio"].map((n, i) => {
              const Icon = [ArrowDownUp, Layers, BriefcaseBusiness][i];
              return (
                <a
                  key={n}
                  className={page === n ? "active" : ""}
                  href={"/" + n.toLowerCase()}
                >
                  <Icon />
                  {n}
                </a>
              );
            })}
          </nav>
          <button className="wallet" disabled={busy} onClick={openWallet}>
            <Wallet />
            {walletStep
              ? "Connecting…"
              : user
                ? short(user.wallet)
                : "Connect wallet"}
          </button>
          <dialog
            className="wallet-dialog"
            ref={walletDialog}
            aria-labelledby="wallet-title"
            onCancel={() => M(false)}
          >
            <div className="line">
              <b id="wallet-title">Connected wallet</b>
              <button aria-label="Close" onClick={() => M(false)}>
                ×
              </button>
            </div>
            <p>{user?.wallet}</p>
            <button
              disabled={busy}
              className="primary"
              onClick={() => run(() => wallet())}
            >
              Switch wallet <Wallet />
            </button>
            {busy && <p role="status">Connecting…</p>}
            {menu && notice && <p role="alert">{notice}</p>}
            {user && (
              <button
                onClick={() =>
                  run(async () => {
                    await api("auth/logout", {});
                    await import("./wallet")
                      .then((kit) => kit.disconnect())
                      .catch(() => {});
                    location.reload();
                  })
                }
              >
                Disconnect
              </button>
            )}
          </dialog>
        </div>
      </header>
      <div className="status">
        <div>
          <h1>
            {page === "Swap"
              ? "Swap"
              : page === "Sell"
                ? "Sell capacity"
                : page}
          </h1>
          <p>
            {page === "Swap"
              ? "Choose a model and compare available routes."
              : page === "Sell"
                ? "Manage your supply, pricing and earnings."
                : page === "Portfolio"
                  ? "Manage your keys, allocations and recent activity."
                  : "Review supply and settlement."}
          </p>
        </div>
        <div className="environment">
          <span className="signal" />
          {local
            ? "Stellar Testnet · Simulated payments"
            : local === false
              ? "Stellar Testnet · Test assets only"
              : "Connecting…"}
        </div>
      </div>
      {user && (page === "Sell" || page === "Portfolio") && (
        <div className="accountStats">
          {(page === "Sell"
            ? [
                [
                  "Active listings",
                  data["seller/offers"].filter(
                    (o: any) =>
                      o.status === "ACTIVE" &&
                      o.approved &&
                      Date.parse(o.expires) > Date.now(),
                  ).length,
                ],
                [
                  "Reserved units",
                  fmt(
                    data["seller/pools"].reduce(
                      (sum: bigint, p: any) => sum + BigInt(p.reserved),
                      0n,
                    ),
                  ),
                ],
                [
                  "Paid · USDC",
                  fmt(
                    data["seller/earnings"].reduce(
                      (sum: bigint, e: any) => sum + BigInt(e.paid),
                      0n,
                    ),
                  ),
                ],
              ]
            : [
                [
                  "Active keys",
                  data.keys.filter(
                    (k: any) =>
                      !k.revoked &&
                      (!k.expires || Date.parse(k.expires) > Date.now()),
                  ).length,
                ],
                [
                  "Active allocations",
                  data.allocations.filter((a: any) => a.state === "ACTIVE")
                    .length,
                ],
                [
                  "Remaining units",
                  fmt(
                    data.allocations
                      .filter((a: any) => a.state === "ACTIVE")
                      .reduce(
                        (sum: bigint, a: any) => sum + BigInt(a.remaining),
                        0n,
                      ),
                  ),
                ],
              ]
          ).map(([k, v]) => (
            <div key={k}>
              <span>{k}</span>
              <b>{v}</b>
            </div>
          ))}
        </div>
      )}
      {notice && !menu && !publishNotice && (
        <button className="notice" role="status" onClick={() => N("")}>
          {notice} ×
        </button>
      )}
      <fieldset disabled={busy}>
        {busy && (
          <div className="progress" role="status">
            {walletStep || "Processing…"}
          </div>
        )}
        {page === "Swap" ? (
          <div className="grid">
            <section className="panel">
              <h2>
                <ArrowDownUp /> Configure access
              </h2>
              <div className="switch">
                {["Pay per use", "Buy capacity"].map((s, i) => (
                  <button
                    key={s}
                    aria-pressed={bulk === !!i}
                    className={bulk === !!i ? "selected" : ""}
                    onClick={() => {
                      if (
                        i &&
                        !data.offers.some(
                          (o: any) => o.bulk && o.model === model,
                        )
                      ) {
                        const next = data.offers.find((o: any) => o.bulk);
                        if (next) {
                          A(next.model);
                          F("");
                          O("PRICE");
                        }
                      }
                      T(!!i);
                      U(null);
                    }}
                  >
                    {i ? <Layers /> : <Zap />}
                    {s}
                  </button>
                ))}
              </div>
              {models}
              <Field
                label="Routing"
                value={objective}
                set={O}
                options={[
                  "PRICE",
                  "DISCOUNT",
                  "LATENCY",
                  "RELIABILITY",
                  "AUTOMATIC",
                  "MANUAL",
                ].map((id, i) => ({
                  id,
                  name: [
                    "Cheapest price",
                    "Highest discount",
                    "Fastest",
                    "Most reliable",
                    "Automatic",
                    "Manual offer",
                  ][i],
                }))}
              />
              {objective === "MANUAL" && (
                <Field
                  label="Offer"
                  value={offer}
                  set={F}
                  options={[
                    { id: "choose", name: "Choose seller" },
                    ...allowed.map((o: any) => ({ id: o.id, name: o.label })),
                  ]}
                />
              )}
              {bulk && (
                <>
                  <Field
                    label={byCash ? "Budget · USDC" : "Reference capacity"}
                    value={quantity}
                    set={Q}
                  />
                  <div className="line">
                    <button onClick={() => Y(!byCash)}>
                      Enter {byCash ? "quantity" : "budget"}
                    </button>
                    <button
                      disabled={!candidate}
                      onClick={() => {
                        const selected = best || candidate;
                        Y(false);
                        Q(fmt(selected.available));
                        O("MANUAL");
                        F(selected.id);
                      }}
                    >
                      Buy all
                    </button>
                  </div>
                </>
              )}
              <details>
                <summary>
                  <SlidersHorizontal /> Advanced filters
                </summary>
                <Field label="Minimum discount %" value={min} set={I} />
                {!bulk && (
                  <Field label="Max USDC per request" value={max} set={X} />
                )}
                <Field label="Price tolerance %" value={tol} set={L} />
                <Field label="Latency ceiling · ms" value={latency} set={H} />
                <Field
                  label="Provider"
                  value={provider}
                  set={V}
                  options={[
                    "Any approved",
                    ...(data.providers || []).map((p: any) => p.id),
                  ]}
                />
              </details>
              <p className="hint">
                <ShieldCheck />{" "}
                <span>
                  {bulk
                    ? "Single-seller reservation. Unused funds return at closure."
                    : "Setup is free. Each call requires a separate fixed-price x402 authorization."}
                </span>
              </p>
              {!user ? (
                connect
              ) : bulk ? (
                quote ? (
                  <article>
                    <b>
                      {quote.snapshot.label} · {fmt(quote.amount)} USDC
                    </b>
                    <p>
                      {fmt(quote.units)} reference units · fee {fmt(quote.fee)}{" "}
                      · daily cap {fmt(quote.snapshot.cap)} · valid until{" "}
                      {time(quote.snapshot.end)}. Operator meters usage. No
                      discretionary cancellation.
                    </p>
                    <button
                      className="primary full"
                      disabled={clock >= Date.parse(quote.expires)}
                      onClick={() => run(buy)}
                    >
                      Confirm purchase ·{" "}
                      {Math.max(
                        0,
                        Math.ceil((Date.parse(quote.expires) - clock) / 1000),
                      )}
                      s
                    </button>
                    <button onClick={() => U(null)}>
                      Back · hold expires automatically
                    </button>
                  </article>
                ) : (
                  <button
                    className="primary full"
                    disabled={
                      !best || !data.models.some((m: any) => m.model === model)
                    }
                    onClick={() =>
                      run(async () =>
                        U(
                          await api("bulk/quotes", {
                            offerId: best.id,
                            quantityRefAtomic: units,
                          }),
                        ),
                      )
                    }
                  >
                    Review purchase <ArrowRight />
                  </button>
                )
              ) : (
                <>
                  {keys.length > 0 && (
                    <Field
                      label="Marketplace key"
                      value={existing}
                      set={E}
                      options={["New key", ...keys]}
                    />
                  )}
                  <button
                    disabled={
                      !best || !data.models.some((m: any) => m.model === model)
                    }
                    className="primary full"
                    onClick={() => run(configure)}
                  >
                    Get API credentials <KeyRound />
                  </button>
                </>
              )}
              {secretBox}
              {profile && (
                <>
                  <Clip
                    value={
                      origin +
                      (model === speech
                        ? speechPath
                        : model === weather
                          ? weatherPath
                          : "/v1/chat/completions")
                    }
                  />
                  {model === speech && (
                    <p>
                      Send up to 500 characters in the input field. The client
                      returns a base64 MP3. The agent saves speech.mp3. Use only
                      text you have permission to share with ElevenLabs.
                    </p>
                  )}
                  <Clip value={profile} />
                  <Clip
                    value={
                      "EXCHANGE_MODEL=" +
                      model +
                      " EXCHANGE_ROUTE_PROFILE=" +
                      profile +
                      " pnpm agent"
                    }
                  />
                  <p>
                    Set EXCHANGE_API_KEY and a restricted Testnet signer in your
                    application. See README for setup.
                  </p>
                </>
              )}
            </section>
            <div>
              <section className="panel preview">
                <div className="line">
                  <h3>
                    <Route /> Route preview
                  </h3>
                  <span className="tag">{bulk ? "Bulk" : "x402"}</span>
                </div>
                {best ? (
                  <>
                    <p>
                      {best.verification} · {best.grade?.replaceAll("_", " ")} ·
                      Seller confirmed at quote time
                    </p>
                    {best.trust && (
                      <p>
                        Trust {best.trust.score}/100 ·{" "}
                        {best.trust.newSeller
                          ? "New seller"
                          : best.trust.samples + " classified requests"}{" "}
                        · Checked {time(best.verified_at)} ·{" "}
                        {best.grade === "CAPACITY_VERIFIED"
                          ? "Isolated sandbox quota"
                          : "Per request only · capacity unconfirmed"}
                      </p>
                    )}
                    <div className="estimate">
                      <div className="line">
                        <span className="supplier">
                          <span className="avatar">
                            {best.label.slice(0, 1).toUpperCase()}
                          </span>
                          {best.label}
                          <CheckCircle2 size={15} />
                        </span>
                        <small>{best.discount / 100}% off</small>
                      </div>
                      <strong>
                        {fmt(best.total)}{" "}
                        <span>USDC {bulk ? "total" : "/ request"}</span>
                      </strong>
                      <p>
                        {bulk
                          ? fmt(units) + " reference units"
                          : model === speech
                            ? "128 characters · MP3"
                            : model === weather
                              ? "One weather lookup"
                              : "128 input + 128 output tokens"}{" "}
                        · Fee {fmt(best.fee)} USDC
                      </p>
                    </div>
                    <div className="metrics">
                      <div>
                        <span>
                          <Server /> Eligible
                        </span>
                        <b>
                          {route.ranked.length}{" "}
                          {route.ranked.length === 1 ? "offer" : "offers"}
                        </b>
                      </div>
                      <div>
                        <span>
                          <Clock3 /> Latency
                        </span>
                        <b>
                          {best.ms == null
                            ? "Pending"
                            : Math.round(best.ms) + " ms"}
                        </b>
                      </div>
                      <div>
                        <span>
                          <Activity /> Reliability
                        </span>
                        <b>
                          {best.history
                            ? Math.round(best.reliability * 100) + "%"
                            : "Pending"}
                        </b>
                      </div>
                    </div>
                    <details className="breakdown">
                      <summary>Price details</summary>
                      <p>
                        Reference value {fmt(best.units)} USDC ·{" "}
                        {time(best.price_at)}
                      </p>
                      <p>
                        Routing objective · {route.objective}. Reliability uses
                        a smoothed success rate.
                      </p>
                    </details>
                  </>
                ) : (
                  <p className="empty">
                    {route
                      ? "No eligible offers. Adjust filters or list supply."
                      : "Checking availability…"}
                  </p>
                )}
              </section>
              <section className="panel book">
                <div className="line">
                  <h3>
                    <Layers /> Order book
                  </h3>
                  <span className="tag">Sandbox</span>
                </div>
                <div className="bookRow columnHead">
                  <span>Seller</span>
                  <span>Available</span>
                  <span>Rate</span>
                  <span>Discount</span>
                  <span />
                </div>
                {allowed.map((o: any) => (
                  <button
                    key={o.id}
                    className={
                      "bookRow row " + (best?.id === o.id ? "chosen" : "")
                    }
                    aria-pressed={objective === "MANUAL" && offer === o.id}
                    title={"Expires " + time(o.expires)}
                    onClick={() => {
                      F(o.id);
                      O("MANUAL");
                      U(null);
                    }}
                  >
                    <span className="supplier">
                      <span className="avatar">
                        {o.label.slice(0, 1).toUpperCase()}
                      </span>
                      {o.label}{" "}
                      <small>
                        {o.verification} · {o.trust?.score}/100
                      </small>
                    </span>
                    <span>
                      {o.available === null ? "Unknown" : fmt(o.available)}
                    </span>
                    <span>{o.bps / 10000}×</span>
                    <span className="saving">{(10000 - o.bps) / 100}%</span>
                    <ChevronRight />
                    {route?.rejected?.[o.id] && (
                      <span className="reason">{route.rejected[o.id]}</span>
                    )}
                  </button>
                ))}
                {allowed.length > 0 && (
                  <p className="caption">
                    {objective === "MANUAL" ? (
                      <button
                        className="reset"
                        onClick={() => {
                          F("");
                          O("PRICE");
                          U(null);
                        }}
                      >
                        Clear pinned offer
                      </button>
                    ) : (
                      "Select a seller to pin the route."
                    )}{" "}
                    {best && "Offer expires " + time(best.expires)}
                  </p>
                )}
                {!allowed.length && (
                  <a className="blue" href="/sell">
                    List capacity →
                  </a>
                )}
              </section>
            </div>
          </div>
        ) : !user ? (
          <section className="panel locked">
            <div className="lockVisual">
              <div>{page === "Sell" ? <Layers /> : <BriefcaseBusiness />}</div>
            </div>
            <div>
              <h2>
                {page === "Sell"
                  ? "List your first offer"
                  : page === "Portfolio"
                    ? "Access your portfolio"
                    : "Admin sign-in"}
              </h2>
              <p>
                {page === "Sell"
                  ? "Connect your wallet to set prices, publish approved capacity and track earnings."
                  : "Sign in with your Stellar wallet to view your account."}
              </p>
              {connect}
              <p className="hint">
                <LockKeyhole size={15} /> Sign-in is free and requires no
                payment.
              </p>
            </div>
          </section>
        ) : page === "Sell" ? (
          <div className="grid sellerGrid">
            <section className="panel listingForm" ref={listingForm}>
              <h2>
                <Layers /> List capacity
              </h2>
              <p>
                Use a dedicated, restricted inference key. Never enter an
                administrator or wallet secret.
              </p>
              <details>
                <summary>
                  Request support for a missing provider (optional)
                </summary>
                {data["providers/requests"]?.map((r: any) => (
                  <p key={r.id}>
                    {r.name} · {r.status} {r.reason}
                  </p>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const fields = new FormData(e.currentTarget);
                    run(async () => {
                      try {
                        const f = fields.get("spec") as File;
                        if (f.size > 65536)
                          throw Error("Choose a JSON file up to 64 KiB");
                        fields.delete("spec");
                        const v = await api("providers/requests", {
                          ...Object.fromEntries(fields),
                          permission: fields.get("permission") || undefined,
                          spec: f.size ? await f.text() : undefined,
                        });
                        supportStatus(
                          "Request " + short(v.id) + " · " + v.status,
                        );
                      } catch (error: any) {
                        supportStatus(error.message);
                      }
                    });
                  }}
                >
                  <label>
                    Category
                    <select name="category">
                      {["LLM", "Data", "Search", "RPC", "Media", "Other"].map(
                        (x) => (
                          <option key={x}>{x}</option>
                        ),
                      )}
                    </select>
                  </label>
                  <label>
                    Provider name
                    <input name="name" required maxLength={80} />
                  </label>
                  <label>
                    Public documentation URL
                    <input
                      name="docs"
                      type="url"
                      placeholder="https://"
                      required
                    />
                  </label>
                  <label>
                    Public pricing URL
                    <input
                      name="pricing"
                      type="url"
                      placeholder="https://"
                      required
                    />
                  </label>
                  <label>
                    Meter
                    <select name="meter">
                      <option>request</option>
                      <option>tokens</option>
                    </select>
                  </label>
                  <label>
                    Permission record ID
                    <input
                      name="permission"
                      placeholder="Required with a specification"
                    />
                  </label>
                  <label>
                    Optional OpenAPI 3 JSON · read-only operations
                    <input name="spec" type="file" accept=".json" />
                  </label>
                  <p>
                    Use public links without keys or query parameters. Review
                    does not activate a provider.
                  </p>
                  <button>Submit for review</button>
                  <p role="status">{support}</p>
                </form>
              </details>
              <Field
                label="Provider"
                options={(data.registry || []).map((id: string) => ({
                  id,
                  name:
                    id === "controlled-demo"
                      ? "Controlled sandbox"
                      : id === "elevenlabs"
                        ? "ElevenLabs"
                        : "OpenRouter",
                }))}
                value={sellerProvider}
                set={(v: string) => {
                  SellerProvider(v);
                  Attest(false);
                  setRotation("");
                  setProviderSecret("");
                  setKeyError("");
                  setCredential(null);
                  setCredits(null);
                  setProof(null);
                  SellerModel("");
                  Modes("Per use only");
                }}
              />
              {sellerProvider === "elevenlabs" && (
                <p>
                  Use a dedicated ElevenLabs key with User Read access to check
                  free or paid credits. This check does not generate audio.
                  Listing also requires Models Read and Text to Speech access.
                </p>
              )}
              {rotation && (
                <p>
                  Replacing the key for {short(rotation)} pauses its offers
                  until reverified.{" "}
                  <button
                    onClick={() => {
                      setRotation("");
                      setCredits(null);
                      setProviderSecret("");
                      setKeyError("");
                    }}
                  >
                    Cancel replacement
                  </button>
                </p>
              )}
              <Field
                type="password"
                label="Dedicated provider key"
                value={providerSecret}
                set={(v: string) => {
                  setProviderSecret(v);
                  if (isSpeech) Attest(false);
                  setKeyError("");
                  setCredential(null);
                  setCredits(null);
                  setProof(null);
                }}
              />
              {isSpeech && (
                <>
                  <div className="credit-actions">
                    <button
                      className={credits ? "" : "primary"}
                      type="button"
                      disabled={busy || (!credential && !!keyFormatHint)}
                      aria-describedby="key-feedback"
                      onClick={() => run(checkCredits)}
                    >
                      {readingCredits
                        ? "Checking credits…"
                        : credits
                          ? "Refresh credits"
                          : "Check credits"}
                    </button>
                    {!credential && !!providerSecret && (
                      <button
                        type="button"
                        onClick={() => {
                          setProviderSecret("");
                          setCredits(null);
                          setKeyError("");
                          Attest(false);
                        }}
                      >
                        Clear key
                      </button>
                    )}
                  </div>
                  <div aria-live="polite">
                    {credits && (
                      <CreditSummary credits={credits} saved={!!credential} />
                    )}
                  </div>
                </>
              )}
              {isSpeech && <SpeechPricing bps={bps} setBps={Bps} />}
              {showSave && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={attest}
                      onChange={(e) => {
                        Attest(e.target.checked);
                        setKeyError("");
                      }}
                    />{" "}
                    I have permission to list this capacity and save the
                    encrypted key.
                  </label>
                  <button
                    type="button"
                    aria-describedby="key-feedback"
                    disabled={busy || !!keyHint}
                    onClick={() => run(validateKey)}
                  >
                    {validatingKey
                      ? "Checking provider key…"
                      : "Validate and save encrypted key"}
                  </button>
                </>
              )}
              <div id="key-feedback" aria-live="polite">
                {validatingKey ? (
                  <p role="status">
                    Checking access and available quota. This step does not
                    generate audio.
                  </p>
                ) : keyError ? (
                  <p role="alert" className="notice">
                    {keyError}
                  </p>
                ) : !credential && (showSave ? keyHint : keyFormatHint) ? (
                  <p>{showSave ? keyHint : keyFormatHint}</p>
                ) : null}
              </div>
              {credential && (
                <>
                  {sellerProvider === "elevenlabs" ? (
                    <p>
                      Encrypted key saved · Tross allows up to{" "}
                      {fmt(credential.maximum)} reference USD.
                    </p>
                  ) : (
                    <p>
                      Key accepted · Spending allowance{" "}
                      {fmt(credential.allowance)} USD · Account balance{" "}
                      {credential.balance === null
                        ? "unknown"
                        : fmt(credential.balance) + " sandbox units"}
                    </p>
                  )}
                  <Field
                    label="Model to verify"
                    value={sellerModel}
                    set={(v: string) => {
                      SellerModel(v);
                      setProof(null);
                    }}
                    options={[
                      "",
                      ...credential.models.map((m: any) => m.model),
                    ]}
                  />
                  <p>
                    {sellerProvider !== "controlled-demo"
                      ? "This probe and subsequent calls can spend real provider credits, even on Testnet."
                      : "Sandbox quota is metered independently."}{" "}
                    {sellerModel === speech
                      ? "Each check sends “Hello Tross” (11 characters) to ElevenLabs and validates the MP3."
                      : sellerModel === weather
                        ? "One sandbox weather lookup."
                        : "Probe limit 16 output tokens."}{" "}
                    Verification uses the seller’s provider allowance. Enter 0
                    for monitoring to allow only one check.
                  </p>
                  <Field
                    label="Maximum per check · reference USD"
                    value={probeBudget}
                    set={setProbeBudget}
                  />
                  <Field
                    label="Additional monitoring budget · next 24 hours"
                    value={monitorBudget}
                    set={setMonitorBudget}
                  />
                  <p role="status">{probeMessage}</p>
                  <button
                    disabled={!sellerModel || atomic(probeBudget) === "0"}
                    onClick={() =>
                      run(async () => {
                        setProof(null);
                        const v = await probe(
                          credential.id,
                          sellerModel,
                          credential.revision,
                          monitorBudget,
                        );
                        setProof(v);
                        if (!v.eligibility.bulk) Modes("Per use only");
                      })
                    }
                  >
                    Verify model
                  </button>
                  {proof && (
                    <article aria-live="polite">
                      <b>
                        {proof.model} · {proof.status}
                      </b>
                      {proof.grade && (
                        <p>
                          Evidence grade {proof.grade.replaceAll("_", " ")} ·
                          checked {time(proof.observed)}
                        </p>
                      )}
                      {proof.checks && (
                        <>
                          <p>
                            Trust score {proof.score ?? "pending"} ·{" "}
                            {proof.checks.trust?.newSeller
                              ? "New seller"
                              : proof.checks.trust?.samples +
                                " classified requests"}
                          </p>
                          {Object.entries(proof.checks)
                            .filter(
                              ([k, v]) =>
                                typeof v === "string" && k !== "review",
                            )
                            .map(([k, v]) => (
                              <div key={k} className="line">
                                <span>{k}</span>
                                <b>{String(v).replaceAll("_", " ")}</b>
                              </div>
                            ))}
                          <p>
                            Evidence expires {time(proof.snapshot_expires)} ·
                            Check cost {fmt(proof.charged)} reference USD
                          </p>
                        </>
                      )}
                      {proof.details && (
                        <p>
                          {proof.model === speech ? (
                            "$0.08 per 1,000 characters · MP3"
                          ) : proof.model === weather ? (
                            fmt(weatherCost) + " USD per request"
                          ) : (
                            <>
                              Provider reference per million tokens ·{" "}
                              {fmt(proof.details.input_rate)} in /{" "}
                              {fmt(proof.details.output_rate)} out
                            </>
                          )}{" "}
                          · {time(proof.observed)}
                          <br />
                          Funding {proof.details.funding} · Isolation{" "}
                          {proof.details.isolation}
                        </p>
                      )}
                      <p>
                        Resale {proof.permission} · x402{" "}
                        {proof.eligibility.x402 ? "eligible" : "disabled"} ·
                        Bulk {proof.eligibility.bulk ? "eligible" : "disabled"}
                      </p>
                      <p>{proof.eligibility.reasons.join(" · ")}</p>
                      {!proof.eligibility.x402 && (
                        <>
                          <p>
                            {proof.eligibility.reasons.includes(
                              "REVERIFY_REQUIRED",
                            )
                              ? "Review updated. Verify the model again."
                              : "Send the operator control and resale evidence for credential " +
                                credential.id}
                          </p>
                          <button
                            onClick={() =>
                              run(async () =>
                                setProof(
                                  await api(
                                    "seller/credentials/" +
                                      credential.id +
                                      "/verification?model=" +
                                      encodeURIComponent(sellerModel),
                                  ),
                                ),
                              )
                            }
                          >
                            Refresh decision
                          </button>
                        </>
                      )}
                    </article>
                  )}
                  {sellerPool ? (
                    <p>Shares your existing pool and its expiry.</p>
                  ) : isSpeech ? null : (
                    <Field
                      label={"Spending ceiling · maximum " + fmt(maximum)}
                      value={cap}
                      set={Cap}
                    />
                  )}
                </>
              )}
              <>
                {isSpeech && !sellerPool && (
                  <Field
                    label={
                      "Spending ceiling · reference USD" +
                      (maximum ? " · maximum " + fmt(maximum) : "")
                    }
                    value={cap}
                    set={Cap}
                  />
                )}
                <Field label="Public listing name" value={label} set={Label} />
                {!isSpeech && (
                  <Field
                    label="Price multiplier · basis points"
                    value={bps}
                    set={Bps}
                  />
                )}
                <Field
                  label="Modes"
                  value={modes}
                  set={Modes}
                  options={
                    proof?.eligibility.bulk
                      ? ["Both", "Per use only", "Bulk only"]
                      : ["Per use only"]
                  }
                />
                {modes !== "Per use only" && (
                  <Field
                    label="Minimum bulk quantity"
                    value={floor}
                    set={Floor}
                  />
                )}
                <Field
                  label={
                    isSpeech ? "Daily limit · reference USD" : "Daily limit"
                  }
                  value={limit}
                  set={Limit}
                />
                <Field label="Validity · days" value={days} set={Days} />

                {data.listingRegistry && (
                  <article>
                    <b>USDC · Stellar Testnet</b>
                    <p>
                      Seller wallet {short(user.wallet)} · Payout{" "}
                      {short(user.payout || user.wallet)}
                    </p>
                    <p>
                      Publishing records your wallet, model, rate and expiry in
                      the{" "}
                      <a
                        className="blue"
                        target="_blank"
                        rel="noreferrer"
                        href={
                          "https://stellar.expert/explorer/testnet/contract/" +
                          data.listingRegistry
                        }
                      >
                        listing registry
                      </a>
                      . Your wallet pays a network fee in Testnet XLM. No USDC
                      is transferred at listing.
                    </p>
                    <p>
                      {local
                        ? "Buyer payments and payouts are simulated. "
                        : ""}
                      The exchange supports{" "}
                      <a
                        className="blue"
                        target="_blank"
                        rel="noreferrer"
                        href={
                          "https://stellar.expert/explorer/testnet/contract/" +
                          data.settlementAsset
                        }
                      >
                        Testnet USDC
                      </a>{" "}
                      only.
                    </p>
                  </article>
                )}
                <div id="publish-feedback" aria-live="polite">
                  {notice && publishNotice && !menu && (
                    <button className="notice" onClick={() => N("")}>
                      {notice} ×
                    </button>
                  )}
                  {!busy && publishHint && (credential || !notice) && (
                    <p>{publishHint}</p>
                  )}
                </div>
                <button
                  className="primary full"
                  aria-describedby="publish-feedback"
                  disabled={!!publishHint}
                  onClick={() => run(publish)}
                >
                  {publishing
                    ? "Publishing…"
                    : (data.listingRegistry
                        ? "Sign & publish at "
                        : "Publish at ") +
                      Number(bps) / 10000 +
                      "×"}
                </button>
              </>
            </section>
            <div className="sellerInventory">
              <section className="panel" id="seller-listings">
                <div className="listingActions">
                  <h3>
                    <Server /> Your listings
                  </h3>
                  <button className="primary" onClick={startListing}>
                    <Plus /> Create another listing
                  </button>
                </div>
                {listingMessage && <p role="status">{listingMessage}</p>}
                {!data["seller/offers"].some(
                  (o: any) => o.status !== "ARCHIVED",
                ) && (
                  <p className="empty">Published offers will appear here.</p>
                )}
                {data["seller/offers"]
                  .filter((o: any) => o.status !== "ARCHIVED")
                  .map((o: any) => (
                    <article key={o.id}>
                      <div className="listingActions">
                        <b>
                          {o.label} ·{" "}
                          {o.status === "ACTIVE" && !o.listed
                            ? "OFF MARKET"
                            : o.status}
                        </b>
                        <button
                          className="cancelListing"
                          disabled={o.status === "SUBMITTED"}
                          onClick={() => cancelListing(o)}
                        >
                          {o.status === "DRAFT"
                            ? "Cancel draft"
                            : "Cancel listing"}
                        </button>
                      </div>
                      {o.trust && (
                        <p>
                          {o.trust.grade.replaceAll("_", " ")} · {o.trust.score}
                          /100 · {o.trust.samples} classified requests ·{" "}
                          {time(o.verified_at)}
                        </p>
                      )}
                      <Meter
                        remaining={o.available}
                        total={String(
                          BigInt(o.available) +
                            BigInt(o.held) +
                            BigInt(o.reserved) +
                            BigInt(o.consumed),
                        )}
                      />
                      <p>
                        {o.reason || o.credential_reason} {o.model} ·{" "}
                        {o.bps / 10000}× · {o.live ? "x402 " : ""}
                        {o.bulk ? "Bulk" : ""}
                        <br />
                        {fmt(o.available)} available · {fmt(o.held)} held ·{" "}
                        {fmt(o.reserved)} reserved · {fmt(o.consumed)} consumed
                        <br />
                        Expires {time(o.expires)}
                      </p>
                      {o.listing_tx && (
                        <p>Stellar Testnet · USDC · {tx(o.listing_tx)}</p>
                      )}
                      {o.status === "SUBMITTED" ? (
                        <p role="status">
                          Waiting for Testnet confirmation. Cancellation will be
                          available afterward.
                        </p>
                      ) : (
                        <>
                          {o.status === "DRAFT" ? (
                            <button
                              className="primary"
                              onClick={() => run(() => finishListing(o.id))}
                            >
                              Sign and publish
                            </button>
                          ) : (
                            <>
                              <button
                                onClick={() =>
                                  run(() =>
                                    api(
                                      "seller/offers/" + o.id,
                                      {
                                        status:
                                          o.status === "ACTIVE"
                                            ? "PAUSED"
                                            : "ACTIVE",
                                      },
                                      "PATCH",
                                    ),
                                  )
                                }
                              >
                                {o.status === "ACTIVE" ? "Pause" : "Resume"}
                              </button>{" "}
                              {!o.listing_tx && (
                                <button
                                  onClick={() => {
                                    const v = window.prompt(
                                      "New price in basis points",
                                      o.bps,
                                    );
                                    if (v)
                                      run(() =>
                                        api(
                                          "seller/offers/" + o.id,
                                          { multiplierBps: +v },
                                          "PATCH",
                                        ),
                                      );
                                  }}
                                >
                                  Edit price
                                </button>
                              )}
                              {o.listing_tx && (
                                <small>
                                  To change the signed price, cancel and publish
                                  a new listing.
                                </small>
                              )}
                            </>
                          )}
                          <button
                            onClick={() => {
                              const p = data["seller/pools"].find(
                                (p: any) => p.id === o.pool,
                              );
                              setRotation(p.credential);
                              SellerProvider(p.provider);
                              Modes("Per use only");
                              setProviderSecret("");
                              setKeyError("");
                              setCredential(null);
                              setCredits(null);
                              setProof(null);
                              Attest(false);
                              listingForm.current?.scrollIntoView({
                                block: "start",
                                behavior: "smooth",
                              });
                            }}
                          >
                            Replace key
                          </button>{" "}
                          <button
                            onClick={() =>
                              confirm(
                                "Authorize one check up to " +
                                  probeBudget +
                                  " reference USD? This replaces monitoring consent.",
                              ) &&
                              run(async () => {
                                await probe(
                                  data["seller/pools"].find(
                                    (p: any) => p.id === o.pool,
                                  ).credential,
                                  o.model,
                                  o.revision,
                                );
                                N("Model verified");
                              })
                            }
                          >
                            Reverify
                          </button>{" "}
                        </>
                      )}
                    </article>
                  ))}
              </section>
              <section className="panel">
                <h3>
                  <CircleDollarSign /> Earnings · USDC
                </h3>
                {!data["seller/earnings"].length && (
                  <p className="empty">
                    Earnings appear here after your first paid request.
                  </p>
                )}
                {data["seller/earnings"].map((e: any) => (
                  <article key={e.id}>
                    {e.label} · {fmt(e.paid)} paid ·{" "}
                    {e.mode === "bulk"
                      ? fmt(
                          (BigInt(e.amount) * BigInt(e.consumed)) /
                            BigInt(e.quantity),
                        )
                      : e.state === "SUCCEEDED"
                        ? fmt(e.amount)
                        : "0"}{" "}
                    earned · {e.payment || e.mode}{" "}
                    {e.receipts?.map((r: any) => (
                      <div key={r.id}>{tx(r.tx)}</div>
                    ))}
                  </article>
                ))}
              </section>
            </div>
          </div>
        ) : page === "Admin" ? (
          user.admin ? (
            <section className="panel">
              <h2>Provider reviews</h2>
              <details>
                <summary>Provider configuration</summary>
                {data.capabilities.map((v: any) => (
                  <article key={v.id}>
                    {v.id} · version {v.config_version} · maximum{" "}
                    {fmt(v.capabilities.maxProbeAtomic || 100000)} USD
                    <button
                      onClick={() => {
                        const amount = window.prompt(
                          "New lower maximum in USD",
                        );
                        const evidence =
                          amount && window.prompt("Policy record ID");
                        if (evidence)
                          run(() =>
                            api(
                              "admin/providers/" + v.id + "/config-versions",
                              {
                                maxProbeAtomic: Number(atomic(amount!)),
                                evidence,
                              },
                            ),
                          );
                      }}
                    >
                      Propose lower check ceiling
                    </button>
                  </article>
                ))}
                {proposals(data["admin/reconcile"].reviews)}
              </details>
              {data["admin/reconcile"].reviews.alerts?.map((r: any) => (
                <p role="alert" key={r.issue}>
                  {r.issue} · {r.affected}
                </p>
              ))}
              <details>
                <summary>Failed checks in the last 24 hours</summary>
                {data["admin/reconcile"].reviews.failures?.map((r: any) => (
                  <p key={r.provider + "-" + r.reason}>
                    {r.provider} · {r.reason || "Unclassified"} · {r.failures}
                  </p>
                ))}
              </details>
              {data["admin/reconcile"].reviews.queue.map((r: any) => (
                <p key={r.status}>
                  {r.jobs} {r.status} · oldest {time(r.oldest)}
                </p>
              ))}
              {data["admin/reconcile"].reviews.spend.map((r: any) => (
                <p key={r.provider}>
                  {r.provider} · 24h probe usage {fmt(r.charged || 0)} ·{" "}
                  {r.uncertain} unconfirmed · {Number(r.seconds).toFixed(1)}{" "}
                  seconds average
                </p>
              ))}
              {["submissions", "incidents"].map((kind) => (
                <section key={kind}>
                  <h3>{kind}</h3>
                  {data["admin/reconcile"].reviews[kind].map((item: any) => (
                    <article key={item.id}>
                      <b>
                        {item.name || item.offer} · {item.status || item.reason}
                      </b>
                      <p>
                        {item.category} {item.docs} {item.pricing}{" "}
                        {item.permission_ref} {item.meter}
                      </p>
                      {item.candidates?.operations.map((op: any) => (
                        <p key={op.id}>
                          {op.method} {item.candidates.origin}
                          {op.path} · {op.id}
                        </p>
                      ))}
                      {(!item.status || item.status === "PENDING") &&
                        ["REVIEWED", "DECLINED"].map((status) => (
                          <button
                            key={status}
                            onClick={() => {
                              const reason = window.prompt(
                                "Record review findings (at least 8 characters)",
                              );
                              if (reason)
                                run(() =>
                                  api("admin/" + kind + "/" + item.id, {
                                    status,
                                    reason,
                                  }),
                                );
                            }}
                          >
                            {status}
                          </button>
                        ))}
                    </article>
                  ))}
                </section>
              ))}
              <details>
                <summary>Stale offers and review history</summary>
                {data["admin/reconcile"].reviews.stale.map((o: any) => (
                  <p key={o.id}>
                    {o.label} · {o.reason || "Refresh evidence"}
                  </p>
                ))}
                {data["admin/reconcile"].reviews.decisions.map((v: any) => (
                  <p key={v.id}>
                    {v.model} · {v.decision} · {time(v.created)} ·{" "}
                    {v.evidence_ref}
                  </p>
                ))}
              </details>
              <h2>Reconciliation</h2>
              {data["admin/reconcile"].verification?.map((c: any) => (
                <article key={c.id + c.model}>
                  <b>
                    {c.provider} · {c.permission}
                  </b>
                  <p>
                    {c.id} · {c.model} · {c.status}{" "}
                    {c.tier && " · " + c.tier + " plan"}
                  </p>
                  {["APPROVED", "REJECTED"].map((decision) => (
                    <button
                      key={decision}
                      onClick={() => {
                        const evidence = window.prompt(
                          "Enter the operator review record ID for resale and funding policy. Decisions expire in 30 days.",
                        );
                        const control =
                          evidence &&
                          window.prompt("Account control evidence ID");
                        if (
                          control &&
                          evidence &&
                          (decision === "REJECTED" ||
                            confirm(
                              c.tier === "free"
                                ? "Does the evidence explicitly authorize this free plan for the proposed Testnet distribution? Standard free use is noncommercial."
                                : "Authorize capped per-use service for this model with unknown funding?",
                            ))
                        )
                          run(() =>
                            api("admin/verification/" + c.id + "/review", {
                              decision,
                              model: c.model,
                              tier: c.tier ?? undefined,
                              revision: c.revision,
                              control,
                              fundingException: decision === "APPROVED",
                              evidence,
                              expires: new Date(Date.now() + 30 * 86400000),
                            }),
                          );
                      }}
                    >
                      {decision === "APPROVED"
                        ? "Approve request mode"
                        : "Reject"}
                    </button>
                  ))}
                </article>
              ))}
              <details>
                <summary>Verification and settlement metrics</summary>
                <pre>
                  {JSON.stringify(
                    [
                      data["admin/reconcile"].metrics,
                      data["admin/reconcile"].liabilities,
                    ],
                    null,
                    2,
                  )}
                </pre>
              </details>
              <pre>
                {JSON.stringify(data["admin/reconcile"].summary, null, 2)}
              </pre>
              {data["admin/reconcile"].pools
                .filter((p: any) => !p.approved)
                .map((p: any) => (
                  <button
                    key={p.id}
                    onClick={() =>
                      run(() => api("admin/pools/" + p.id + "/approve", {}))
                    }
                  >
                    Approve {p.id}
                  </button>
                ))}
              {data.offers.map((o: any) => (
                <button
                  key={o.id}
                  onClick={() =>
                    run(() => api("admin/offers/" + o.id + "/pause", {}))
                  }
                >
                  Pause {o.label}
                </button>
              ))}
              <pre>
                {JSON.stringify(
                  {
                    jobs: data["admin/reconcile"].jobs,
                    requests: data["admin/reconcile"].requests,
                    unknown: data["admin/reconcile"].unknown,
                  },
                  null,
                  2,
                )}
              </pre>
            </section>
          ) : user.reviewer ? (
            <section className="panel">
              <h2>Pending configuration reviews</h2>
              {proposals(data["admin/verification/reviews"])}
            </section>
          ) : (
            <p>Access denied</p>
          )
        ) : (
          <div className="grid">
            <div>
              {data["seller/trust"]?.length > 0 && (
                <section className="panel">
                  <h2>Verification history</h2>
                  {data["seller/trust"].map((r: any) => (
                    <article key={r.id}>
                      <b>
                        {r.model} ·{" "}
                        {r.reason ||
                          (Date.parse(r.expires) < Date.now()
                            ? "Expired"
                            : r.grade || r.status)}
                      </b>
                      <p>
                        Last check {time(r.created)} · Balance{" "}
                        {r.balance == null
                          ? "unknown"
                          : fmt(r.balance) + " sandbox units"}{" "}
                        · Allowance{" "}
                        {r.allowance == null ? "unknown" : fmt(r.allowance)}
                      </p>
                      {r.checks?.trust && (
                        <details>
                          <summary>
                            Score at verification · {r.score}/100
                          </summary>
                          {Object.entries(r.checks.trust.components).map(
                            ([k, v]) => (
                              <p key={k}>
                                {k} · {String(v)}
                              </p>
                            ),
                          )}
                        </details>
                      )}
                      {Number(r.monitoring) > 0 && (
                        <p>
                          Monitoring budget left {fmt(r.monitoring)}{" "}
                          <button
                            onClick={() =>
                              run(() =>
                                api("seller/monitoring/revoke", {
                                  credential: r.credential,
                                  model: r.model,
                                }),
                              )
                            }
                          >
                            Stop monitoring
                          </button>
                        </p>
                      )}
                      <button
                        onClick={() =>
                          confirm(
                            "Authorize one new check up to " +
                              probeBudget +
                              " reference USD and replace monitoring consent?",
                          ) &&
                          run(() => probe(r.credential, r.model, r.revision))
                        }
                      >
                        Reverify
                      </button>
                    </article>
                  ))}
                  <p role="status">{probeMessage}</p>
                  <details>
                    <summary>Probe costs</summary>
                    {data["seller/probes"].map((r: any, i: number) => (
                      <p key={i}>
                        {time(r.created)} · {r.model} · {r.status} ·{" "}
                        {r.charged
                          ? fmt(r.charged)
                          : r.dispatched
                            ? "Unknown"
                            : "No dispatch"}{" "}
                        / {fmt(r.budget)} reference USD
                      </p>
                    ))}
                  </details>
                </section>
              )}
              <section className="panel">
                <h2>
                  <KeyRound /> API keys
                </h2>
                {secretBox}
                <Clip value={origin + "/v1/chat/completions"} />
                {!data.keys.length && (
                  <p className="empty">
                    Create a scoped API key in Swap to start making requests.
                  </p>
                )}
                {data.keys.map((k: any) => (
                  <article key={k.id}>
                    <b>
                      {k.name} · {k.prefix}…
                    </b>
                    <p>{k.revoked ? "Revoked" : k.profile}</p>
                    {!k.revoked &&
                      ["Rotate", "Revoke"].map((n) => (
                        <button
                          key={n}
                          onClick={() =>
                            confirm(n + " this key?") &&
                            run(async () => {
                              const r = await api(
                                "keys/" + k.id,
                                {},
                                n === "Rotate" ? "POST" : "DELETE",
                              );
                              S(r.key || "");
                            })
                          }
                        >
                          {n}
                        </button>
                      ))}
                  </article>
                ))}
                <a className="blue" href="/swap">
                  Configure route →
                </a>
              </section>
              <section className="panel">
                <h3>
                  <Wallet /> Payment wallets
                </h3>
                <p>{user.wallet}</p>
                {data["payment-wallets"].map((w: any) => (
                  <p key={w.wallet}>
                    {w.wallet}{" "}
                    <button
                      onClick={() =>
                        run(() =>
                          api("payment-wallets/" + w.wallet, {}, "DELETE"),
                        )
                      }
                    >
                      Unlink
                    </button>
                  </p>
                ))}
                {!local && (
                  <button onClick={() => run(() => wallet("payment-wallets"))}>
                    Link payment wallet
                  </button>
                )}
              </section>
            </div>
            <div>
              <section className="panel">
                <h2>
                  <Database /> Allocations
                </h2>
                {!data.allocations.some(
                  (a: any) => a.state !== "CANCELLED",
                ) && (
                  <p className="empty">You have no reserved capacity yet.</p>
                )}
                {data.allocations
                  .filter((a: any) => a.state !== "CANCELLED")
                  .map((a: any) => (
                    <article key={a.id}>
                      <b>
                        {a.snapshot.label} · {a.state}
                      </b>
                      <Meter remaining={a.remaining} total={a.quantity} />
                      <p>
                        {fmt(a.remaining)} remaining · {fmt(a.consumed)}{" "}
                        consumed · {fmt(a.inflight)} in flight
                        <br />
                        {fmt(a.amount)} escrow · {fmt(a.paid)} paid · expires{" "}
                        {time(a.expires)}
                      </p>
                      <Clip value={a.id} />
                      {tx(a.tx)}
                      {[...(a.payouts || []), ...(a.refunds || [])].map((e) => (
                        <p key={e.id}>
                          {e.id.split(":")[0]} {fmt(e.amount)} {tx(e.tx)}
                        </p>
                      ))}
                      {a.state === "ACTIVE" && (
                        <a className="blue" href={"/swap?allocation=" + a.id}>
                          Use allocation →
                        </a>
                      )}
                    </article>
                  ))}
                <a href="/swap" className="blue">
                  Explore offers →
                </a>
              </section>
              <section className="panel">
                <h3>
                  <Activity /> Activity
                </h3>
                {!data.requests.length && (
                  <p className="empty">
                    Your requests and receipts will appear here.
                  </p>
                )}
                {data.requests.map((r: any) => (
                  <article key={r.id}>
                    {r.label} · {r.state}
                    <p>
                      {short(r.id)} · {r.payment} ·{" "}
                      {r.mode === "x402"
                        ? fmt(r.amount) + " USDC"
                        : fmt(r.actual) + " units"}{" "}
                      {tx(r.tx)}
                      {r.jobs?.map((j: any) => (
                        <span key={j.kind}>
                          {" "}
                          · {j.kind} {j.state}
                        </span>
                      ))}
                      {[...(r.payouts || []), ...(r.refunds || [])].map(
                        (f: any) => (
                          <span key={f.id}>
                            {" "}
                            · {fmt(f.amount)} USDC {tx(f.tx)}
                          </span>
                        ),
                      )}
                    </p>
                  </article>
                ))}
              </section>
            </div>
          </div>
        )}
      </fieldset>
      <footer className="wrap">
        <Brand />
        <p>
          Seller-listed capacity · Usage metered by Tross · Encrypted results
          retained 15 minutes
        </p>
      </footer>
    </main>
  );
}
