import { readFileSync, writeFileSync } from "node:fs";
const paths = {};
for (const row of readFileSync("IMPLEMENTATION_PLAN.md", "utf8").split("\n")) {
  const m = row.match(
    /^\| M[\d/M]+ \| `(GET|POST|PATCH|DELETE) ([^`]+)` \| (.*?) \| (.*?) \|/,
  );
  if (!m) continue;
  const [, method, raw, access, summary] = m;
  for (const address of raw.split(", ")) {
    const path = address.replace(":id", "{id}");
    const parameters = path.includes("{id}")
      ? [{ name: "id", in: "path", required: true, schema: { type: "string" } }]
      : [];
    if (method === "POST" && /bulk|completions/.test(path))
      parameters.push({
        in: "header",
        name: "Idempotency-Key",
        required: true,
        schema: { type: "string" },
      });
    const security = /Public|Ops/.test(access)
      ? []
      : path.startsWith("/v1/")
        ? [{ key: [] }]
        : [{ session: [] }];
    const op = {
      summary,
      description: access,
      parameters,
      security,
      responses: {
        200: { description: "Success" },
        default: { description: "Structured error" },
      },
    };
    if (method === "POST" || method === "PATCH")
      op.requestBody = {
        content: { "application/json": { schema: { type: "object" } } },
      };
    if (path.endsWith("/completions")) {
      op.responses[402] = {
        description:
          "Fixed-price challenge. Repeat identical request with PAYMENT-SIGNATURE and X-Quote-ID.",
      };
      for (const name of [
        "X-API-Payment-Mode",
        "X-Allocation-ID",
        "X-Route-Profile-ID",
        "X-Quote-ID",
        "PAYMENT-SIGNATURE",
      ])
        parameters.push({
          name,
          in: "header",
          required: name === "X-API-Payment-Mode",
          schema: { type: "string" },
        });
    }
    (paths[path] ??= {})[method.toLowerCase()] = op;
  }
}
writeFileSync(
  "docs/openapi.json",
  JSON.stringify(
    {
      openapi: "3.1.0",
      info: { title: "Orbit Exchange · PRD route inventory", version: "0.1.0" },
      paths,
      components: {
        securitySchemes: {
          session: { type: "apiKey", in: "cookie", name: "orbit" },
          key: { type: "http", scheme: "bearer" },
        },
      },
    },
    null,
    2,
  ),
);
