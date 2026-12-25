import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { payuniConfig } from "../../../lib/payuni/config";
import { langFromTradeNo, readCallbackFields, resultKind, verifyCallback } from "../../../lib/payuni/order";

export const prerender = false;

/**
 * Where PAYUNi sends the buyer's browser after paying (ReturnURL, a form post).
 * Verifies the signature, then 303-redirects to a plain GET result page so a
 * refresh never re-posts. The redirect only picks which message to show; it
 * grants nothing — fulfilment decisions use /api/payuni/notify.
 */
export const POST: APIRoute = async ({ request, redirect }) => {
  const cfg = payuniConfig(env as unknown as Record<string, unknown>);
  const cb = cfg ? verifyCallback(await readCallbackFields(request), cfg) : null;
  const kind = resultKind(cb);
  const order = cb?.merTradeNo ?? "";
  const base = langFromTradeNo(order) === "en" ? "/en" : "";
  return redirect(`${base}/pay/result?s=${kind}&o=${encodeURIComponent(order)}`, 303);
};
