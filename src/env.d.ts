/// <reference types="astro/client" />

type Runtime = import("@astrojs/cloudflare").Runtime<{
  // Job tracker (/tracker/).
  DB: D1Database;
  // Newsletter: subscribers, campaigns, deliveries, email_events.
  NEWSLETTER_DB: D1Database;
}>;

declare namespace App {
  interface Locals extends Runtime {}
}
