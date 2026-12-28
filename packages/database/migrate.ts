import { readFileSync } from "node:fs";
import { pool, demo, env, guard } from "./index.ts";
await pool.query(
  // Serialize concurrent migrations, such as overlapping hosted deploys.
  "begin;select pg_advisory_xact_lock(170343);" +
    readFileSync(new URL("./schema.sql", import.meta.url), "utf8") +
    readFileSync(
      new URL(
        "./migrations/20261220_verification/migration.sql",
        import.meta.url,
      ),
      "utf8",
    ) +
    readFileSync(
      new URL("./migrations/20261222_trust/migration.sql", import.meta.url),
      "utf8",
    ) +
    readFileSync(
      new URL("./migrations/20261221_listings/migration.sql", import.meta.url),
      "utf8",
    ) +
    readFileSync(
      new URL(
        "./migrations/20261223_elevenlabs/migration.sql",
        import.meta.url,
      ),
      "utf8",
    ) +
    ";commit",
);
await pool.query(
  "insert into deployment(mode) values($1) on conflict do nothing",
  [demo ? "LOCAL" : "stellar:testnet:" + env.CAPACITY_ESCROW_CONTRACT_ID],
);
await guard();
await pool.end();
