import type { APIRoute } from "astro";
import { endSession } from "../../../lib/auth/session";

export const prerender = false;

/** A plain form POST: clear the cookie and go back to the resources page. */
export const POST: APIRoute = async ({ request, cookies }) => {
  endSession(cookies);
  const form = await request.formData().catch(() => null);
  const location = form?.get("lang") === "en" ? "/en/resources/" : "/resources/";
  return new Response(null, { status: 303, headers: { Location: location } });
};
