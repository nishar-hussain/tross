import { weather, weatherCost, speech, speechRate } from "./service.ts";
import { z } from "zod";
export class Fault extends Error {
  constructor(
    public status: number,
    code: string,
  ) {
    super(code);
  }
}
export function check(
  ok: unknown,
  status = 403,
  code = "FORBIDDEN",
): asserts ok {
  if (!ok) throw new Fault(status, code);
}
export const atomic = z.string().regex(/^[1-9]\d{0,17}$/),
  uuid = z.string().uuid();
export const policy = z.strictObject({
  model: z.string().optional(),
  objective: z
    .enum([
      "PRICE",
      "DISCOUNT",
      "LATENCY",
      "RELIABILITY",
      "MANUAL",
      "AUTOMATIC",
    ])
    .optional(),
  offerId: uuid.optional(),
  minDiscountBps: z.int().min(0).max(10000).optional(),
  maxTotalAtomic: atomic.optional(),
  priceToleranceBps: z.int().min(0).max(10000).optional(),
  maxLatencyMs: z.int().positive().optional(),
  allowedProviders: z.array(z.string()).optional(),
  blockedProviders: z.array(z.string()).optional(),
  mode: z.enum(["x402", "allocation", "both"]).optional(),
  fallback: z.boolean().optional(),
});
export type Policy = z.infer<typeof policy>;
export const chat = z.strictObject({
  model: z.string(),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(["system", "user", "assistant"]),
        content: z.string().min(1),
      }),
    )
    .min(1)
    .max(64),
  max_tokens: z.int().positive().max(512),
  stream: z.literal(false).optional(),
  routing: policy.optional(),
});
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
export function units(o: any, i: number, n: number) {
  if (o.model === speech) return BigInt(i) * speechRate;
  if (o.model === weather) return BigInt(weatherCost);
  return (
    ceil(BigInt(i) * BigInt(o.input_rate), 1000000n) +
    ceil(BigInt(n) * BigInt(o.output_rate), 1000000n)
  );
}
export function price(q: bigint, bps: number, fee = 0) {
  const amount = ceil(q * BigInt(bps), 10000n),
    fees = ceil(amount * BigInt(fee), 10000n),
    total = amount + fees;
  return {
    amount: String(amount),
    fee: String(fees),
    total: String(total),
    discount: Number(((q - total) * 10000n) / q),
  };
}
export function budget(max: bigint, cap: bigint, bps: number, fee = 0) {
  let lo = 0n,
    hi = cap;
  while (lo < hi) {
    const m = (lo + hi + 1n) / 2n;
    if (BigInt(price(m, bps, fee).total) <= max) lo = m;
    else hi = m - 1n;
  }
  return lo;
}
export function rank(
  offers: any[],
  p: Policy,
  mode: string,
  input: number,
  output: number,
  quantity?: string,
  limits: Policy[] = [],
) {
  const rejected: Record<string, string> = {};
  const candidates = offers.flatMap((o) => {
    const q = quantity ? BigInt(quantity) : units(o, input, output),
      cost = price(q, o.bps);
    const fail = (reason: string) => {
      rejected[o.id] = reason;
      return [];
    };
    if (o.model !== p.model || !(mode === "x402" ? o.live : o.bulk))
      return fail("Model or mode");
    if (o.blocked && +new Date(o.blocked) > Date.now())
      return fail("Circuit open");
    if (
      BigInt(o.available) < q ||
      (mode === "x402" && BigInt(o.left_today) < q) ||
      (mode !== "x402" && q < BigInt(o.minimum))
    )
      return fail("Capacity limit");
    for (const l of [p, ...limits]) {
      if (
        (l.model && l.model !== o.model) ||
        (l.objective === "MANUAL" && l.offerId !== o.id) ||
        (l.allowedProviders && !l.allowedProviders.includes(o.provider)) ||
        l.blockedProviders?.includes(o.provider)
      )
        return fail("Provider or offer policy");
      if (
        (l.maxTotalAtomic && BigInt(cost.total) > BigInt(l.maxTotalAtomic)) ||
        cost.discount < (l.minDiscountBps ?? 0)
      )
        return fail("Price limit");
      if (l.maxLatencyMs && (o.ms == null || o.ms > l.maxLatencyMs))
        return fail("Latency limit");
    }
    return [
      {
        ...o,
        ...cost,
        units: String(q),
        reliability:
          ((o.history || "").split("1").length + 9) /
          ((o.history || "").length + 12),
      },
    ];
  });
  const cmp = (a: any, b: any) => Number(BigInt(a.total) - BigInt(b.total)),
    lat = (a: any, b: any) => (a.ms ?? 1e9) - (b.ms ?? 1e9),
    rel = (a: any, b: any) => b.reliability - a.reliability;
  const first = candidates.sort(cmp)[0],
    obj = p.objective || "PRICE";
  const ranked = candidates
    .filter((o) => {
      if (
        ["LATENCY", "RELIABILITY"].includes(obj) &&
        BigInt(o.total) * 10000n >
          BigInt(first.total) * BigInt(10000 + (p.priceToleranceBps ?? 0))
      ) {
        rejected[o.id] = "Outside price band";
        return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        (obj === "LATENCY"
          ? lat(a, b)
          : obj === "RELIABILITY"
            ? rel(a, b)
            : obj === "DISCOUNT"
              ? b.discount - a.discount
              : 0) ||
        cmp(a, b) ||
        rel(a, b) ||
        (obj === "AUTOMATIC" ? lat(a, b) : 0) ||
        +new Date(a.created) - +new Date(b.created) ||
        a.id.localeCompare(b.id),
    );
  return { ranked, rejected, objective: obj };
}
