import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { payuniConfig } from "../../../lib/payuni/config";
import { mailerFromEnv } from "../../../lib/newsletter/ses";
import { SENDER } from "../../../lib/newsletter/strings";
import { renderPaidNotice } from "../../../lib/payuni/notice";
import {
  isMoneyReceived,
  isPaid,
  readCallbackFields,
  verifyCallback,
  type VerifiedCallback,
} from "../../../lib/payuni/order";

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
 * A paid order is logged (Workers observability is on) and emailed to Peggy; the
 * PAYUNi dashboard holds the record. No orders are stored here, so if PAYUNi
 * sends the same notification twice, Peggy gets the email twice (same order
 * number).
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
  if (isMoneyReceived(cb)) await notifyPeggy(cb, cfg.sandbox);
  return new Response("OK", { status: 200 });
};

/** Failure is logged, never thrown: the payment itself has already succeeded. */
async function notifyPeggy(cb: VerifiedCallback, sandbox: boolean) {
  try {
    const result = await mailerFromEnv(env as unknown as Record<string, unknown>).send({
      to: SENDER.replyTo,
      fromName: "Studio Unfolding",
      ...renderPaidNotice(cb, { sandbox }),
    });
    if (!result.ok) console.error(`[payuni] email failed for ${cb.merTradeNo}: ${result.error}`);
  } catch (err) {
    console.error(`[payuni] email threw for ${cb.merTradeNo}`, err);
  }
}
