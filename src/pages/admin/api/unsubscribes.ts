import type { APIRoute } from "astro";
import { getNewsletterDb } from "../../../db";
import { getUnsubscribeFeedback } from "../../../lib/newsletter/queries";

// Reads D1 — must run server-side.
export const prerender = false;

/**
 * Authorization is NOT checked here, same as the other /admin/api routes:
 * this lives under /admin, gated at the edge by Cloudflare Access and,
 * independently, by the password check in src/middleware.ts.
 */

const LIMIT = 500;

/** Unsubscribes with their feedback, newest first, for /admin/unsubscribes. */
export const GET: APIRoute = async () => {
  const rows = await getUnsubscribeFeedback(getNewsletterDb(), LIMIT);
  return new Response(JSON.stringify(rows), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
