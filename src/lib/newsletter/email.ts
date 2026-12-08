/**
 * Email address handling: normalisation, validation and hashing.
 *
 * Deliberately conservative. Every address that reaches SES is one chance to
 * bounce, and bounce rate is the metric that gets a sending domain throttled,
 * so anything doubtful is rejected here rather than sent.
 */

/**
 * Canonical form of an address, used for both storage and the UNIQUE
 * constraint on `subscribers.email`.
 *
 * Lowercased and trimmed. The local part is NOT otherwise touched: `+tag`
 * suffixes and inner dots are preserved, because they are semantically
 * meaningful to some providers and stripping them would merge two addresses
 * that their owner considers distinct (and would break the unsubscribe link
 * for whichever one lost).
 */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Whether an address is plausible enough to send to.
 *
 * Not a full RFC 5322 parse — that accepts things no mail provider does, and
 * rejecting a valid-but-exotic address costs one subscriber while accepting a
 * malformed one costs reputation. Checks: exactly one "@", a non-empty local
 * part, a dotted domain with a 2+ character TLD, no whitespace, no consecutive
 * dots, and a length within the SMTP limit.
 */
export function isPlausibleEmail(email: string): boolean {
  if (email.length === 0 || email.length > 254) return false;
  if (/\s/.test(email)) return false;
  if (email.includes("..")) return false;

  const parts = email.split("@");
  if (parts.length !== 2) return false;

  const [local, domain] = parts;
  if (local.length === 0 || local.length > 64) return false;
  if (domain.length === 0 || domain.length > 253) return false;
  if (local.startsWith(".") || local.endsWith(".")) return false;
  if (domain.startsWith(".") || domain.endsWith(".")) return false;
  if (domain.startsWith("-") || domain.endsWith("-")) return false;

  // Dotted domain with a plausible TLD.
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(domain)) {
    return false;
  }
  const tld = domain.split(".").pop() ?? "";
  if (tld.length < 2 || !/^[a-z]+$/.test(tld)) return false;

  return true;
}

/**
 * Role addresses — shared mailboxes rather than a person.
 *
 * These are not rejected, but they are parked as `pending` on import: nobody
 * at `info@` consented to a personal newsletter, and shared mailboxes are a
 * common source of spam complaints.
 */
const ROLE_LOCAL_PARTS = new Set([
  "abuse",
  "admin",
  "administrator",
  "all",
  "billing",
  "contact",
  "everyone",
  "help",
  "hello",
  "hostmaster",
  "info",
  "mail",
  "marketing",
  "no-reply",
  "noreply",
  "office",
  "postmaster",
  "root",
  "sales",
  "security",
  "staff",
  "support",
  "team",
  "webmaster",
]);

export function isRoleAddress(email: string): boolean {
  const local = email.split("@")[0] ?? "";
  return ROLE_LOCAL_PARTS.has(local);
}

/**
 * SHA-256 of a signup IP, hex-encoded.
 *
 * Stored instead of the address itself: enough to show consent came from a
 * plausible origin and to spot one source hammering the form, without keeping
 * a personal identifier that would then need a retention policy of its own.
 * Salted with the unsubscribe token so the same IP hashes differently per
 * subscriber, which stops the column being used to group people by network.
 */
export async function hashIp(ip: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
