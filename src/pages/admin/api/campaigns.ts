import type { APIRoute } from "astro";
import { getNewsletterDb } from "../../../db";
import { campaigns } from "../../../db/newsletter-schema";
import { getCampaignEngagement } from "../../../lib/newsletter/queries";

// Reads D1 — must run server-side.
export const prerender = false;

/**
 * Authorization is NOT checked here, same as the other /admin/api routes:
 * this lives under /admin, gated at the edge by Cloudflare Access and,
 * independently, by the password check in src/middleware.ts.
 */

/** Campaigns with their live open/click/bounce/complaint counts, for /admin/campaigns. */
export const GET: APIRoute = async () => {
  const db = getNewsletterDb();

  const rows = await db
    .select({
      id: campaigns.id,
      translation_key: campaigns.translation_key,
      collection: campaigns.collection,
      subject_zh: campaigns.subject_zh,
      subject_en: campaigns.subject_en,
      status: campaigns.status,
      scheduled_at: campaigns.scheduled_at,
      sent_at: campaigns.sent_at,
    })
    .from(campaigns)
    .orderBy(campaigns.created_at);

  // One query per campaign rather than a single joined aggregate: the
  // campaign table is a handful of rows a year (see getCampaignSchedules),
  // so the simpler query is cheap and easier to follow than a GROUP BY
  // across both tables.
  const withStats = await Promise.all(
    rows.map(async (row) => ({
      ...row,
      engagement: await getCampaignEngagement(db, row.id),
    })),
  );

  withStats.reverse(); // newest first
  return json(200, withStats);
};

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
