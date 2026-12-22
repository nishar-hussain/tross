import { z } from "zod";
import { check } from "../shared/core.ts";
// A deliberately narrow JSON subset. No resolution, evaluation, or HTTP requests.
export function readSpecification(text: string) {
  check(Buffer.byteLength(text) <= 65536, 422, "SPEC_TOO_LARGE");
  let value: any;
  try {
    value = JSON.parse(text);
  } catch {
    check(false, 422, "INVALID_SPEC");
  }
  let nodes = 0;
  function visit(v: any, depth: number) {
    check(depth <= 15 && ++nodes <= 3000, 422, "SPEC_LIMIT");
    if (!v || typeof v !== "object") return;
    for (const [key, child] of Object.entries(v)) {
      check(
        !/^(?:\$|x-|__proto__$|constructor$|prototype$|callbacks$|webhooks$|links$|example|externalDocs$|requestBody$|scripts?$)/i.test(
          key,
        ),
        422,
        "UNSUPPORTED_SPEC",
      );
      visit(child, depth + 1);
    }
  }
  visit(value, 0);
  const root = z
    .object({
      openapi: z.string().regex(/^3\.[01]\.\d+$/),
      servers: z.array(z.object({ url: z.string().url() })).length(1),
      paths: z.record(z.string(), z.unknown()),
    })
    .parse(value);
  const url = new URL(root.servers[0].url);
  check(
    url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.origin === root.servers[0].url,
    422,
    "PROVIDER_ORIGIN_INVALID",
  );
  const paths = Object.entries(root.paths);
  check(paths.length > 0 && paths.length <= 20, 422, "SPEC_LIMIT");
  const operations = paths.map(([path, item]) => {
    check(/^\/[\w-]+(?:\/[\w-]+)*$/.test(path), 422, "INVALID_PATH");
    const { get } = z
      .strictObject({
        get: z.object({
          operationId: z.string().regex(/^[\w-]{1,80}$/),
          responses: z.object({
            "200": z.object({
              content: z.object({
                "application/json": z.object({
                  schema: z.object({ type: z.literal("object") }),
                }),
              }),
            }),
          }),
        }),
      })
      .parse(item);
    return { method: "GET", path, id: get.operationId };
  });
  check(
    new Set(operations.map((o) => o.id)).size === operations.length,
    422,
    "DUPLICATE_OPERATION",
  );
  return { origin: url.origin, operations };
}
