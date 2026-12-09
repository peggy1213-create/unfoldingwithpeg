import { drizzle } from "drizzle-orm/d1";
import { env } from "cloudflare:workers";
import * as schema from "./schema";
import * as newsletterSchema from "./newsletter-schema";

/**
 * Two D1 databases, two accessors. The job tracker and the newsletter used to
 * share one database; they no longer do, so that the public site's subscriber
 * list and the private tracker can be exported, restored or queried by hand
 * without either touching the other.
 *
 * Use the accessor that matches the tables you are querying — drizzle resolves
 * relations from the schema it was given, so passing newsletter tables to
 * getDb() (or tracker tables to getNewsletterDb()) will not type-check.
 */

/** The job tracker: jobs, events, contacts, job_contacts. Binding: `DB`. */
export function getDb(d1?: D1Database) {
  const binding = d1 ?? (env as any).DB;
  return drizzle(binding, { schema });
}

/**
 * The newsletter: subscribers, campaigns, deliveries, email_events.
 * Binding: `NEWSLETTER_DB`.
 */
export function getNewsletterDb(d1?: D1Database) {
  const binding = d1 ?? (env as any).NEWSLETTER_DB;
  return drizzle(binding, { schema: newsletterSchema });
}
