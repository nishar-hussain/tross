import { execFileSync } from "node:child_process";

// Runs the whole backend in one Node process so it fits a small hosted instance.
execFileSync(
  process.execPath,
  ["--import", "tsx", "packages/database/migrate.ts"],
  { stdio: "inherit" },
);

await import("../apps/api/main.ts");

// During a redeploy the previous instance may still hold the worker lock.
process.argv.push("--wait-for-lock");
import("../apps/worker/main.ts").catch((error) => {
  console.error("Worker failed", error instanceof Error ? error.message : "");
  process.exit(1);
});
