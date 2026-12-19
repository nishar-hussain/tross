import { defineConfig } from "prisma/config";
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile();
export default defineConfig({
  schema: "packages/database/schema.prisma",
  datasource: { url: process.env.DATABASE_URL },
});
