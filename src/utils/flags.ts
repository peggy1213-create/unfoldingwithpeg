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
 * Whether the newsletter is offered to the public. Now `true`.
 *
 * While this is `false`:
 *   - the header subscribe button, the homepage entry and the in-post
 *     signup form do not render
 *   - /newsletter/ and /en/newsletter/ are `noindex, nofollow`
 *   - the newsletter and privacy routes are left out of the sitemap
 *   - the API routes and the pages themselves still work, so the whole
 *     signup → confirm → send → unsubscribe loop can be tested by visiting
 *     /newsletter/ directly
 *
 * Why it existed: in the SES sandbox, mail is only delivered to verified
 * addresses, so a visitor who signed up would have been told to check their
 * inbox and would have received nothing. SES has production access in
 * ap-southeast-2, so that no longer applies.
 *
 * Setting it back to `false` is the kill switch if sending has to stop. Do
 * that together with re-commenting the newsletter entries in
 * public/llms.txt, which is static and cannot read this flag — see the block
 * marked "NEWSLETTER (add back when NEWSLETTER_PUBLIC is true)" there.
 */
export const NEWSLETTER_PUBLIC = true;

/**
 * Whether the tools in the resources section (the training checkup and its
 * API) are available. Off on the production site for now.
 *
 * On in `astro dev` and in the dev-site build, which sets PUBLIC_RESOURCES=1
 * (scripts/deploy-dev.mjs). To publish it, set this to `true`.
 */
export const RESOURCES_PUBLIC =
  import.meta.env.DEV || import.meta.env.PUBLIC_RESOURCES === "1";

/**
 * Whether the theories page and the Resources index are available. Off on the
 * production site for now: the whole resources section stays hidden (the nav
 * shows a disabled "Coming soon" item and the routes return 404).
 *
 * On in `astro dev` and in the dev-site build, which sets PUBLIC_RESOURCES=1.
 * To publish the theories page and the index, set this to `true`.
 */
export const THEORIES_PUBLIC =
  import.meta.env.DEV || import.meta.env.PUBLIC_RESOURCES === "1";

/**
 * Whether the Resources index shows its Tools section. Follows
 * RESOURCES_PUBLIC, so the section is listed wherever the tool pages can be
 * opened: local and the dev site for now, not production.
 */
export const SHOW_TOOLS_SECTION: boolean = RESOURCES_PUBLIC;

/**
 * Whether subscribers can sign in: the sign-in page, its link on the Resources
 * index, the code API and the privacy note. Separate from RESOURCES_PUBLIC so
 * sign-in can be on while the tools are still off.
 */
export const SIGN_IN_PUBLIC: boolean = true;

/**
 * Whether the free learning check (/learning-check/), its waitlist API and the
 * waitlist section of the privacy page are available. Off on the production
 * site until Peggy launches it; on in `astro dev` and the dev-site build.
 * To launch, set this to `true`.
 */
export const LEARNING_CHECK_PUBLIC: boolean =
  import.meta.env.DEV || import.meta.env.PUBLIC_RESOURCES === "1";
