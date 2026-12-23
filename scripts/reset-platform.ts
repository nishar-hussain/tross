import { db, demo, guard, pool } from "../packages/database/index.ts";
import { rmSync } from "node:fs";

if (process.env.TROSS_RESET_CONFIRM !== "DELETE_ALL_PLATFORM_RECORDS")
  throw Error("Set TROSS_RESET_CONFIRM=DELETE_ALL_PLATFORM_RECORDS to reset");

const profile = process.env.TROSS_PROFILE === "usdc" ? "usdc" : "local";
if (profile === "usdc" && demo) throw Error("USDC profile is not active");
if (profile === "local" && !demo) throw Error("Local profile is not active");

try {
  await guard();
  const pending = await db.one(
    "select count(*)::int n from quotes where state not in ('COMMITTED','EXPIRED')",
  );
  if (pending.n) throw Error("Resolve pending quotes before resetting data");
  const jobs = await db.one(
    "select count(*)::int n from outbox_jobs where state not in ('CONFIRMED','FAILED','CANCELLED')",
  );
  if (jobs.n) throw Error("Resolve pending payment jobs before resetting data");
  const tables = await db.rows(
    "select tablename from pg_tables where schemaname='public' and tablename not in ('deployment','controls') order by tablename",
  );
  if (tables.length < 30) throw Error("Unexpected database schema");
  const names = tables.map(
    ({ tablename }: { tablename: string }) =>
      '"' + tablename.replaceAll('"', '""') + '"',
  );
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("truncate table " + names.join(",") + " restart identity cascade");
    await client.query("update controls set paused=false");
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
  console.log(`Cleared ${tables.length} ${profile} profile tables`);
  for (const file of
    profile === "local"
      ? [".local/controlled.json", ".local/quota.json"]
      : [".local/usdc-buyer-credentials.json"])
    rmSync(file, { force: true });
  console.log("Run pnpm db:migrate to restore the built-in provider catalog");
} finally {
  await pool.end();
}
