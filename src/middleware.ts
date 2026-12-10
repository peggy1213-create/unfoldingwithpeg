import { defineMiddleware } from "astro:middleware";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";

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
 * alone — Access is configured by hand in the dashboard (easy to get wrong,
 * see the trailing-slash note in cloudflare-access-paths), and this way the
 * page is never reachable un-gated even if that configuration is missing or
 * wrong. The two are complementary, not redundant: Access keeps the request
 * from reaching the Worker at all; this is what protects it if Access isn't
 * set up yet, or for Astro dev, where Access doesn't apply.
 *
 * HTTP Basic rather than a login form + session: there is one admin, not a
 * user base, and the browser's native prompt plus credential storage does
 * everything a hand-rolled session cookie would, with no code to get wrong.
 * The username is not checked — only the password, read from the
 * `ADMIN_PASSWORD` secret (`wrangler secret put ADMIN_PASSWORD` in
 * production, `ADMIN_PASSWORD=...` in `.dev.vars` locally). Unset, the gate
 * fails closed: every /admin request is refused rather than let through.
 */
const ADMIN_PATH_PREFIX = "/admin";

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function requireBasicAuth(): Response {
  return new Response("Authentication required.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Admin", charset="UTF-8"' },
  });
}

function checkAdminPassword(request: Request): Response | null {
  const password = (env as unknown as Record<string, unknown>).ADMIN_PASSWORD;
  if (typeof password !== "string" || password.length === 0) {
    console.error("[admin] ADMIN_PASSWORD is not configured — refusing all /admin requests.");
    return new Response("Admin password is not configured.", { status: 503 });
  }

  const header = request.headers.get("Authorization") ?? "";
  const match = /^Basic\s+(.+)$/i.exec(header);
  if (!match) return requireBasicAuth();

  let decoded: string;
  try {
    decoded = atob(match[1]);
  } catch {
    return requireBasicAuth();
  }
  // "username:password" — the username is not checked, so a colon in the
  // password itself (there is no rule against one) still splits correctly.
  const separator = decoded.indexOf(":");
  const supplied = separator === -1 ? decoded : decoded.slice(separator + 1);

  if (!timingSafeEqual(supplied, password)) return requireBasicAuth();

  return null;
}

export const onRequest = defineMiddleware((context, next) => {
  const url = context.url;

  if (url.hostname === `www.${CANONICAL_HOST}`) {
    url.hostname = CANONICAL_HOST;
    return context.redirect(url.toString(), 301);
  }

  if (url.pathname === ADMIN_PATH_PREFIX || url.pathname.startsWith(`${ADMIN_PATH_PREFIX}/`)) {
    const denied = checkAdminPassword(context.request);
    if (denied) return denied;
  }

  return next();
});
