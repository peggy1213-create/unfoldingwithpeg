/**
 * Cloudflare Turnstile verification for the signup form.
 *
 * Turnstile is the real defence against automated signups; the honeypot field
 * in NewsletterForm.astro catches the lazier bots for free. Per-IP rate
 * limiting is deliberately NOT implemented here: on the Workers free plan
 * there is no KV or Durable Object to count in without adding a D1 write to
 * every request, and Cloudflare's own WAF rate-limiting rule (one is included
 * on the free plan) does the same job in front of the Worker. Configure it on
 * /api/newsletter/subscribe if the form is ever targeted.
 *
 * With no secret configured, verification is skipped rather than failed, so
 * local development and `wrangler dev` work without credentials. That is safe
 * because the production Worker always has the secret — but it does mean a
 * missing secret silently disables the check, so it is logged.
 */

const VERIFY_ENDPOINT =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(
  token: string | null,
  secret: unknown,
  remoteIp: string | null,
): Promise<boolean> {
  if (typeof secret !== "string" || secret.length === 0) {
    console.warn(
      "[newsletter] TURNSTILE_SECRET_KEY not set — skipping bot verification",
    );
    return true;
  }

  if (!token) return false;

  const body = new FormData();
  body.append("secret", secret);
  body.append("response", token);
  if (remoteIp) body.append("remoteip", remoteIp);

  try {
    const res = await fetch(VERIFY_ENDPOINT, { method: "POST", body });
    if (!res.ok) return false;
    const json = (await res.json()) as { success?: boolean };
    return json.success === true;
  } catch {
    // A verification outage must not take the signup form down with it. The
    // honeypot still applies, and a burst of spam signups stay `pending`
    // forever without a confirmation click, so they are never mailed.
    console.warn("[newsletter] Turnstile verification unreachable — allowing");
    return true;
  }
}
