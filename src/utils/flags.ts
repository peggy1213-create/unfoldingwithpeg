/**
 * Build-time feature flags.
 *
 * A plain constant rather than an environment variable on purpose: the public
 * pages are prerendered by GitHub Actions and then served from Cloudflare, so
 * an env var would have to be set in two places and would not be visible in
 * review. A constant is flipped in a commit, which is the record of when the
 * newsletter went public.
 */

/**
 * Whether the newsletter is offered to the public.
 *
 * While this is `false`:
 *   - the nav item and the in-post signup form do not render
 *   - /newsletter/ and /en/newsletter/ are `noindex, nofollow`
 *   - the newsletter and privacy routes are left out of the sitemap
 *   - the API routes and the pages themselves still work, so the whole
 *     signup → confirm → send → unsubscribe loop can be tested by visiting
 *     /newsletter/ directly
 *
 * Why it exists: in the SES sandbox, mail can only be delivered to verified
 * addresses. A visitor who signed up would be told to check their inbox and
 * would never receive anything. So the form stays hidden until SES production
 * access is granted.
 *
 * TO GO LIVE — all three, in one commit:
 *   1. set this to `true`
 *   2. add the newsletter entries back to public/llms.txt (it is a static
 *      file, so it cannot read this flag). See the block marked
 *      "NEWSLETTER (add back when NEWSLETTER_PUBLIC is true)" in that file.
 *   3. confirm the five secrets are set (see README) and that SES is out of
 *      the sandbox — `wrangler secret list`
 */
export const NEWSLETTER_PUBLIC = false;
