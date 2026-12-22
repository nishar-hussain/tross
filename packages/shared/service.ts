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
