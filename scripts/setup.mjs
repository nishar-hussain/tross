import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const secret = () => randomBytes(32).toString("hex"),
  pw = secret();
if (!existsSync(".env"))
  writeFileSync(
    ".env",
    `PGPASSWORD=${pw}
DATABASE_URL=postgres://postgres:${pw}@127.0.0.1:55439/orbit
VAULT_KEY=${secret()}
LOCAL_DEMO=false
WEB_ORIGIN=http://localhost:3000
`,
    { flag: "wx", mode: 0o600 },
  );
execFileSync(
  "docker",
  [
    "compose",
    "--env-file",
    ".env",
    "-f",
    "infra/docker-compose.yml",
    "up",
    "-d",
    "--wait",
  ],
  { stdio: "inherit" },
);
