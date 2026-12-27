import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { dropEarlierReminders, release, reserve } from "../../../lib/map-email/queries";
import { IMAGE_ID, renderMapEmail } from "../../../lib/map-email/templates";
import { clientIpFrom } from "../../../lib/newsletter/client-ip";
import { isPlausibleEmail, normalizeEmail } from "../../../lib/newsletter/email";
import { startSignup } from "../../../lib/newsletter/queries";
import { mailerFromEnv } from "../../../lib/newsletter/ses";
import { verifyTurnstile } from "../../../lib/newsletter/turnstile";
import { NEWSLETTER_PUBLIC } from "../../../utils/flags";
import type { Lang } from "../../../utils/i18n";

export const prerender = false;

const APP_ORIGINS = [
  "https://app.studiounfolding.cc",
  ...(import.meta.env.DEV ? ["http://localhost:5173"] : []),
];

/** The same limits as TOPIC_MAX_LENGTH and CUSTOM_STEP_MAX_LENGTH in journey-map. */
const MAX_TOPIC = 30;
const MAX_STEP = 60;
/** About 1.1 MB of picture, once decoded. The app's are well below that. */
const MAX_IMAGE = 1_500_000;

type Code = "invalid" | "bot" | "limit" | "error";

/**
 * Emails someone their journey map. Posted as JSON by app.studiounfolding.cc.
 *
 * The app needs only a code back, because it has its own copy in both languages.
 * A blocked address gets the same answer as any other, so that this can't be
 * used to learn anything about an address.
 */
export const POST: APIRoute = async ({ request }) => {
  const origin = request.headers.get("origin") ?? "";
  if (!APP_ORIGINS.includes(origin)) return new Response("Forbidden", { status: 403 });

  const reply = (status: number, code?: Code) =>
    new Response(JSON.stringify(code ? { ok: false, code } : { ok: true }), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8", ...cors(origin) },
    });

  if (Number(request.headers.get("content-length") ?? 0) > MAX_IMAGE + 5000) {
    return reply(413, "error");
  }
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return reply(400, "error");
  }
  if (!body || typeof body !== "object") return reply(400, "error");

  const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
  if (!isPlausibleEmail(email)) return reply(400, "invalid");

  const { image } = body;
  // "/9j/" is how every JPEG starts in base64.
  if (
    typeof image !== "string" ||
    image.length > MAX_IMAGE ||
    !image.startsWith("/9j/") ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(image)
  ) {
    return reply(400, "error");
  }

  const secrets = env as unknown as Record<string, unknown>;
  const ip = clientIpFrom(request);
  const token = typeof body.turnstile === "string" ? body.turnstile : null;
  if (!(await verifyTurnstile(token, secrets.TURNSTILE_SECRET_KEY, ip))) return reply(400, "bot");

  const lang: Lang = body.lang === "en" ? "en" : "zh-TW";
  const topic = oneLine(body.topic, MAX_TOPIC);
  const step = oneLine(body.step, MAX_STEP);
  // The reminder asks about the step, so it needs one.
  const reminder = body.reminder === true && step !== "";

  try {
    const db = getNewsletterDb();
    const reserved = await reserve(db, { email, ip, lang, topic, step, reminder });
    if (reserved.kind === "over_limit") return reply(429, "limit");
    if (reserved.kind === "blocked") return reply(200);

    const confirmToken =
      NEWSLETTER_PUBLIC && body.newsletter === true ? await signUp(email, lang) : undefined;
    const sent = await mailerFromEnv(secrets).send({
      to: email,
      ...renderMapEmail({ lang, token: reserved.token, topic, step, reminder, confirmToken }),
      inlineImage: { id: IMAGE_ID, fileName: "learning-journey-map.jpg", base64: image },
    });
    if (!sent.ok) {
      console.error(`[map-email] send failed: ${sent.error}`);
      await release(db, reserved.id);
      return reply(502, "error");
    }
    if (reminder) await dropEarlierReminders(db, reserved.id);
    return reply(200);
  } catch (err) {
    console.error("[map-email] failed", err);
    return reply(500, "error");
  }
};

/** Double opt-in. The confirmation link goes in the map email, not in another one. */
async function signUp(email: string, lang: Lang): Promise<string | undefined> {
  try {
    const outcome = await startSignup(getNewsletterDb(), {
      email,
      lang,
      lang_source: "page",
      source: "app.studiounfolding.cc",
      ip_hash: null,
      user_agent: null,
    });
    return outcome.kind === "needs_confirmation" ? outcome.confirmToken : undefined;
  } catch (err) {
    console.error("[map-email] newsletter signup failed", err);
    return undefined;
  }
}

function oneLine(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return Array.from(value.replace(/[\p{Cc}\s]+/gu, " ").trim()).slice(0, max).join("");
}

function cors(origin: string) {
  return { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
}

export const OPTIONS: APIRoute = async ({ request }) => {
  const origin = request.headers.get("origin") ?? "";
  if (!APP_ORIGINS.includes(origin)) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      ...cors(origin),
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
    },
  });
};
