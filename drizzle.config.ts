import { defineConfig } from "drizzle-kit";

/**
 * Job tracker only — the `DB` binding, job-tracker-db.
 *
 * The newsletter has its own database and its own config; see
 * drizzle.newsletter.config.ts. Generate with `npm run db:generate`.
 */
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./migrations/tracker",
});
