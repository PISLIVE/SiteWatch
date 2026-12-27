import "dotenv/config";

import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/lib/db/schema/*.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    // Migrations must run as the owner role so they can create tables and
    // policies. The application itself connects as the restricted role.
    url: process.env.DATABASE_ADMIN_URL ?? "",
  },
  strict: true,
  verbose: true,
});
