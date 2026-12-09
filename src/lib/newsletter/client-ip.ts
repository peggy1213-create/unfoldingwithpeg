/**
 * The visitor's IP address, read from the request rather than from Astro.
 *
 * Why not `Astro.clientAddress`: the Cloudflare adapter fills that in from the
 * `cf-connecting-ip` header and nothing else. Cloudflare's edge sets that
 * header on every request in production, but there is no edge in front of
 * `astro dev`, so the header is missing locally, the adapter leaves
 * `clientAddress` undefined, and Astro throws `ClientAddressNotAvailable` the
 * moment anything reads it — including the destructuring in a route
 * signature. That turned every local signup into a 500 and made the
 * signup → confirm → unsubscribe loop impossible to test before going live.
 *
 * So this reads the same header directly and returns null when it is absent.
 * Production behaviour is unchanged; locally the IP is simply unknown, which
 * both callers already handle (`subscribers.ip_hash` is nullable, and
 * verifyTurnstile takes `remoteIp: string | null`).
 *
 * Only `cf-connecting-ip` is trusted. `x-forwarded-for` is attacker-supplied
 * on a request that did not pass through a proxy that rewrites it, and this
 * value feeds the stored consent evidence and the Turnstile check — neither
 * should be something the caller can choose.
 */

/** Dotted quad, each octet 0–255, no leading zeros beyond a bare "0". */
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

/**
 * Hex groups separated by colons, allowing one "::" elision and an optional
 * trailing IPv4 part. Shape only — this decides whether to hash the value, not
 * whether to route to it, so a near-miss costs nothing.
 */
const IPV6 = /^(?=.*:)[0-9a-f:]{2,45}$/i;

export function isValidIp(value: string): boolean {
  if (IPV4.test(value)) return true;
  if (!IPV6.test(value)) return false;
  // Reject more than one "::" elision, and a lone ":".
  if (value.split("::").length > 2) return false;
  if (value === ":" || value === "::" ) return false;
  return value.split(":").every((group) => group.length <= 4);
}

/**
 * The client IP for this request, or null when it cannot be established.
 *
 * Null is a normal outcome in local development, not an error: callers treat
 * it as "unknown" rather than refusing the request.
 */
export function clientIpFrom(request: Request): string | null {
  const raw = request.headers.get("cf-connecting-ip");
  if (!raw) return null;
  const ip = raw.trim();
  return isValidIp(ip) ? ip : null;
}
