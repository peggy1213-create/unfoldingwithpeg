import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { getNewsletterDb } from "../../../db";
import { orders } from "../../../db/newsletter-schema";
import { mailerFromEnv } from "../../../lib/newsletter/ses";
import { payuniConfigFrom, parseResult } from "../../../lib/payuni/payuni";
import { renderPaidEmail } from "../../../lib/payuni/receipt";

export const prerender = false;

/**
 * PAYUNi's server-to-server payment notification (the NotifyURL).
 *
 * The only place an order becomes "paid". The request is trusted only if its
 * HashInfo matches the SHA256 of EncryptInfo under our secret Hash Key/IV, the
 * order exists, and the amount matches what we asked for. The body arrives as a
 * form post from PAYUNi with no Origin header; src/worker.ts relabels its
 * Content-Type so Astro's cross-site form check lets it through.
 */
export const POST: APIRoute = async ({ request }) => {
  const secrets = env as unknown as Record<string, unknown>;
  const cfg = payuniConfigFrom(secrets);
  if (!cfg) return new Response("not configured", { status: 503 });

  const body = new URLSearchParams(await request.text());
  const result = parseResult(cfg, {
    EncryptInfo: body.get("EncryptInfo") ?? undefined,
    HashInfo: body.get("HashInfo") ?? undefined,
  });
  if (!result) return new Response("bad signature", { status: 400 });

  const db = getNewsletterDb();
  const [order] = await db.select().from(orders).where(eq(orders.id, result.merTradeNo)).limit(1);
  if (!order) return new Response("unknown order", { status: 404 });
  if (order.amount !== result.tradeAmt) {
    console.error(`[pay] amount mismatch on ${order.id}: ${order.amount} vs ${result.tradeAmt}`);
    return new Response("amount mismatch", { status: 400 });
  }

  const paid = result.status === "SUCCESS" && result.tradeStatus === "1";
  if (paid) {
    // Only flips pending -> paid, so a repeated notification changes nothing.
    await db
      .update(orders)
      .set({
        status: "paid",
        payuni_trade_no: result.tradeNo,
        payment_type: result.paymentType,
        paid_at: new Date().toISOString(),
      })
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));

    if (!order.receipt_sent) {
      try {
        const mail = renderPaidEmail({ lang: order.lang === "en" ? "en" : "zh-TW", name: order.name, orderId: order.id });
        const sent = await mailerFromEnv(secrets).send({
          to: order.email,
          fromName: "Studio Unfolding",
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
        });
        if (sent.ok) await db.update(orders).set({ receipt_sent: 1 }).where(eq(orders.id, order.id));
        else console.error(`[pay] receipt failed for ${order.id}: ${sent.error}`);
      } catch (err) {
        console.error("[pay] receipt threw", err);
      }
    }
  } else if (result.tradeStatus === "2" || result.tradeStatus === "3") {
    await db
      .update(orders)
      .set({ status: "failed", payment_type: result.paymentType })
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
  }

  return new Response("SUCCESS", { status: 200 });
};

export const ALL: APIRoute = async () =>
  new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
