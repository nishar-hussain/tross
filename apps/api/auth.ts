import {
  WebAuth,
  Keypair,
  Transaction,
  Networks,
  StrKey,
} from "@stellar/stellar-sdk";
import { randomBytes } from "node:crypto";
import { db, demo, env } from "../../packages/database/index.ts";
import { hash } from "../../packages/providers/index.ts";
import { check } from "../../packages/shared/core.ts";
import type { Request, Response } from "express";
const signer = demo ? Keypair.random() : Keypair.fromSecret(env.AUTH_SECRET!);
const configured = new URL(env.WEB_ORIGIN!);
const allowedOrigins = new Set([configured.origin]);
// Both dev launchers bind Next to loopback. Keep each challenge bound to
// the actual browser hostname and restrict the alias to the configured port.
if (
  (demo || (env.TROSS_PROFILE === "usdc" && env.NODE_ENV !== "production")) &&
  ["localhost", "127.0.0.1"].includes(configured.hostname)
) {
  const alias = new URL(configured.origin);
  alias.hostname =
    configured.hostname === "localhost" ? "127.0.0.1" : "localhost";
  allowedOrigins.add(alias.origin);
}
export function validateOrigin(req: Request) {
  const origin = req.headers.origin;
  if (origin !== undefined)
    check(allowedOrigins.has(origin), 403, "ORIGIN_NOT_ALLOWED");
  return origin;
}
export const sessionHash = (req: Request) =>
  hash(req.headers.cookie?.match(/(?:^|; *)orbit=([a-f0-9]+)/)?.[1] || "");
export async function session(req: Request) {
  const u = await db.one(
    "select u.* from sessions s join users u on u.id=s.owner where s.hash=$1 and expires>now()",
    sessionHash(req),
  );
  check(u && StrKey.isValidEd25519PublicKey(u.wallet), 401, "LOGIN_REQUIRED");
  return {
    ...u,
    admin: u.wallet === env.ADMIN_ADDRESS,
    reviewer: u.wallet === env.REVIEWER_ADDRESS,
  };
}
export async function login(res: Response, wallet: string) {
  check(StrKey.isValidEd25519PublicKey(wallet), 401, "INVALID_WALLET");
  const u = await db.one(
    "insert into users(wallet) values($1) on conflict(wallet) do update set wallet=excluded.wallet returning id,wallet",
    wallet,
  );
  const secret = randomBytes(32).toString("hex");
  await db.rows(
    "insert into sessions values($1,$2,now()+interval '1 hour')",
    hash(secret),
    u.id,
  );
  res.cookie("orbit", secret, {
    sameSite: "strict",
    secure: configured.protocol === "https:",
    httpOnly: true,
    maxAge: 3600000,
  });
  return u;
}
export async function auth(path: string, req: Request, res: Response) {
  const user = path.startsWith("/auth/") ? null : await session(req);
  const domain = new URL(validateOrigin(req) ?? configured.origin).hostname;
  const scope = path.split("/")[1] + (user?.id || "");
  const wallet = req.body.wallet;
  check(StrKey.isValidEd25519PublicKey(wallet), 422, "INVALID_WALLET");
  if (path.endsWith("challenge")) {
    const xdr = WebAuth.buildChallengeTx(
      signer,
      wallet,
      domain,
      180,
      Networks.TESTNET,
      domain,
    );
    await db.rows(
      "insert into auth_challenges values($1,$2,$3,now()+interval '3 minutes')",
      Buffer.from(new Transaction(xdr, Networks.TESTNET).hash()).toString(
        "hex",
      ),
      wallet,
      scope,
    );
    return { xdr };
  }
  const signed = req.body.xdr;
  check(
    WebAuth.verifyChallengeTxSigners(
      signed,
      signer.publicKey(),
      Networks.TESTNET,
      [wallet],
      domain,
      domain,
    ).includes(wallet),
    401,
    "WALLET_SIGNATURE_MISMATCH",
  );
  check(
    await db.one(
      "delete from auth_challenges where hash=$1 and wallet=$2 and purpose=$3 and expires>now() returning hash",
      Buffer.from(new Transaction(signed, Networks.TESTNET).hash()).toString(
        "hex",
      ),
      wallet,
      scope,
    ),
    401,
    "CHALLENGE_EXPIRED_OR_USED",
  );
  if (!user) return login(res, wallet);
  if (path.startsWith("/payout-wallet/"))
    await db.rows("update users set payout=$2 where id=$1", user.id, wallet);
  else
    await db.rows(
      "insert into payment_wallets values($1,$2) on conflict do nothing",
      user.id,
      wallet,
    );
  return { wallet };
}
