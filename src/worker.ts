import { handle } from "@astrojs/cloudflare/handler";
import { runNewsletterTick } from "./lib/newsletter/tick";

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
 * `fetch` is re-exported unchanged, so the site behaves exactly as before —
 * this file only widens the entrypoint.
 */
export default {
  /** The Astro app, untouched. */
  fetch: handle,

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
  },
} satisfies ExportedHandler<Record<string, unknown>>;
