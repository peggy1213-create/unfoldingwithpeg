import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { encryptInfo, hashInfo } from "../../../lib/payuni/crypto";
import { payuniConfig } from "../../../lib/payuni/config";
import { itemBySlug } from "../../../lib/payuni/items";
import { newTradeNo } from "../../../lib/payuni/order";
import { ORIGIN } from "../../../lib/newsletter/strings";

export const prerender = false;

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Start a PAYUNi payment for one fixed item (see lib/payuni/items.ts).
 *
 * Only the item's slug (and an optional email) comes from the browser; the
 * amount is looked up here. The response is a tiny page whose form posts the
 * signed order straight to PAYUNi's hosted payment page (UPP) — PAYUNi expects
 * a browser form post, not a server-to-server call, so Cloudflare's lack of a
 * fixed outbound IP does not matter for this flow.
 *
 * Astro's built-in origin check already rejects cross-site POSTs to this route.
 */
export const POST: APIRoute = async ({ request }) => {
  const cfg = payuniConfig(env as unknown as Record<string, unknown>);
  if (!cfg) return new Response("Payments are not available right now.", { status: 503 });

  let slug = "";
  let email = "";
  try {
    const form = await request.formData();
    slug = String(form.get("item") ?? "");
    email = String(form.get("email") ?? "").trim();
  } catch {
    return new Response("Bad request.", { status: 400 });
  }

  const item = itemBySlug(slug);
  if (!item) return new Response("Unknown item.", { status: 404 });

  // The canonical https origin, not request.url: PAYUNi must call back over
  // https on the public host, whatever address this request arrived on.
  const origin = ORIGIN;
  const params: Record<string, string | number> = {
    MerID: cfg.merId,
    MerTradeNo: newTradeNo(item.code),
    TradeAmt: item.amount,
    Timestamp: Math.floor(Date.now() / 1000),
    ProdDesc: item.title["zh-TW"],
    ReturnURL: `${origin}/api/payuni/return`,
    NotifyURL: `${origin}/api/payuni/notify`,
    BackURL: `${origin}/pay/${item.slug}`,
    Lang: "zh-tw",
  };
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 80) params.UsrMail = email;

  const encrypted = encryptInfo(params, cfg.key, cfg.iv);
  const fields: Record<string, string> = {
    MerID: cfg.merId,
    Version: "2.0",
    EncryptInfo: encrypted,
    HashInfo: hashInfo(encrypted, cfg.key, cfg.iv),
  };

  const inputs = Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join("");
  const html = `<!doctype html><html lang="zh-TW"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>前往付款…</title></head><body><form id="f" method="post" action="${esc(cfg.uppUrl)}">${inputs}<noscript><p>請按下按鈕前往付款頁面。</p><button type="submit">前往付款</button></noscript></form><p>正在前往付款頁面…</p><script>document.getElementById("f").submit()</script></body></html>`;

  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
};
