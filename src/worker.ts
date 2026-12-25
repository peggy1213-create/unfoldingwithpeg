import { handle } from "@astrojs/cloudflare/handler";
import { runAdminEmailTick } from "./lib/admin/tick";
import { runNewsletterTick } from "./lib/newsletter/tick";
import { needsJsonRelabel } from "./lib/newsletter/sns";
import { isPayuniCallback } from "./lib/payuni/callback";

/**
 * Custom Cloudflare Worker entrypoint.
 *
 * The adapter's own entrypoint (`@astrojs/cloudflare/entrypoints/server`)
 * exports only `fetch`, so there is nowhere for a `scheduled` handler to live.
 * The `workerEntryPoint` adapter option that used to move it was removed in
 * @astrojs/cloudflare v13; the supported route now is to own the entrypoint and
 * point wrangler's `main` at it. The adapter's config merge is
 * `main: config.main ?? "@astrojs/cloudflare/entrypoints/server"`, so a `main`
 * in wrangler.jsonc wins.
 *
 * `fetch` is the adapter's handler, wrapped only by the narrow Content-Type
 * fix-up documented below; every other request reaches Astro untouched.
 */
/**
 * Hand the request to Astro, after one narrow fix-up.
 *
 * Astro enables `security.checkOrigin` by default for `output: "server"`, and
 * that check rejects any POST whose Content-Type is one a plain HTML form could
 * have produced — `text/plain` among them — unless an `Origin` header matches
 * the site. SNS posts its notifications as `text/plain; charset=UTF-8` and
 * sends no `Origin`, so every message was being refused with "Cross-site POST
 * form submissions are forbidden" BEFORE the route ran: the subscription could
 * never confirm, and no bounce or complaint could ever arrive.
 *
 * Rather than turn the check off site-wide — it still guards the signup and
 * preferences forms, which are cookie-less but worth protecting — the
 * Content-Type is relabelled for this one path. The body is unchanged, and the
 * route parses it as JSON either way. Nothing is weakened by doing so: this
 * endpoint's real defence is RSA signature verification against the SNS
 * signing certificate (see verifySnsSignature), which an origin header could
 * never provide, and it holds a session for nobody.
 */
async function fetchWithSnsFixup(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
) {
  const { pathname } = new URL(request.url);

  if (
    needsJsonRelabel(
      request.method,
      pathname,
      request.headers.get("content-type"),
    )
  ) {
    const headers = new Headers(request.headers);
    headers.set("content-type", "application/json");
    request = new Request(request, { headers });
  }

  // PAYUNi's payment notification and browser return are cross-site form posts
  // (no Origin from the server call, a payuni.com.tw Origin from the browser),
  // which Astro's checkOrigin refuses before the route runs. Relabel the
  // Content-Type for exactly these two paths. The routes parse the body
  // themselves and trust nothing in it until the HashInfo signature verifies.
  if (isPayuniCallback(request.method, pathname)) {
    const headers = new Headers(request.headers);
    headers.set("content-type", "application/octet-stream");
    request = new Request(request, { headers });
  }

  return handle(request, env, ctx);
}

/**
 * Password gate for the whole dev site. Active only where SITE_GATE is set
 * (env.staging in wrangler.jsonc), and fails closed until SITE_PASSWORD has been
 * set with `wrangler secret put SITE_PASSWORD --env staging`. The dev site has
 * none of the live site's Cloudflare Access rules, so without this its private
 * pages would be open to anyone.
 */
function gate(request: Request, password: unknown): Response | null {
  if (typeof password !== "string" || password.length === 0) {
    return new Response("Dev site password is not set.", { status: 503 });
  }
  const match = /^Basic\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (match) {
    try {
      const decoded = atob(match[1]);
      if (decoded.slice(decoded.indexOf(":") + 1) === password) return null;
    } catch {
      // Not valid base64: fall through to the challenge.
    }
  }
  return new Response("Authentication required.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Dev site", charset="UTF-8"' },
  });
}

async function fetchSite(request: Request, env: Env, ctx: ExecutionContext) {
  const vars = env as unknown as Record<string, unknown>;
  // Localhost is Astro's prerender server during the build, which renders pages
  // through this Worker. A request from the internet cannot carry that hostname.
  const { hostname } = new URL(request.url);
  if (!vars.SITE_GATE || hostname === "localhost" || hostname === "127.0.0.1") {
    return fetchWithSnsFixup(request, env, ctx);
  }

  // PAYUNi's server cannot send the dev site's Basic-auth password. The notify
  // route is safe to leave open: it acts only on a correctly signed body.
  const refused =
    new URL(request.url).pathname === "/api/pay/notify" ? null : gate(request, vars.SITE_PASSWORD);
  if (refused) return refused;

  let response: Response | undefined;
  if (request.method === "GET" || request.method === "HEAD") {
    const assets = vars.ASSETS as Fetcher | undefined;
    const asset = await assets?.fetch(request.clone());
    if (asset && asset.status !== 404) response = asset;
  }
  response ??= await fetchWithSnsFixup(request, env, ctx);

  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  /** The Astro app, reached through the fix-up above. */
  fetch: fetchSite,

  /**
   * Newsletter sender, fired by the cron trigger in wrangler.jsonc.
   *
   * The trigger is a plain per-minute ticker: WHEN a campaign goes out is
   * decided by `campaigns.scheduled_at` in D1, not by the cron expression, so
   * changing the send time is a database value rather than a deploy. Cron
   * expressions are UTC-only; Taiwan has no DST, so 11:00 Taipei is a stable
   * 03:00 UTC all year.
   *
   * The work is handed to `waitUntil` so the handler returns promptly while
   * the batch finishes, and a thrown error is caught here: an unhandled
   * rejection in a scheduled handler is reported as a failed cron run, and a
   * campaign mid-send would look like an outage rather than a retry.
   */
  async scheduled(
    _controller: ScheduledController,
    env: Record<string, unknown>,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      runNewsletterTick(env)
        .then((result) => {
          // Quiet on an idle tick — most of the 1,440 daily runs have nothing
          // to do, and logging each would bury the interesting ones.
          if (
            result.claimed ||
            result.sent ||
            result.failed ||
            result.skipped ||
            result.deferred
          ) {
            console.log(`[newsletter] tick ${JSON.stringify(result)}`);
          }
        })
        .catch((err) => {
          console.error("[newsletter] tick threw", err);
        }),
    );

    // Scheduled one-off emails from /admin/email. Independent of the
    // newsletter tick above — same cron trigger, different table, and a
    // failure in one must not stop the other.
    ctx.waitUntil(
      runAdminEmailTick(env)
        .then((result) => {
          if (result.claimed) {
            console.log(`[admin] tick ${JSON.stringify(result)}`);
          }
        })
        .catch((err) => {
          console.error("[admin] tick threw", err);
        }),
    );
  },
} satisfies ExportedHandler<Record<string, unknown>>;
