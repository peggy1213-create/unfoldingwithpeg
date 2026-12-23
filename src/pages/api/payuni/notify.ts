import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { payuniConfig } from "../../../lib/payuni/config";
import { isPaid, readCallbackFields, verifyCallback } from "../../../lib/payuni/order";

export const prerender = false;

/**
 * PAYUNi's server-to-server result (NotifyURL). This — not the browser return —
 * is the source of truth for whether an order was paid.
 *
 * No Origin header and no session: the defence is HashInfo (SHA-256 over the
 * secret key) plus the AES-GCM tag, both checked in verifyCallback, and then the
 * amount is checked against our own price list. src/worker.ts relabels the
 * Content-Type of this path so Astro's origin check lets the post through.
 *
 * Right now a paid order is logged (Workers observability is on) and the PAYUNi
 * dashboard holds the record. Anything that must happen on payment — an email,
 * a booking link — belongs at the `isPaid` branch.
 */
export const POST: APIRoute = async ({ request }) => {
  const cfg = payuniConfig(env as unknown as Record<string, unknown>);
  if (!cfg) return new Response("not configured", { status: 503 });

  const cb = verifyCallback(await readCallbackFields(request), cfg);
  if (!cb) {
    console.warn("[payuni] notify rejected: bad signature or payload");
    return new Response("invalid", { status: 400 });
  }

  const summary = {
    order: cb.merTradeNo,
    uni: cb.tradeNo,
    amount: cb.tradeAmt,
    tradeStatus: cb.tradeStatus,
    payment: cb.paymentType,
    status: cb.status,
  };
  if (isPaid(cb)) {
    console.log(`[payuni] PAID ${JSON.stringify(summary)}`);
  } else {
    console.log(`[payuni] notify (not paid) ${JSON.stringify(summary)}`);
  }
  return new Response("OK", { status: 200 });
};
