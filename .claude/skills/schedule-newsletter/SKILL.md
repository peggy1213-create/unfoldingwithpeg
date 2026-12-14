---
name: schedule-newsletter
description: Schedule a post (or newsletter-only issue) on this site to be emailed to subscribers through the site's own AWS SES pipeline, by setting newsletter frontmatter and deploying — never by calling SES or writing to the campaigns table directly. Use whenever Peggy asks to "schedule the newsletter", "send this as a newsletter", "email this post to subscribers", "schedule this to go out via SES/email", or names a date/time for a post to be emailed, including right after publishing a post with write-post or post-to-unfoldingwithpeg.
---

# Schedule a post as a newsletter issue

This site sends newsletter issues through its own Cloudflare Worker + AWS SES
pipeline, not through any SES API call you'd make directly. The **only**
supported way to schedule a send is to write a send time into the content
file's frontmatter and deploy — a background cron job (`* * * * *`, see
`wrangler.jsonc`) reconciles that into the `campaigns` table in the
`newsletter-db` D1 database and sends when the time comes. Follow this flow
exactly; don't shortcut it with a direct D1 write or an SES call.

## Before touching anything: confirm with Peggy

This reaches **real subscribers through production SES**. A sent campaign
cannot be unsent. Before editing any file, make sure you have:

1. **Which content** — the exact post slug (and category folder) or, for a
   newsletter-only issue, the slug under `src/content/issues/`.
2. **Exact date and time, with timezone** — Peggy generally means Taipei
   time (GMT+8) unless she says otherwise. Say the time back to her in both
   Taipei and UTC before proceeding if there's any ambiguity.
3. **Audience** — this flow always sends to every active subscriber in both
   languages. There is no way to target a subset (a `warmup_tier`) through
   frontmatter; if she wants a partial audience, stop and tell her that needs
   a hand-written `campaigns` row with `source: "manual"` (see "Partial
   audience or ad-hoc sends" below) rather than this flow.

If the request came right after publishing a post (e.g. right after
`write-post` or `post-to-unfoldingwithpeg`), you likely already know the slug
and can skip straight to confirming the time.

## Steps

1. **Find both language files** of the post:
   `src/content/posts/<category-folder>/<slug>.zh-tw.md` and `.en.md` — or
   for an issue, `src/content/issues/<slug>.zh-tw.md` / `.en.md`. Both must
   already have a shared `translationKey` and `draft: false`; if either is
   missing, that's a pre-existing problem to fix first, not something this
   flow papers over.

2. **Add the newsletter fields to both files, identically.** For a post in
   `src/content/posts/`:
   ```yaml
   newsletter: true
   newsletterSendAt: 2026-12-17T10:00:00+08:00
   ```
   For an issue in `src/content/issues/`, only `newsletterSendAt` is needed
   (every issue already has an email body). Optionally add
   `newsletterSubject: "..."` (≤120 chars) if the email subject should differ
   from the title.

   Two things the schema enforces and will fail the build on otherwise:
   - **Write the offset explicitly** (`+08:00` for Taipei), never a bare
     date/time — YAML parses the offset into an exact instant, so there's no
     UTC arithmetic for you to get wrong.
   - **Both language files need the exact same `newsletterSendAt` value.**
     The "validate-translations" build check enforces this because one
     campaign sends the translation pair together; a mismatch fails the build.

3. **Build locally and inspect the output before pushing** — this is your
   chance to catch a schema or timezone mistake before it reaches production:
   ```powershell
   npx astro build
   ```
   Then check:
   - `dist/client/newsletter/email/schedule.json` contains an entry for your
     `translationKey` with the `sendAt` you expect, now expressed in UTC
     (e.g. `2026-12-17T10:00:00+08:00` → `"sendAt":"2026-12-17T02:00:00.000Z"`).
   - `dist/client/newsletter/email/<translationKey>.<lang>.json` exists for
     both languages, with a sensible `subject` and non-empty `html`/`text`.

4. **Commit and push to `main`.** The push triggers
   `.github/workflows/deploy.yml` (`npm run deploy`), which is what actually
   publishes the new manifest and email bodies the Worker reads. Nothing
   schedules until this deploy lands.
   ```powershell
   git add <the two changed files>
   git commit -m "Schedule <slug> as a newsletter issue for <date/time>"
   git push origin main
   ```

5. **Watch the deploy to completion** rather than assuming it worked:
   ```powershell
   gh run list --workflow deploy.yml --limit 1
   gh run watch <run-id> --exit-status
   ```

6. **Verify the campaign row actually exists**, directly against production
   D1 — don't just trust the deploy succeeding:
   ```powershell
   npx wrangler d1 execute newsletter-db --remote --command "SELECT id, translation_key, status, scheduled_at, source FROM campaigns WHERE translation_key = '<translationKey>'"
   ```
   Confirm: `status` is `scheduled`, `scheduled_at` matches the UTC instant
   you expect, and `source` is `frontmatter`. If no row appears, the cron
   tick (runs every minute) may not have reconciled yet — wait a minute and
   re-check before assuming something is wrong.

7. **Tell Peggy the actual send time in both Taipei and UTC**, and — since
   she'll likely want to know how far this reaches — the current subscriber
   counts:
   ```powershell
   npx wrangler d1 execute newsletter-db --remote --command "SELECT lang, status, count(*) as n FROM subscribers GROUP BY lang, status"
   ```
   Make clear that nothing further is needed from her: the Worker's cron
   will claim and send the campaign automatically once the scheduled time
   and the deploy have both passed.

## Why the deploy has to land before the scheduled time

The tick won't actually send a campaign whose time has passed until it can
confirm the issue's page returns 200 (HEAD-probed) and its prebuilt email
body JSON is fetchable — both come from this same build. If you schedule
something very close to "now," leave enough margin for the GitHub Actions
deploy (usually well under a minute, but not instant) to finish first; if the
scheduled time arrives before the deploy does, the tick defers the campaign
by a minute and retries rather than failing, but a very close call wastes a
cycle for no reason.

## Canceling a scheduled send

Remove `newsletterSendAt` (and `newsletter: true`, if removing the whole
schedule) from both language files, then build, commit and push, same as
above. The next tick's reconciler will cancel the campaign row automatically.
This only works before the campaign starts `sending` — once a send is in
flight or `sent`, it cannot be stopped or recalled.

## Partial audience or ad-hoc sends

This flow has no concept of a partial audience or a one-off email outside
the post/issue content model. If Peggy wants to:
- target specific `warmup_tier`s, or
- send something that isn't a published post or issue,

stop and say so rather than improvising a workaround. A manual campaign row
(`source: "manual"`, written by hand via `wrangler d1 execute`) or the
separate one-off sender at `/admin/email` (see `src/lib/admin/send-email.ts`
and `src/lib/admin/tick.ts`) are the supported tools for that — but a manual
campaign is never touched by the automatic reconciler again, so it's a
deliberate, human-reviewed action, not something to do by default.

## Key files, if you need to double-check behavior

- `src/content.config.ts` — the frontmatter schema and its validation rules
  for `newsletter`/`newsletterSendAt`/`newsletterSubject`.
- `src/lib/newsletter/schedule.ts` — the pure reconciliation logic (what
  creates, moves, or cancels a campaign from the manifest).
- `src/lib/newsletter/tick.ts` — the cron handler: reconcile, claim, confirm
  the page is live, send.
- `src/db/newsletter-schema.ts` — the `campaigns`, `subscribers`,
  `deliveries` table definitions, with the comment block at the top
  explaining how the newsletter tables fit together.
- `wrangler.jsonc` — `triggers.crons` (`* * * * *`) that runs the tick.
