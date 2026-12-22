import { z } from "zod";
export const weather = "sandbox-weather-v1";
export const weatherPath = "/v1/services/" + weather + "/invoke";
export const weatherInput = z.strictObject({
  city: z.enum(["Mumbai", "Jakarta", "Kuala Lumpur"]),
});
export const weatherResult = z.strictObject({
  service: z.literal(weather),
  city: weatherInput.shape.city,
  celsius: z.number().min(-90).max(60),
  units: z.literal(1),
});
export const weatherCost = "10000";
export const weatherFixture = { Mumbai: 29, Jakarta: 30, "Kuala Lumpur": 28 };

// Fixed Multilingual v2 reference price of USD 0.08 per thousand characters.
export const speech = "elevenlabs/eleven_multilingual_v2";
export const speechPath = "/v1/audio/speech";
export const speechVoice = "JBFqnCBsd6RMkjVDRZzb";
export const speechRate = 800n;
export const characters = (text: string) => Array.from(text).length;
export const speechInput = z.strictObject({
  input: z
    .string()
    .min(1)
    .max(1000)
    .refine(
      (s) =>
        s.trim().length > 0 &&
        !/[\ud800-\udfff]/u.test(s) &&
        characters(s) <= 500 &&
        !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s),
    ),
});
