import {
  speech,
  speechInput,
  speechRate,
  characters,
  weather,
  weatherCost,
  weatherInput,
  weatherResult,
  weatherFixture,
} from "../shared/service.ts";
import {
  creditSummary,
  subscriptionQuota,
  speechCatalog,
  synthesisPath,
  validSpeechAudio,
} from "./elevenlabs.ts";
import https from "node:https";
import { resolve4 } from "node:dns/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { env, demo } from "../database/index.ts";
import { check, Fault, units } from "../shared/core.ts";
export const sandbox = "controlled-demo";
export const enabled = (p: string) =>
  (p === sandbox && env.SANDBOX_ENABLED !== "false") ||
  (p === "elevenlabs" &&
    env.ELEVENLABS_ENABLED === "true" &&
    (env.WEB_ORIGIN?.startsWith("https://") ||
      (env.NODE_ENV !== "production" &&
        /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(
          env.WEB_ORIGIN || "",
        )))) ||
  (p === "openrouter" &&
    env.OPENROUTER_ENABLED === "true" &&
    env.WEB_ORIGIN?.startsWith("https://"));
export function fingerprint(raw: string) {
  const key = env.FINGERPRINT_KEY || (demo ? env.VAULT_KEY : undefined);
  check(key && /^[a-f0-9]{64}$/.test(key), 503, "FINGERPRINT_KEY_REQUIRED");
  return createHmac("sha256", Buffer.from(key, "hex"))
    .update("credential:" + raw)
    .digest("hex");
}
export function decimal(raw: string, scale: number, round = false) {
  const m = /^(\d+)(?:\.(\d+))?(?:e-(\d+))?$/i.exec(raw);
  check(
    m && raw.length < 64 && Number(m[3] || 0) < 50,
    422,
    "MODEL_PRICE_UNKNOWN",
  );
  const v = BigInt(m[1] + (m[2] || "")) * 10n ** BigInt(scale),
    d = 10n ** BigInt((m[2]?.length || 0) + Number(m[3] || 0));
  return String((v + (round ? d - 1n : 0n)) / d);
}
export class Upstream extends Fault {
  constructor(
    public code: string,
    public uncertain = false,
    public wait = 30,
  ) {
    super(503, code);
  }
}
export function failure(code: number, retry?: string) {
  const reason: Record<number, string> = {
    401: "AUTH_INVALID",
    402: "QUOTA_EXHAUSTED",
    403: "ACCESS_DENIED",
    404: "MODEL_UNAVAILABLE",
    429: "RATE_LIMITED",
    400: "BUYER_INPUT",
    422: "BUYER_INPUT",
  };
  return new Upstream(
    reason[code] || "TRANSIENT",
    code >= 500,
    Math.max(
      1,
      Math.ceil(
        Number(retry) || (Date.parse(retry || "") - Date.now()) / 1000 || 30,
      ),
    ),
  );
}
async function callOnce(
  p: string,
  key: string,
  path:
    | "/user/subscription"
    | typeof synthesisPath
    | "/key"
    | "/models"
    | "/chat/completions"
    | `/weather?city=${string}`,
  body?: unknown,
): Promise<any> {
  const audio = p === "elevenlabs";
  check(
    audio
      ? ["/models", "/user/subscription", synthesisPath].includes(path)
      : path !== synthesisPath && path !== "/user/subscription",
    403,
    "EGRESS_DENIED",
  );
  check(!path.startsWith("/weather") || p === sandbox, 403, "EGRESS_DENIED");
  check(enabled(p), 403, "PROVIDER_DISABLED");
  const authorization = "Bearer " + key,
    signal = AbortSignal.timeout(15000);
  try {
    if (p === sandbox) {
      const service = JSON.parse(
        readFileSync(".local/controlled.json", "utf8"),
      ).service;
      const r = await fetch("http://127.0.0.1:4197" + path, {
        method: body ? "POST" : "GET",
        headers: { authorization, "x-service": service },
        redirect: "error",
        signal,
        body: JSON.stringify(body),
      });
      if (!r.ok) throw failure(r.status);
      return await r.json();
    }
    const host = audio ? "api.elevenlabs.io" : "openrouter.ai";
    const [ip] = await resolve4(host);
    check(
      ip &&
        !/^(0|10|127|22[4-9]|23\d|24\d|25\d)\.|^(169\.254|172\.(1[6-9]|2\d|3[01])|192\.(0|168)|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|198\.(18|19))\./.test(
          ip,
        ),
      503,
      "EGRESS_DENIED",
    );
    return await new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: ip,
          servername: host,
          agent: false,
          path: (audio ? "/v1" : "/api/v1") + path,
          method: body ? "POST" : "GET",
          headers: {
            host,
            ...(audio
              ? {
                  "xi-api-key": key,
                  accept: body ? "audio/mpeg" : "application/json",
                }
              : { authorization }),
            "content-type": "application/json",
          },
          signal,
        },
        (res) => {
          if (
            audio &&
            !body &&
            (res.statusCode === 401 || res.statusCode === 403)
          ) {
            // Only read a bounded error code. Never forward upstream messages or key material.
            let raw = "";
            res.setEncoding("utf8");
            res.on("error", reject);
            res.on("data", (chunk: string) => {
              if (raw.length + chunk.length > 8192) res.destroy(Error());
              else raw += chunk;
            });
            res.on("end", () => {
              let status = "";
              try {
                const detail = JSON.parse(raw)?.detail;
                status = detail?.status || detail?.code;
              } catch {}
              if (
                status === "missing_permissions" ||
                status === "missing_permission"
              ) {
                reject(
                  new Fault(
                    422,
                    path === "/models"
                      ? "ELEVENLABS_MODELS_READ_REQUIRED"
                      : "ELEVENLABS_USER_READ_REQUIRED",
                  ),
                );
              } else
                reject(
                  new Fault(
                    422,
                    status === "invalid_api_key"
                      ? "AUTH_INVALID"
                      : "ACCESS_DENIED",
                  ),
                );
            });
            return;
          }
          if (res.statusCode !== 200) {
            res.destroy();
            reject(failure(res.statusCode || 500, res.headers["retry-after"]));
            return;
          }
          if (audio && body) {
            const chunks: Buffer[] = [];
            let length = 0;
            res.on("error", reject);
            res.on("data", (chunk: Buffer) => {
              length += chunk.length;
              if (length > 2_000_000)
                res.destroy(new Upstream("INTEGRITY_FAILURE", true));
              else chunks.push(chunk);
            });
            res.on("end", () => {
              const bytes = Buffer.concat(chunks);
              if (
                !/^audio\/(mpeg|mp3)(;|$)/i.test(
                  res.headers["content-type"] || "",
                ) ||
                !validSpeechAudio(bytes)
              )
                return reject(new Upstream("INTEGRITY_FAILURE", true));
              resolve(bytes.toString("base64"));
            });
            return;
          }
          let raw = "";
          res.setEncoding("utf8");
          res.on("error", reject);
          res.on("data", (s) => {
            raw += s;
            if (
              Buffer.byteLength(raw) >
              (path === "/models" ? 8e6 : path === "/key" ? 65536 : 262144)
            )
              res.destroy(Error());
          });
          res.on("end", () => {
            try {
              resolve(JSON.parse(raw));
            } catch {
              reject(new Upstream("INTEGRITY_FAILURE", !!body));
            }
          });
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify(body));
    });
  } catch (e) {
    if (e instanceof Fault) throw e;
    throw new Upstream(body ? "EXECUTION_UNKNOWN" : "TRANSIENT", !!body);
  }
}
export async function retryMetadata<T>(
  operation: () => Promise<T>,
  readOnly: boolean,
): Promise<T> {
  // Metadata reads cannot consume provider credits, so a short retry can
  // recover from a dropped connection or temporary upstream 5xx response.
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (
        !readOnly ||
        !(error instanceof Upstream) ||
        error.code !== "TRANSIENT" ||
        attempt === 2
      )
        throw error;
      await sleep(250 * 2 ** attempt);
    }
  }
}
async function call(...args: Parameters<typeof callOnce>) {
  return retryMetadata(() => callOnce(...args), args[3] === undefined);
}
export type Descriptor = {
  model: string;
  input_rate: string;
  output_rate: string;
  request_rate?: string;
};
export async function readSpeechCredits(key: string) {
  return creditSummary(await call("elevenlabs", key, "/user/subscription"));
}
export async function inspect(p: string, key: string) {
  if (p === "elevenlabs") {
    const subscription = await call(p, key, "/user/subscription");
    check(subscriptionQuota(subscription) > 0, 422, "QUOTA_EXHAUSTED");
    return speechCatalog(subscription, await call(p, key, "/models"));
  }
  const info = await call(p, key, "/key");
  if (p === sandbox)
    return {
      domain: fingerprint(info.domain),
      remaining: String(info.remaining),
      models: info.models as Descriptor[],
      balance: String(info.remaining),
    };
  check(
    info.data &&
      info.data.limit_remaining != null &&
      info.data.is_management_key === false &&
      info.data.is_provisioning_key !== true &&
      info.data.is_free_tier === false,
    422,
    "RESTRICTED_PAID_KEY_REQUIRED",
  );
  const allowance = decimal(String(info.data.limit_remaining), 7);
  const effective = decimal(
    String(
      info.data.effective_budget?.remaining_usd ?? info.data.limit_remaining,
    ),
    7,
  );
  const remaining =
    BigInt(allowance) < BigInt(effective) ? allowance : effective;
  const models: Descriptor[] = [];
  for (const m of (await call(p, key, "/models")).data) {
    if (
      !m.id?.includes("/") ||
      m.id.includes(":") ||
      m.id.startsWith("openrouter/") ||
      !m.architecture?.output_modalities?.includes("text") ||
      !m.architecture.input_modalities?.includes("text") ||
      !m.pricing
    )
      continue;
    if (
      ["request", "internal_reasoning", "web_search"].some(
        (k) => Number(m.pricing[k] || 0) > 0,
      )
    )
      continue;
    try {
      models.push({
        model: m.id,
        input_rate: decimal(m.pricing.prompt, 13, true),
        output_rate: decimal(m.pricing.completion, 13, true),
      });
    } catch {}
  }
  return {
    domain: info.data.organization_id
      ? fingerprint("org:" + info.data.organization_id)
      : null,
    remaining,
    models,
    balance: null,
  };
}
export function paid(models: Descriptor[], model: string) {
  const m = models.find((m) => m.model === model);
  check(m, 422, "MODEL_NOT_AVAILABLE");
  if (model === speech) {
    check(
      m.input_rate === String(speechRate * 1000000n) && m.output_rate === "0",
      422,
      "MODEL_PRICE_UNKNOWN",
    );
    return m;
  }
  if (model === weather) {
    check(
      env.ENABLE_GENERIC_ADAPTERS === "true" && m.request_rate === weatherCost,
      422,
      "UNKNOWN_PRICE",
    );
    return m;
  }
  check(
    BigInt(m.input_rate) > 0n && BigInt(m.output_rate) > 0n,
    422,
    "FREE_MODEL_INELIGIBLE",
  );
  return m;
}
export async function chatCall(
  p: string,
  key: string,
  m: Descriptor,
  messages: any[],
  max: number,
) {
  if (p === "elevenlabs" || m.model === speech) {
    check(p === "elevenlabs" && m.model === speech, 422, "INVALID_OPERATION");
    const { input: text } = speechInput.parse({ input: messages[0].content });
    const input = characters(text);
    const audio = await call(p, key, synthesisPath, {
      text,
      model_id: "eleven_multilingual_v2",
    });
    return {
      text: audio,
      input,
      output: 0,
      actual: String(units(m, input, 0)),
      finish: "stop",
    };
  }
  if (m.model === weather) {
    check(
      p === sandbox && env.ENABLE_GENERIC_ADAPTERS === "true",
      403,
      "PROVIDER_DISABLED",
    );
    const city = weatherInput.shape.city.parse(messages[0].content);
    const response = weatherResult.safeParse(
      await call(p, key, `/weather?city=${encodeURIComponent(city)}`),
    );
    if (
      !response.success ||
      response.data.city !== city ||
      response.data.celsius !== weatherFixture[city]
    )
      throw new Upstream("INTEGRITY_FAILURE", true);
    return {
      text: JSON.stringify(response.data),
      input: 0,
      output: 0,
      actual: weatherCost,
      finish: "stop",
    };
  }
  const r = await call(p, key, "/chat/completions", {
    model: m.model,
    messages,
    max_tokens: max,
    stream: false,
    ...(p === sandbox
      ? {}
      : { provider: { allow_fallbacks: false, require_parameters: true } }),
  });
  const c = r?.choices?.[0],
    text = c?.message?.content,
    input = r?.usage?.prompt_tokens,
    output = r?.usage?.completion_tokens;
  if (r?.error) throw failure(Number(r.error.code) || 500);
  if (
    r?.model !== m.model ||
    typeof text !== "string" ||
    !text.trim() ||
    c.message.role !== "assistant" ||
    !["stop", "length"].includes(c.finish_reason) ||
    !Number.isSafeInteger(input) ||
    input <= 0 ||
    !Number.isSafeInteger(output) ||
    output <= 0 ||
    output > max ||
    input > Buffer.byteLength(JSON.stringify(messages)) + 64
  )
    throw new Upstream("INTEGRITY_FAILURE", true);
  return {
    input,
    output,
    text,
    actual: String(units(m, input, output)),
    finish: c.finish_reason,
  };
}
