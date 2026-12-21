import pg from "pg";
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile();
import { readFileSync } from "node:fs";
for (const name of [
  "VAULT_KEY",
  "FINGERPRINT_KEY",
  "FACILITATOR_SECRET",
  "TREASURY_SECRET",
  "OPERATOR_SECRET",
  "AUTH_SECRET",
]) {
  const ref = process.env[name + "_REF"];
  if (ref) process.env[name] = readFileSync(ref, "utf8").trim();
}
export const env = process.env,
  demo = env.LOCAL_DEMO === "true";
if (
  !env.DATABASE_URL ||
  !env.VAULT_KEY?.match(/^[a-f0-9]{64}$/) ||
  (demo &&
    (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(env.WEB_ORIGIN || "") ||
      env.NODE_ENV === "production")) ||
  (!demo &&
    !/^https:\/\//.test(env.WEB_ORIGIN || "") &&
    !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(env.WEB_ORIGIN || "")) ||
  (env.STELLAR_NETWORK && env.STELLAR_NETWORK !== "stellar:testnet")
)
  throw Error("Invalid environment");
export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  options: "-c timezone=UTC",
});
export class DB {
  constructor(private client: pg.PoolClient | pg.Pool = pool) {}
  async rows(sql: string, ...args: unknown[]) {
    return (await this.client.query(sql, args)).rows;
  }
  async one(sql: string, ...args: unknown[]) {
    return (await this.rows(sql, ...args))[0];
  }
}
export const db = new DB();
export async function transaction<T>(f: (d: DB) => Promise<T>) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    const v = await f(new DB(c));
    await c.query("commit");
    return v;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
export async function guard() {
  const mode = demo
    ? "LOCAL"
    : "stellar:testnet:" + env.CAPACITY_ESCROW_CONTRACT_ID;
  const row = await db.one("select mode from deployment");
  if (row?.mode !== mode)
    throw Error(
      "Use a separate migrated database for each network and contract",
    );
}
