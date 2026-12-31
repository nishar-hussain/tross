import { readFileSync } from "node:fs";

const inventory = JSON.parse(readFileSync("docs/openapi.json", "utf8"));
if (inventory.openapi !== "3.1.0" || !inventory.paths)
  throw new Error("docs/openapi.json is not a valid route inventory");

console.log(
  `Route inventory: ${Object.keys(inventory.paths).length} paths in docs/openapi.json`,
);
