import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import { env, db } from "../database/index.ts";
import { check, units } from "../shared/core.ts";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const master = Buffer.from(env.VAULT_KEY!, "hex");
function encrypt(key: Buffer, value: Buffer, aad: string) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad));
  return Buffer.concat([
    iv,
    c.update(value),
    c.final(),
    c.getAuthTag(),
  ]).toString("base64");
}
function decrypt(key: Buffer, text: string, aad: string) {
  const b = Buffer.from(text, "base64"),
    c = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
  c.setAAD(Buffer.from(aad));
  c.setAuthTag(b.subarray(-16));
  return Buffer.concat([c.update(b.subarray(12, -16)), c.final()]);
}
export function seal(s: string, id: string) {
  const key = randomBytes(32);
  try {
    return encrypt(master, key, id) + "." + encrypt(key, Buffer.from(s), id);
  } finally {
    key.fill(0);
  }
}
export function open(s: string, id: string) {
  const [a, b] = s.split("."),
    key = decrypt(master, a, id);
  try {
    return decrypt(key, b, id).toString();
  } finally {
    key.fill(0);
  }
}
export function estimate(messages: any[]) {
  const n = Buffer.byteLength(JSON.stringify(messages));
  check(n <= 16384, 422, "PROMPT_TOO_LARGE");
  return n + 64;
}
import { chatCall, fingerprint } from "./adapter.ts";
export function reveal(c: any) {
  const secret = open(
    c.secret,
    c.id + c.owner + c.provider + ":v" + c.revision,
  );
  check(
    fingerprint(c.provider + ":" + secret) === c.identity ||
      fingerprint(secret) === c.identity,
    503,
    "CREDENTIAL_UNAVAILABLE",
  );
  return secret;
}
export async function execute(o: any, messages: any[], max: number) {
  const c = await db.one(
    "select c.* from credentials c join supply_pools p on p.credential=c.id join providers pr on pr.id=c.provider and pr.enabled where p.id=$1 and c.status='VERIFIED' and c.revision=$2",
    o.pool,
    o.revision,
  );
  check(c, 503, "CREDENTIAL_UNAVAILABLE");
  const result = await chatCall(c.provider, reveal(c), o, messages, max);
  await db.rows(
    "update credentials set quota=greatest(0,quota-$2) where id=$1",
    c.id,
    result.actual,
  );
  return result;
}
