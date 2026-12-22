import {
  weatherPath,
  weatherInput,
  speechInput,
  speechPath,
} from "../shared/service.ts";
import type { ClientStellarSigner } from "@x402/stellar";
import {
  decodePaymentRequiredHeader,
  encodePaymentSignatureHeader,
} from "@x402/core/http";
type Options = {
  baseURL: string;
  apiKey: string;
  profile?: string;
  signer?: ClientStellarSigner;
  recipient?: string;
  maxPaymentAtomic: string;
  budgetAtomic: string;
  approve?: (amount: string) => Promise<boolean>;
  local?: boolean;
};
export function createExchangeClient(opts: Options) {
  let remaining = BigInt(opts.budgetAtomic);
  return {
    speech(input: unknown, idem = crypto.randomUUID()) {
      return this.chat(speechInput.parse(input), undefined, idem, "speech");
    },
    weather(input: unknown, idem = crypto.randomUUID()) {
      return this.chat(weatherInput.parse(input), undefined, idem, true);
    },
    async chat(
      body: unknown,
      allocation?: string,
      idem = crypto.randomUUID(),
      dataOperation: boolean | "speech" = false,
    ) {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: "Bearer " + opts.apiKey,
        "Idempotency-Key": idem,
        "X-API-Payment-Mode": allocation ? "allocation" : "x402",
      };
      if (opts.profile) headers["X-Route-Profile-ID"] = opts.profile;
      if (opts.signer) headers["X-Payer"] = opts.signer.address;
      if (allocation) headers["X-Allocation-ID"] = allocation;
      const url =
          opts.baseURL +
          (dataOperation === "speech"
            ? speechPath
            : dataOperation
              ? weatherPath
              : "/v1/chat/completions"),
        content = JSON.stringify(body);
      const send = () =>
        fetch(url, {
          method: "POST",
          headers,
          body: content,
          redirect: "error",
        });
      let r = await send();
      if (r.status === 402 && !allocation) {
        const info = await r.json(),
          amount = BigInt(info.amount);
        if (
          amount <= 0n ||
          amount > remaining ||
          amount > BigInt(opts.maxPaymentAtomic) ||
          r.headers.get("X-Quote-ID") !== info.quoteId ||
          !Number.isFinite(Date.parse(info.expires)) ||
          Date.parse(info.expires) <= Date.now()
        )
          throw Error("Invalid quote or spending limit exceeded");
        remaining -= amount;
        headers["X-Quote-ID"] = info.quoteId;
        if (opts.approve && !(await opts.approve(info.amount))) {
          remaining += amount;
          throw Error("Authorization declined");
        }
        if (
          opts.local &&
          info.simulation &&
          ["localhost", "127.0.0.1"].includes(new URL(url).hostname)
        )
          headers["PAYMENT-SIGNATURE"] = "local:" + info.quoteId;
        else {
          const { ExactStellarScheme, getUsdcAddress } =
            await import("@x402/stellar");
          const required = decodePaymentRequiredHeader(
              r.headers.get("PAYMENT-REQUIRED") || "",
            ),
            a = required.accepts[0];
          if (
            !opts.signer ||
            !opts.recipient ||
            required.resource?.url !== url ||
            required.x402Version !== 2 ||
            a?.network !== "stellar:testnet" ||
            a.asset !== getUsdcAddress("stellar:testnet") ||
            a.scheme !== "exact" ||
            a.payTo !== opts.recipient ||
            a.amount !== info.amount ||
            a.extra?.quoteId !== info.quoteId
          )
            throw Error("Payment terms mismatch");
          if (Date.parse(info.expires) <= Date.now())
            throw Error("Quote expired");
          const payload = await new ExactStellarScheme(
            opts.signer,
          ).createPaymentPayload(2, a);
          headers["PAYMENT-SIGNATURE"] = encodePaymentSignatureHeader({
            ...payload,
            resource: required.resource,
            accepted: a,
          });
        }
        r = await send();
      }
      const result = await r.json();
      if (!r.ok)
        throw Object.assign(Error(result.error?.message || "Request failed"), {
          code: result.error?.code,
        });
      return result;
    },
  };
}
