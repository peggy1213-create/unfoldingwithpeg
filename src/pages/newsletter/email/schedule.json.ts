import type { APIRoute } from "astro";
import { getNewsletterSchedule } from "../../../utils/newsletter";

/**
 * The build-time send schedule: /newsletter/email/schedule.json
 *
 * Every issue whose frontmatter carries a `newsletterSendAt`, keyed on the
 * translation pair. The Worker's cron tick fetches this once a minute through
 * the ASSETS binding and reconciles it into `campaigns` — creating a row for a
 * newly scheduled issue, moving one whose time changed, and cancelling one
 * whose field was removed. See reconcileSchedule() in
 * src/lib/newsletter/tick.ts.
 *
 * Why a build artefact rather than a database write at publish time: it makes
 * the content files the single source of truth. There is no second place to
 * update, no key to retype into a SQL statement, and no way for the schedule
 * to describe an issue the build has not published — because this file is
 * produced by the same build that produces the issue's page and email body.
 *
 * Public, like the email bodies beside it, and for the same reason: it holds
 * nothing but what is already on the site, plus the time an issue is due to
 * go out. No subscriber data, no tokens, no counts. Excluded from the
 * sitemap and not linked from anywhere.
 *
 * A missing or unparseable response is NOT treated as "cancel everything" by
 * the tick — see the fetch-failure handling there. This file disappearing can
 * only ever mean a build problem, and the safe reading of a build problem is
 * to change nothing.
 */
export const prerender = true;

export const GET: APIRoute = async () => {
  const issues = await getNewsletterSchedule();

  return new Response(
    JSON.stringify({
      // Bumped if the shape ever changes, so an old Worker reading a new
      // manifest (or the reverse, across a deploy) can refuse rather than
      // misread it.
      version: 1,
      generatedAt: new Date().toISOString(),
      issues,
    }),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        // Short: the tick reads it every minute, and a schedule change should
        // take effect on the build that carries it, not a cache lifetime
        // later.
        "Cache-Control": "public, max-age=60",
      },
    },
  );
};
