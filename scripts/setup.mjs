import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseEnv } from "node:util";
import { Keypair } from "@stellar/stellar-sdk";
const secret = () => randomBytes(32).toString("hex"),
  pw = secret();
const usdc = process.env.TROSS_PROFILE === "usdc";
if (usdc && !existsSync(".env.testnet"))
  throw Error(
    "Missing .env.testnet with deployed Testnet signers and contract",
  );
if (usdc && !existsSync(".env.usdc")) {
  const testnet = parseEnv(readFileSync(".env.testnet", "utf8"));
  for (const name of [
    "CAPACITY_ESCROW_CONTRACT_ID",
    "OPERATOR_SECRET",
    "TREASURY_SECRET",
    "FACILITATOR_SECRET",
    "AUTH_SECRET",
  ])
    if (!testnet[name]) throw Error("Missing " + name + " in .env.testnet");
  writeFileSync(
    ".env.usdc",
    [
      "PGPASSWORD=" + pw,
      "DATABASE_URL=postgres://postgres:" + pw + "@127.0.0.1:55440/tross",
      "VAULT_KEY=" + secret(),
      "FINGERPRINT_KEY=" + secret(),
      "LOCAL_DEMO=false",
      "WEB_ORIGIN=http://localhost:3000",
      "API_PORT=4000",
      "STELLAR_NETWORK=stellar:testnet",
      "X402_ENABLED=true",
      "ELEVENLABS_ENABLED=true",
      "X402_MAX_TRANSACTION_FEE_STROOPS=200000",
      ...(testnet.ADMIN_SECRET
        ? [
            "ADMIN_ADDRESS=" +
              Keypair.fromSecret(testnet.ADMIN_SECRET).publicKey(),
          ]
        : []),
      ...[
        "CAPACITY_ESCROW_CONTRACT_ID",
        "OPERATOR_SECRET",
        "TREASURY_SECRET",
        "FACILITATOR_SECRET",
        "AUTH_SECRET",
      ].map((name) => name + "=" + testnet[name]),
    ].join("\n") + "\n",
    { flag: "wx", mode: 0o600 },
  );
}
if (!usdc && !existsSync(".env"))
  writeFileSync(
    ".env",
    `PGPASSWORD=${pw}
DATABASE_URL=postgres://postgres:${pw}@127.0.0.1:55439/orbit
VAULT_KEY=${secret()}
LOCAL_DEMO=true
ELEVENLABS_ENABLED=true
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
    usdc ? "infra/docker-compose.usdc.yml" : "infra/docker-compose.yml",
    "up",
    "-d",
    "--wait",
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      ...parseEnv(readFileSync(usdc ? ".env.usdc" : ".env", "utf8")),
    },
  },
);
