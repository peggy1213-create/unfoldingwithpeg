import type { APIRoute } from "astro";
import { getNewsletterDb } from "../../../db";
import {
  unsubscribeByToken,
  type UnsubscribeReason,
} from "../../../lib/newsletter/queries";
import { isWellFormedToken } from "../../../lib/newsletter/tokens";

const UNSUBSCRIBE_REASONS: readonly UnsubscribeReason[] = [
  "too_many_emails",
  "not_relevant",
  "never_signed_up",
  "other",
];

function parseReason(value: FormDataEntryValue | null): UnsubscribeReason | null {
  return typeof value === "string" &&
    (UNSUBSCRIBE_REASONS as readonly string[]).includes(value)
    ? (value as UnsubscribeReason)
    : null;
}

export const prerender = false;

/**
 * The List-Unsubscribe target (RFC 8058).
 *
 * This is the URL in every issue's `List-Unsubscribe` header, so it has two
 * very different callers:
 *
 *   POST — a mailbox provider's one-click control. No human, no session, no
 *          chance to retry, and the provider only looks at the status code.
 *          It must act immediately and answer 200 even if the token is
 *          unknown: a provider that sees an error may show the subscriber a
 *          failure, and Gmail's bulk-sender rules require this to work.
 *
 *   GET  — a human who clicked the link, or a mail client prefetching it.
 *          Must NOT unsubscribe: prefetching is common, and a prefetch that
 *          silently unsubscribed someone would be a serious bug. Redirects to
 *          the confirmation page instead.
 */
export const POST: APIRoute = async ({ request, url }) => {
  // The provider may put the token in the query string (it POSTs to the exact
  // URL from the header) or, for a form submission from our own page, in the
  // body. Check both.
  let token = url.searchParams.get("token");
  // Only ever present on a form submission from our own confirmation page —
  // a one-click provider's body carries nothing but the token.
  let reason: UnsubscribeReason | null = null;
  let note: string | null = null;

  if (!token) {
    try {
      const contentType = request.headers.get("content-type") ?? "";
      if (contentType.includes("application/x-www-form-urlencoded") ||
          contentType.includes("multipart/form-data")) {
        const form = await request.formData();
        const value = form.get("token");
        if (typeof value === "string") token = value;
        reason = parseReason(form.get("reason"));
        const noteValue = form.get("note");
        note =
          typeof noteValue === "string" && noteValue.trim().length > 0
            ? noteValue.trim().slice(0, 2000)
            : null;
      } else if (contentType.includes("application/json")) {
        const body = (await request.json()) as { token?: unknown };
        if (typeof body.token === "string") token = body.token;
      }
    } catch {
      // Fall through to the 200 below: a malformed one-click POST is still a
      // request to unsubscribe, and erroring at the provider is worse than
      // losing a token we could not read.
    }
  }

  const fromBrowser = (request.headers.get("accept") ?? "").includes("text/html");

  if (isWellFormedToken(token)) {
    try {
      await unsubscribeByToken(
        getNewsletterDb(),
        token,
        fromBrowser ? { reason, note } : undefined,
      );
    } catch (err) {
      // Logged, but still answered 200 for the one-click caller. The
      // subscriber can use the page, and a failure shown to the provider is
      // worse than a retry on our side.
      console.error("[newsletter] unsubscribe failed", err);
    }
  }

  if (fromBrowser) {
    return new Response(null, {
      status: 303,
      headers: { Location: "/newsletter/unsubscribed/" },
    });
  }

  // RFC 8058: the body is ignored, only the status matters.
  return new Response("OK", {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};

/**
 * A human (or a link prefetcher) following the header URL. Never acts — hands
 * off to the page that asks for confirmation first.
 */
export const GET: APIRoute = async ({ url }) => {
  const token = url.searchParams.get("token") ?? "";
  const target = isWellFormedToken(token)
    ? `/newsletter/unsubscribe/?token=${encodeURIComponent(token)}`
    : "/newsletter/unsubscribe/";
  return new Response(null, { status: 302, headers: { Location: target } });
};
