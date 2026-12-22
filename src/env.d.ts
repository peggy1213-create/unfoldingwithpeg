/// <reference types="astro/client" />

interface ImportMetaEnv {
  /**
   * Turnstile site key for the newsletter signup form, inlined at build
   * time. Public by design: it is rendered into the page, so it is a
   * repository *variable*, not a secret. The matching TURNSTILE_SECRET_KEY
   * is a Worker secret and never reaches the client.
   */
  readonly PUBLIC_TURNSTILE_SITE_KEY?: string;
  /** "1" turns the resources section on in a built site (the dev site). */
  readonly PUBLIC_RESOURCES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

type Runtime = import("@astrojs/cloudflare").Runtime<{
  // Job tracker (/tracker/).
  DB: D1Database;
  // Newsletter: subscribers, campaigns, deliveries, email_events.
  NEWSLETTER_DB: D1Database;
}>;

declare namespace App {
  interface Locals extends Runtime {}
}
