import type { APIRoute } from "astro";
import { getNewsletterDb } from "../../../db";
import {
  markDeliveryEngagement,
  markDeliveryFeedback,
  recordEmailEvent,
  suppressByEmail,
} from "../../../lib/newsletter/queries";
import { blockAddress } from "../../../lib/map-email/queries";
import {
  interpretSesNotification,
  verifySnsSignature,
  type SnsEnvelope,
} from "../../../lib/newsletter/sns";

export const prerender = false;

/**
 * SES feedback endpoint, subscribed to an SNS topic by the `newsletter`
 * configuration set.
 *
 * This route must be live and verified BEFORE the first real campaign. Without
 * it, hard bounces and complaints accumulate invisibly: the addresses stay
 * `active`, every later send repeats them, and the bounce/complaint rate that
 * mailbox providers judge the domain on keeps climbing until SES suspends the
 * account. It is the single most important piece of the sending path that is
 * not the send itself.
 *
 * Every message is signature-verified first. The URL is necessarily public, so
 * without verification anyone could POST a fabricated complaint and have a
 * subscriber permanently suppressed.
 */
export const POST: APIRoute = async ({ request }) => {
  let envelope: SnsEnvelope;
  try {
    envelope = (await request.json()) as SnsEnvelope;
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  if (!envelope || typeof envelope.Type !== "string") {
    return new Response("Bad Request", { status: 400 });
  }

  const authentic = await verifySnsSignature(envelope);
  if (!authentic) {
    console.warn(
      `[newsletter] rejected SNS message ${envelope.MessageId ?? "(no id)"}: bad signature`,
    );
    // 403 rather than 400: the message was well-formed but not trusted.
    return new Response("Forbidden", { status: 403 });
  }

  const db = getNewsletterDb();

  // --- Topic subscription handshake -----------------------------------------
  //
  // SNS sends this once when the subscription is created, and the subscription
  // stays pending until the SubscribeURL is fetched. Confirming automatically
  // is safe here only because the signature has already been verified: an
  // unverified handshake would let anyone bind our endpoint to their topic.
  if (envelope.Type === "SubscriptionConfirmation") {
    await recordEmailEvent(db, "subscription", null, envelope);
    if (envelope.SubscribeURL) {
      try {
        const res = await fetch(envelope.SubscribeURL);
        console.log(
          `[newsletter] SNS subscription confirmation -> ${res.status}`,
        );
      } catch (err) {
        console.error("[newsletter] SNS confirmation fetch failed", err);
        // 500 so SNS retries the handshake.
        return new Response("Confirmation failed", { status: 500 });
      }
    }
    return new Response("OK", { status: 200 });
  }

  if (envelope.Type === "UnsubscribeConfirmation") {
    // Someone detached the topic. Nothing to do but record it — if this was
    // not deliberate, feedback has stopped arriving and that matters.
    await recordEmailEvent(db, "subscription", null, envelope);
    console.warn("[newsletter] SNS topic was unsubscribed");
    return new Response("OK", { status: 200 });
  }

  // --- Notification ---------------------------------------------------------
  let payload: unknown;
  try {
    payload = JSON.parse(envelope.Message);
  } catch {
    // Not JSON — record it verbatim rather than dropping it, so a format
    // change shows up in the table instead of vanishing.
    await recordEmailEvent(db, "other", null, envelope.Message);
    return new Response("OK", { status: 200 });
  }

  const action = interpretSesNotification(payload);
  await recordEmailEvent(db, action.type, action.sesMessageId, payload);

  // Suppress before anything else can send to these addresses again.
  for (const { email, status } of action.suppress) {
    try {
      await suppressByEmail(db, email, status);
      await blockAddress(db, email);
    } catch (err) {
      console.error(`[newsletter] suppression failed for a recipient`, err);
    }
  }

  if (action.sesMessageId && (action.type === "bounce" || action.type === "complaint")) {
    // Only mark the delivery when the notification actually suppressed
    // someone: a transient bounce leaves the delivery as "sent", which is
    // true — SES accepted and attempted it.
    if (action.suppress.length > 0) {
      await markDeliveryFeedback(
        db,
        action.sesMessageId,
        action.type === "bounce" ? "bounced" : "complained",
      );
    }
  }

  if (action.sesMessageId && (action.type === "open" || action.type === "click")) {
    await markDeliveryEngagement(
      db,
      action.sesMessageId,
      action.type,
      new Date().toISOString(),
    );
  }

  // 200 tells SNS the notification is handled and must not be retried. Any
  // failure above is logged rather than returned, because an SNS retry storm
  // against a route that cannot succeed is worse than one lost event — and
  // the raw payload is already in email_events for a manual replay.
  return new Response("OK", { status: 200 });
};
