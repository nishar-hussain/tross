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
