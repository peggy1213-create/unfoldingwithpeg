import type { APIRoute } from "astro";
import { getNewsletterDb } from "../../../db";
import { parseLang } from "../../../lib/newsletter/lang";
import { setLangByToken } from "../../../lib/newsletter/queries";
import { isWellFormedToken } from "../../../lib/newsletter/tokens";

export const prerender = false;

/**
 * Save a subscriber's language preference.
 *
 * The token is the subscriber's permanent unsubscribe token, which is the only
 * credential in this system — holding it proves control of the mailbox. That
 * is deliberately the same token as unsubscribe: a link in an email should let
 * someone adjust or leave without an account.
 *
 * Setting a language here records `lang_source = 'user'`, the only value that
 * means the subscriber said so rather than the system guessing from a page
 * locale or an Accept-Language header. Every Substack import starts at
 * 'default', so this is how that guess gets corrected.
 */
export const POST: APIRoute = async ({ request }) => {
  let token: string | null = null;
  let langValue: unknown = null;

  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const body = (await request.json()) as Record<string, unknown>;
      if (typeof body.token === "string") token = body.token;
      langValue = body.lang;
    } else {
      const form = await request.formData();
      const t = form.get("token");
      if (typeof t === "string") token = t;
      langValue = form.get("lang");
    }
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  const lang = parseLang(langValue);
  if (!isWellFormedToken(token) || !lang) {
    return new Response("Bad Request", { status: 400 });
  }

  const updated = await setLangByToken(getNewsletterDb(), token, lang);
  if (!updated) {
    return new Response(null, {
      status: 303,
      headers: { Location: "/newsletter/preferences/" },
    });
  }

  const base = lang === "en" ? "/en/newsletter/" : "/newsletter/";
  return new Response(null, {
    status: 303,
    headers: {
      Location: `/newsletter/preferences/?token=${encodeURIComponent(token)}&saved=1`,
      // Hint for the page, which otherwise cannot tell a fresh load from a
      // save when JavaScript is off.
      "X-Newsletter-Home": base,
    },
  });
};
