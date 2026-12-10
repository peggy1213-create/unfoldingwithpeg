import type { APIRoute } from "astro";
import { getNewsletterDb } from "../../../../db";
import { cancelScheduledAdminEmail } from "../../../../lib/admin/queries";

export const prerender = false;

/** Cancel a scheduled admin email. A no-op (reported as such) if it already
 * went out, or started going out, before this reached the database. */
export const DELETE: APIRoute = async ({ params }) => {
  const id = params.id;
  if (!id) {
    return json(400, { ok: false, error: "Missing id." });
  }

  const db = getNewsletterDb();
  const canceled = await cancelScheduledAdminEmail(db, id);

  if (!canceled) {
    return json(409, {
      ok: false,
      error: "Already sent, or sending now — too late to cancel.",
    });
  }

  return json(200, { ok: true });
};

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
