import type { Descriptor } from "./adapter.ts";
import { z } from "zod";
import { speech, speechRate, speechVoice } from "../shared/service.ts";
import { check } from "../shared/core.ts";

export const synthesisPath =
  `/text-to-speech/${speechVoice}?output_format=mp3_44100_128` as const;
const supportedPlan = z.enum([
  "free",
  "starter",
  "creator",
  "pro",
  "scale",
  "business",
  "enterprise",
  "growing_business",
  "independent_publisher",
]);

// Return a small allowlist only. Never send provider billing records to the browser.
export function creditSummary(subscription: unknown) {
  const usage = z
    .object({
      tier: z.string().trim().min(1).max(64),
      status: z.string().max(64).nullish(),
      character_count: z.int().nonnegative(),
      character_limit: z.int().nonnegative(),
      next_character_count_reset_unix: z
        .int()
        .positive()
        .max(253402300799)
        .nullish()
        .catch(null),
    })
    .safeParse(subscription);
  check(usage.success, 422, "ELEVENLABS_USAGE_UNKNOWN");
  const {
    tier,
    status,
    character_limit: total,
    character_count: used,
    next_character_count_reset_unix: reset,
  } = usage.data;
  const remaining = Math.max(0, total - used);
  const restriction =
    !supportedPlan.safeParse(tier).success ||
    (status !== "active" &&
      !(tier === "free" && (status === "free" || status == null)))
      ? "SUBSCRIPTION_INACTIVE"
      : !remaining
        ? "QUOTA_EXHAUSTED"
        : null;
  return {
    tier,
    total,
    used,
    remaining,
    resetAt: reset ? new Date(reset * 1000).toISOString() : null,
    checkedAt: new Date().toISOString(),
    restriction,
  };
}
export function subscriptionQuota(subscription: unknown) {
  const summary = creditSummary(subscription);
  if (summary.restriction && summary.restriction !== "QUOTA_EXHAUSTED")
    check(false, 422, summary.restriction);
  return summary.remaining;
}
export function speechCatalog(subscription: unknown, models: unknown) {
  const remainingCharacters = subscriptionQuota(subscription);
  const m =
    Array.isArray(models) &&
    models.find(
      (v) =>
        v?.model_id === "eleven_multilingual_v2" &&
        v.can_do_text_to_speech === true,
    );
  check(m, 422, "ELEVENLABS_MODEL_UNAVAILABLE");
  const rate = m.model_rates?.character_cost_multiplier;
  check(rate === undefined || rate === 1, 422, "MODEL_PRICE_UNKNOWN");
  // Account-wide credits are neither isolated key quota nor proof of purchased funds.
  return {
    tier: creditSummary(subscription).tier,
    domain: null,
    balance: null,
    remainingCharacters,
    remaining: String(BigInt(remainingCharacters) * speechRate),
    models: [
      {
        model: speech,
        input_rate: String(speechRate * 1000000n),
        output_rate: "0",
      },
    ] as Descriptor[],
  };
}

// Validate MPEG-1 Layer III, 44.1 kHz, 128 kbps. Reject truncated frames,
// HTML/JSON errors, unbounded metadata and mismatched formats.
export function validSpeechAudio(b: Buffer) {
  let offset = 0;
  if (b.toString("ascii", 0, 3) === "ID3") {
    if (b.length < 10 || b.subarray(6, 10).some((n) => n >= 128)) return false;
    offset = 10 + b.subarray(6, 10).reduce((n, v) => n * 128 + v, 0);
    if (offset > 65536) return false;
  }
  let frames = 0;
  while (offset + 4 <= b.length) {
    if (
      b[offset] !== 255 ||
      (b[offset + 1] & 254) !== 250 ||
      (b[offset + 2] & 252) !== 144
    )
      return false;
    offset += 417 + ((b[offset + 2] >> 1) & 1);
    frames++;
  }
  return offset === b.length && frames >= 3;
}
