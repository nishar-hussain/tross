import https from "node:https";
import { resolve4 } from "node:dns/promises";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { env, demo } from "../database/index.ts";
import { check, Fault, units } from "../shared/core.ts";
export const sandbox = "controlled-demo";
export const enabled = (p: string) =>
  p === sandbox ||
  (p === "openrouter" &&
    env.OPENROUTER_ENABLED === "true" &&
    env.WEB_ORIGIN?.startsWith("https://"));
export function fingerprint(raw: string) {
  const key = env.FINGERPRINT_KEY || (demo ? env.VAULT_KEY : undefined);
  check(key && /^[a-f0-9]{64}$/.test(key), 503, "FINGERPRINT_KEY_REQUIRED");
  return createHmac("sha256", Buffer.from(key, "hex"))
    .update("credential:" + raw)
    .digest("hex");
}
export function decimal(raw: string, scale: number, round = false) {
  const m = /^(\d+)(?:\.(\d+))?(?:e-(\d+))?$/i.exec(raw);
  check(
    m && raw.length < 64 && Number(m[3] || 0) < 50,
    422,
    "MODEL_PRICE_UNKNOWN",
  );
  const v = BigInt(m[1] + (m[2] || "")) * 10n ** BigInt(scale),
    d = 10n ** BigInt((m[2]?.length || 0) + Number(m[3] || 0));
  return String((v + (round ? d - 1n : 0n)) / d);
}
export class Upstream extends Fault {
  constructor(
    public code: string,
    public uncertain = false,
    public wait = 30,
  ) {
    super(503, code);
  }
}
export function failure(code: number, retry?: string) {
  const reason: Record<number, string> = {
    401: "AUTH_INVALID",
    402: "QUOTA_EXHAUSTED",
    403: "ACCESS_DENIED",
    404: "MODEL_UNAVAILABLE",
    429: "RATE_LIMITED",
    400: "BUYER_INPUT",
    422: "BUYER_INPUT",
  };
  return new Upstream(
    reason[code] || "TRANSIENT",
    code >= 500,
    Math.max(
      1,
      Math.ceil(
        Number(retry) || (Date.parse(retry || "") - Date.now()) / 1000 || 30,
      ),
    ),
  );
}
