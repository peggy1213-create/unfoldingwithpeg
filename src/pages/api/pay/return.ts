import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { getNewsletterDb } from "../../../db";
import { orders } from "../../../db/newsletter-schema";
import { ORIGIN } from "../../../lib/newsletter/strings";
import { parseResult, payuniConfigFrom } from "../../../lib/payuni/payuni";

export const prerender = false;

/**
 * Where PAYUNi sends the buyer's browser after paying (the ReturnURL), as a
 * form post. Nothing here grants access: it only forwards to the status page,
 * which reads the order from the database, where only the signed server
 * notification can mark it paid.
 */
export const POST: APIRoute = async ({ request }) => {
  const cfg = payuniConfigFrom(env as unknown as Record<string, unknown>);
  const body = new URLSearchParams(await request.text());
  const result = cfg
    ? parseResult(cfg, {
        EncryptInfo: body.get("EncryptInfo") ?? undefined,
        HashInfo: body.get("HashInfo") ?? undefined,
      })
    : null;

  let path = "/book/";
  if (result) {
    const [order] = await getNewsletterDb()
      .select({ lang: orders.lang })
      .from(orders)
      .where(eq(orders.id, result.merTradeNo))
      .limit(1);
    if (order) {
      path = `${order.lang === "en" ? "/en" : ""}/book/paid/?order=${encodeURIComponent(result.merTradeNo)}`;
    }
  }
  return new Response(null, { status: 303, headers: { Location: `${ORIGIN}${path}` } });
};

export const ALL: APIRoute = async () =>
  new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
