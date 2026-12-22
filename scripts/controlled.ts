import {
  weather,
  weatherCost,
  weatherFixture,
  weatherInput,
} from "../packages/shared/service.ts";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
} from "node:fs";
import { units } from "../packages/shared/core.ts";
if (existsSync(".env")) process.loadEnvFile();
process.umask(0o077);
mkdirSync(".local", { recursive: true });
const file = ".local/controlled.json",
  quota = ".local/quota.json";
const key = () => randomBytes(32).toString("hex");
if (!existsSync(file))
  writeFileSync(
    file,
    JSON.stringify(
      {
        service: key(),
        accounts: Array.from({ length: 2 }, () => ({
          id: key(),
          secret: key(),
          limit: "100000000",
          failure: 0,
        })),
      },
      null,
      2,
    ),
    { flag: "wx" },
  );
const used = existsSync(quota) ? JSON.parse(readFileSync(quota, "utf8")) : {};
const models = [
  ...(process.env.ENABLE_GENERIC_ADAPTERS === "true"
    ? [
        {
          model: weather,
          input_rate: "0",
          output_rate: "0",
          request_rate: weatherCost,
        },
      ]
    : []),
  { model: "demo-chat-v1", input_rate: "10000000", output_rate: "20000000" },
  { model: "demo-mini", input_rate: "5000000", output_rate: "10000000" },
  { model: "demo-free", input_rate: "0", output_rate: "0" },
];
createServer(async (req, res) => {
  const send = (code: number, data: any = {}) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 65536) return send(413);
    }
    const cfg = JSON.parse(readFileSync(file, "utf8"));
    const a = cfg.accounts.find(
      (a: any) => "Bearer " + a.secret === req.headers.authorization,
    );
    if (req.headers["x-service"] !== cfg.service || !a || a.revoked)
      return send(401);
    const left = BigInt(a.limit) - BigInt(used[a.id] || 0);
    if (req.method === "GET" && req.url === "/key")
      return send(200, { domain: a.id, remaining: String(left), models });
    if (
      process.env.ENABLE_GENERIC_ADAPTERS === "true" &&
      req.method === "GET" &&
      req.url?.startsWith("/weather?city=")
    ) {
      const city = weatherInput.shape.city.parse(
        new URL(req.url, "http://localhost").searchParams.get("city"),
      );
      if (BigInt(weatherCost) > left) return send(402);
      used[a.id] = String(BigInt(used[a.id] || 0) + BigInt(weatherCost));
      writeFileSync(quota + ".tmp", JSON.stringify(used));
      renameSync(quota + ".tmp", quota);
      return send(200, {
        service: weather,
        city,
        celsius: weatherFixture[city],
        units: 1,
      });
    }
    if (req.method !== "POST" || req.url !== "/chat/completions")
      return send(404);
    if (a.failure) return send(a.failure);
    const b = JSON.parse(raw),
      m = models.find((x) => x.model === b.model);
    if (!m || m.model === weather) return send(404);
    const input = Math.ceil(Buffer.byteLength(JSON.stringify(b.messages)) / 4),
      text = "Controlled sandbox response".slice(0, b.max_tokens * 4),
      output = Math.ceil(text.length / 4);
    const cost = units(m, input, output);
    if (cost > left) return send(402);
    used[a.id] = String(BigInt(used[a.id] || 0) + cost);
    writeFileSync(quota + ".tmp", JSON.stringify(used));
    renameSync(quota + ".tmp", quota);
    send(200, {
      model: m.model,
      choices: [
        {
          message: { role: "assistant", content: text },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: input, completion_tokens: output },
    });
  } catch {
    send(400);
  }
}).listen(4197, "127.0.0.1");
