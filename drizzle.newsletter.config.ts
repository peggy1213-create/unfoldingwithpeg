import { defineConfig } from "drizzle-kit";

/**
 * Newsletter only — the `NEWSLETTER_DB` binding.
 *
 * A separate database from the job tracker's, so the subscriber list can be
 * exported, restored or queried by hand on its own. Generate with
 * `npm run db:generate:newsletter`.
 */
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/newsletter-schema.ts",
  out: "./migrations/newsletter",
});
