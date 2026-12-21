import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

const require = createRequire(import.meta.url);
const children = new Set<ChildProcess>();
let stopping = false;
let lock: pg.Client | undefined;

// Signal only the groups created by this launcher, including Next's server child.
function signal(child: ChildProcess, sig: NodeJS.Signals) {
  if (!child.pid) return;
  try {
    if (process.platform === "win32") child.kill(sig);
    else process.kill(-child.pid, sig);
  } catch (error: any) {
    if (error.code !== "ESRCH") console.error(error.message);
  }
}

async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  const running = [...children];
  const exits = running.map(
    (child) =>
      new Promise<void>((resolve) => child.once("exit", () => resolve())),
  );
  for (const child of running) signal(child, "SIGTERM");
  await Promise.race([Promise.all(exits), delay(5000)]);
  for (const child of children) signal(child, "SIGKILL");
  await lock?.end().catch(() => {});
  process.exit(code);
}

process.on("SIGINT", () => void stop(0));
process.on("SIGTERM", () => void stop(0));

function launch(args: string[], service = false) {
  if (stopping) throw new Error("Shutdown in progress");
  const child = spawn(process.execPath, args, {
    detached: process.platform !== "win32",
    stdio: "inherit",
  });
  children.add(child);
  return new Promise<void>((resolve, reject) => {
    child.once("error", (error) => {
      children.delete(child);
      reject(error);
    });
    child.once("exit", (code, sig) => {
      children.delete(child);
      if (stopping || (!service && code === 0)) resolve();
      else
        reject(new Error(args.join(" ") + " exited (" + (sig ?? code) + ")"));
    });
  });
}

function failed(error: Error) {
  if (!stopping) console.error(error.message);
  void stop(1);
}

async function main() {
  const usdc = process.env.TROSS_PROFILE === "usdc";
  if (usdc) {
    const occupied = await fetch("http://127.0.0.1:4000/health/ready", {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (occupied)
      throw Error("Stop the running Tross dev server before starting the USDC demo");
  }
  await launch(["scripts/setup.mjs"]);
  const config = parseEnv(readFileSync(usdc ? ".env.usdc" : ".env", "utf8"));
  if (usdc) Object.assign(process.env, config);
  lock = new pg.Client({
    connectionString: process.env.DATABASE_URL || config.DATABASE_URL,
  });
  lock.on("error", failed);
  await lock.connect();
  // Separate from the worker lock. A second invocation never seeds or starts services.
  const { rows } = await lock.query(
    "select pg_try_advisory_lock(170342) as acquired",
  );
  if (!rows[0].acquired) {
    console.log(
      "Tross dev is already running or starting at http://localhost:3000",
    );
    await lock.end();
    return;
  }
  await launch(["--import", "tsx", "packages/database/migrate.ts"]);
  void launch(["--import", "tsx", "scripts/controlled.ts"], true).catch(failed);
  void launch(["--import", "tsx", "apps/api/main.ts"], true).catch(failed);
  void launch(
    ["--import", "tsx", "apps/worker/main.ts", "--standby"],
    true,
  ).catch(failed);
  for (let i = 0; i < 60 && !stopping; i++) {
    const r = await fetch("http://127.0.0.1:4000/health/ready", {
      signal: AbortSignal.timeout(usdc ? 10000 : 1000),
    }).catch(() => null);
    if (r?.ok) {
      void launch(
        [
          require.resolve("next/dist/bin/next"),
          "dev",
          "apps/web",
          "--webpack",
          "-H",
          "127.0.0.1",
          "-p",
          "3000",
        ],
        true,
      ).catch(failed);
      return;
    }
    await delay(500);
  }
  throw new Error("Tross API did not become ready. Skipping web startup.");
}
await main().catch(failed);
