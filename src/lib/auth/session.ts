/**
 * The signed cookie that keeps a subscriber signed in.
 *
 * It holds the subscriber id and an expiry, signed with the SESSION_SECRET
 * Worker secret, so there is no session table. The subscriber row is still
 * read on every members page: unsubscribing or bouncing ends access at once.
 *
 * With no SESSION_SECRET nobody can sign in (fails closed).
 */
import type { AstroCookies } from "astro";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { getNewsletterDb } from "../../db";
import { subscribers } from "../../db/newsletter-schema";
import { timingSafeEqual } from "../newsletter/tokens";

const COOKIE = "uwp_member";
const MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

export function sessionSecret(): string | null {
  const value = (env as unknown as Record<string, unknown>).SESSION_SECRET;
  if (typeof value === "string" && value.length >= 32) return value;
  console.error("[auth] SESSION_SECRET is missing or under 32 characters");
  return null;
}

/** HMAC-SHA256 of `message`, as hex. */
export async function sign(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(mac), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Sign in, or push the expiry of an existing sign-in forward. */
export async function startSession(
  cookies: AstroCookies,
  url: URL,
  subscriberId: string,
): Promise<void> {
  const secret = sessionSecret();
  if (!secret) return;

  const expires = Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS;
  const payload = `${subscriberId}.${expires}`;
  cookies.set(COOKIE, `${payload}.${await sign(secret, `session:${payload}`)}`, {
    path: "/",
    httpOnly: true,
    // Off only for http://localhost.
    secure: url.protocol === "https:",
    sameSite: "lax",
    maxAge: MAX_AGE_SECONDS,
  });
}

export function endSession(cookies: AstroCookies): void {
  cookies.delete(COOKIE, { path: "/" });
}

/**
 * The signed-in, still-subscribed visitor, or null. A visit renews the cookie,
 * so a regular reader does not have to sign in again.
 */
export async function getMember(
  cookies: AstroCookies,
  url: URL,
): Promise<{ id: string; email: string } | null> {
  const secret = sessionSecret();
  const value = cookies.get(COOKIE)?.value;
  if (!secret || !value) return null;

  const [id, expires, mac, extra] = value.split(".");
  if (!id || !expires || !mac || extra !== undefined) return null;
  if (!timingSafeEqual(mac, await sign(secret, `session:${id}.${expires}`))) {
    return null;
  }
  if (!(Number(expires) > Date.now() / 1000)) return null;

  const [row] = await getNewsletterDb()
    .select({
      id: subscribers.id,
      email: subscribers.email,
      status: subscribers.status,
    })
    .from(subscribers)
    .where(eq(subscribers.id, id))
    .limit(1);
  if (!row || row.status !== "active") return null;

  await startSession(cookies, url, row.id);
  return { id: row.id, email: row.email };
}
