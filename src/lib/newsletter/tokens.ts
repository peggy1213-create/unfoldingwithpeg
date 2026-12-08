/**
 * Opaque tokens for the confirmation and unsubscribe links.
 *
 * 32 bytes from `crypto.getRandomValues`, base64url-encoded: unguessable, and
 * URL-safe without escaping. These are the only credentials in the newsletter
 * system — a token in a link is what proves "whoever holds this link controls
 * that mailbox" — so they are generated per subscriber and never derived from
 * the email address.
 */

const TOKEN_BYTES = 32;

export function generateToken(): string {
  const bytes = new Uint8Array(TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  // base64url, unpadded.
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Shape check before a token is used in a database lookup.
 *
 * Cheap rejection of obvious junk (empty strings, path fragments, SQL-looking
 * input) so a malformed link never reaches a query.
 */
export function isWellFormedToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{32,64}$/.test(token);
}

/**
 * Constant-time string comparison.
 *
 * Token lookups go through an indexed WHERE clause, so this is not needed for
 * those. It is here for any place that compares a token it already holds —
 * notably the admin send secret — where an early-exit `===` would leak the
 * matching prefix through timing.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
