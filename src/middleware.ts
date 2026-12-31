import { defineMiddleware } from "astro:middleware";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";
import { adminGate } from "./lib/admingate";

// Canonical host redirect.
//
// The Worker is bound to both the apex (studiounfolding.cc) and www
// (www.studiounfolding.cc) custom domains, and both would otherwise serve the
// site independently. To avoid duplicate-content ambiguity we pick the apex as
// canonical and 301-redirect any www request to it, preserving the path and
// query string.
const CANONICAL_HOST = "studiounfolding.cc";

/**
 * Password gate for /admin, in code rather than left to Cloudflare Access
 * alone. Access is configured by hand in the dashboard (easy to get wrong,
 * see the trailing-slash note in cloudflare-access-paths), and this way the
 * page is never reachable un-gated even if that configuration is missing or
 * wrong. The two are complementary, not redundant: Access keeps the request
 * from reaching the Worker at all; this is what protects it if Access isn't
 * set up yet, or for Astro dev, where Access doesn't apply.
 *
 * A login form at /admin/login sets a signed cookie (see src/lib/admingate.ts,
 * the same mechanism as the dev site). Basic auth is still accepted for curl.
 * Only the password is checked, read from the `ADMIN_PASSWORD` secret
 * (`wrangler secret put ADMIN_PASSWORD` in production, `ADMIN_PASSWORD=...` in
 * `.dev.vars` locally). Unset, the gate fails closed: every /admin request is
 * refused rather than let through.
 */
const ADMIN_PATH_PREFIX = "/admin";

export const onRequest = defineMiddleware(async (context, next) => {
  const url = context.url;

  if (url.hostname === `www.${CANONICAL_HOST}`) {
    url.hostname = CANONICAL_HOST;
    return context.redirect(url.toString(), 301);
  }

  if (
    url.pathname === ADMIN_PATH_PREFIX ||
    url.pathname.startsWith(`${ADMIN_PATH_PREFIX}/`)
  ) {
    const denied = await adminGate(
      context.request,
      (env as unknown as Record<string, unknown>).ADMIN_PASSWORD,
    );
    if (denied) return denied;
  }

  return next();
});
