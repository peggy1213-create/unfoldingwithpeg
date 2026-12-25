import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { orders } from "../../../db/newsletter-schema";
import { clientIpFrom } from "../../../lib/newsletter/client-ip";
import { isPlausibleEmail, normalizeEmail } from "../../../lib/newsletter/email";
import { ORIGIN } from "../../../lib/newsletter/strings";
import { verifyTurnstile } from "../../../lib/newsletter/turnstile";
import { escapeHtml } from "../../../lib/inquiry/inquiry";
import {
  CONSULTATION,
  buildUppForm,
  newTradeNo,
  payuniConfigFrom,
  uppUrl,
} from "../../../lib/payuni/payuni";

export const prerender = false;

/**
 * Start a NT$500 consultation checkout.
 *
 * Saves a pending order, then answers a tiny page that posts the signed order
 * straight on to PAYUNi's payment page. The price is fixed here on the server;
 * nothing the browser sends can change the amount.
 */
export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData().catch(() => null);
  const field = (k: string) => {
    const v = form?.get(k);
    return typeof v === "string" ? v : "";
  };
  const en = field("lang") === "en";
  const lang = en ? "en" : "zh-TW";
  const back = (key: string) =>
    new Response(null, {
      status: 303,
      headers: { Location: `${ORIGIN}${en ? "/en/book/" : "/book/"}?pay=${key}#pay` },
    });

  // Honeypot: a bot gets the same "ok" shape as anyone, but no checkout.
  if (field("website").trim()) return back("invalid");

  const name = field("name").trim();
  const email = normalizeEmail(field("email"));
  if (!name || name.length > 100 || !isPlausibleEmail(email)) return back("invalid");

  const secrets = env as unknown as Record<string, unknown>;
  const human = await verifyTurnstile(
    field("cf-turnstile-response") || null,
    secrets.TURNSTILE_SECRET_KEY,
    clientIpFrom(request),
  );
  if (!human) return back("botcheck");

  const cfg = payuniConfigFrom(secrets);
  if (!cfg) {
    console.error("[pay] PAYUNI_* secrets are not set");
    return back("unavailable");
  }

  const id = newTradeNo();
  try {
    await getNewsletterDb()
      .insert(orders)
      .values({ id, name, email, lang, amount: CONSULTATION.amount });
  } catch (err) {
    console.error("[pay] order insert failed", err);
    return back("error");
  }

  const fields = buildUppForm(cfg, {
    tradeNo: id,
    amount: CONSULTATION.amount,
    description: en ? CONSULTATION.descEn : CONSULTATION.descZh,
    email,
    lang,
    returnUrl: `${ORIGIN}/api/pay/return`,
    notifyUrl: `${ORIGIN}/api/pay/notify`,
    backUrl: `${ORIGIN}${en ? "/en/book/" : "/book/"}`,
  });

  const e = escapeHtml;
  const inputs = Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${e(k)}" value="${e(v)}">`)
    .join("");
  const html =
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">` +
    `<meta name="robots" content="noindex"><title>PAYUNi</title></head><body>` +
    `<p>${en ? "Taking you to the secure payment page..." : "正在前往安全付款頁面..."}</p>` +
    `<form id="f" method="post" action="${e(uppUrl(cfg))}">${inputs}` +
    `<noscript><button type="submit">${en ? "Continue to payment" : "前往付款"}</button></noscript></form>` +
    `<script>document.getElementById("f").submit()</script></body></html>`;

  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
};

export const ALL: APIRoute = async () =>
  new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
