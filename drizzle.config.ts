import { config as loadEnv } from "dotenv";
import { defineConfig } from "drizzle-kit";

// Load `.env.local` exclusively (Next.js local convention) — never reads legacy `.env`.
loadEnv({ path: ".env.local" });

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_ADMIN_URL ||
      process.env.DIRECT_URL ||
      process.env.DATABASE_URL ||
      "",
  },
  strict: true,
  verbose: true,
});
