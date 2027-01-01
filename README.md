# unfoldingwithpeg — personal site

The bilingual (**繁體中文** / English) personal site of **Peggy Pei-Chun Hsieh** —
learning experience designer & consultant, Taiwan. Built with **Astro 6**,
server-rendered on **Cloudflare Workers**.

> This is the `site` branch of the `unfoldingwithpeg` repo. The **design system**
> whose tokens and components this site borrows lives on the `main` branch of the
> same repo (kept locally as a gitignored `Design system/` folder).

## Stack

- **Astro 6** with `output: "server"` and the **`@astrojs/cloudflare`** adapter.
- **Cloudflare Workers** for hosting; **Wrangler** for local preview and deploy.
- **Node 22+**, **TypeScript strict** mode.
- One stylesheet, `src/styles/global.css` — the design-system `--uwp-*` tokens and
  `.uwp-*` component classes, plus this site's page layout (`.site-*`, `.hero`,
  `.strip`, …). No CSS framework.
- Fonts (Google Fonts, via `@import` in `global.css`): **Imprima** + **Noto Sans**;
  Chinese pages fall through the same tokens to system CJK / 思源黑體.
- No UI framework (no React/Vue/Svelte) and no CSS framework (no Tailwind).

## Bilingual routing

Configured in [`astro.config.mjs`](astro.config.mjs):

| Locale  | Default? | URL prefix | Example        |
| ------- | -------- | ---------- | -------------- |
| `zh-TW` | ✅ yes   | none       | `/`, `/about/` |
| `en`    | no       | `/en/`     | `/en/`, `/en/about/` |

- `prefixDefaultLocale: false` → **zh-TW lives at the root**, English under `/en/`.
- `fallback: { en: "zh-TW" }` → an English route that doesn't exist yet falls back
  to its zh-TW equivalent.

`BaseLayout.astro` takes a `lang` prop (`"zh-TW"` | `"en"`), sets `<html lang>`,
and emits the `hreflang` alternates. `LangSwitcher.astro` links each page to its
counterpart in the other language; `Nav.astro` renders the locale-aware primary
nav (About · Contact).

## Directory structure

```
src/
  content/posts/          Empty for now — the posts collection + schema arrive later.
  layouts/BaseLayout.astro
  components/
    Nav.astro             Header: brand + primary nav + language switch.
    LangSwitcher.astro    Toggles zh-TW ⇄ en of the current page.
    Footer.astro          Footer nav + email/LinkedIn + language switch.
  pages/
    index.astro           zh-TW home     (/)
    about.astro           zh-TW about    (/about/)
    contact.astro         zh-TW contact  (/contact/)
    en/
      index.astro         English home   (/en/)
      about.astro         English about  (/en/about/)
      contact.astro       English contact(/en/contact/)
  styles/global.css       The one stylesheet (shared by both languages).
public/assets/brand/      Logo mark, wordmark, lockup, favicon (SVG).
```

## Run the dev server

```bash
npm install
npm run dev
```

Astro serves at <http://localhost:4321/>. Visit `/` for the Chinese site and
`/en/` for the English one.

## Deploy to Cloudflare Workers

```bash
npm run deploy
```

This runs `astro build` (emitting the Worker + static assets into `dist/`) and
then `wrangler deploy`. First-time setup:

1. `npx wrangler login` to authenticate with your Cloudflare account.
2. Worker settings live in [`wrangler.jsonc`](wrangler.jsonc) (name, compat date,
   assets binding).

To preview the built Worker locally before deploying:

```bash
npm run build
npm run preview   # wrangler dev, serving the built Worker
```

### Automated deploys (GitHub Actions)

Pushing to `main` deploys the site automatically via
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which runs the
same `npm run deploy` in CI. So merging a post PR into `main` publishes it — no
local deploy needed. The workflow can also be run on demand from the repo's
**Actions** tab (**Deploy to Cloudflare → Run workflow**).

It requires two **repository secrets** (Settings → Secrets and variables →
Actions):

| Secret                  | What it is                                        |
| ----------------------- | ------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | API token from the "Edit Cloudflare Workers" template (My Profile → API Tokens). |
| `CLOUDFLARE_ACCOUNT_ID` | The target account id (Workers & Pages → sidebar). |

Add both **before** the first push to `main`, or the deploy step fails for lack
of credentials. Keep the token private and rotate it in Cloudflare if it leaks.

### Build check on pull requests

Every pull request into `main` runs
[`.github/workflows/build-check.yml`](.github/workflows/build-check.yml), which
does `npm ci && npm run build` and stops there — no Cloudflare credentials, no
deploy. It fails the PR on anything the build rejects:

- a post that breaks the collection schema in
  [`src/content.config.ts`](src/content.config.ts) — an unknown `category`, a
  tag that isn't lowercase kebab-case, a `description` over 200 characters, a
  missing or unparseable field;
- a `translationKey` with no counterpart in the other language (the
  `validate-translations` integration);
- broken imports, bad frontmatter and component errors.

Both content checks read every post file regardless of `draft` or a future
`publishedAt`, so a post scheduled for next month is validated at PR time too —
even though it renders no page until its date arrives.

### Scheduling a post

A post goes live when a build runs *after* its `publishedAt`, so a finished post
can be merged ahead of time and publish itself:

1. Set `draft: false` and `publishedAt` to the future moment you want.
2. Merge to `main`. The deploy that follows builds the site *without* the post —
   `isLive()` in [`src/utils/i18n.ts`](src/utils/i18n.ts) filters out any post
   whose `publishedAt` has not arrived, across post pages, the archive,
   category and tag pages, related posts, RSS and the sitemap.
3. The scheduled builds above (09:17 / 13:17 / 21:17 Taipei) pick it up at the
   first slot past its `publishedAt`.

GitHub reads a workflow's `schedule` from the **default branch only**, so a
change to those times does nothing until it is merged into `main`.

So set `publishedAt` just before the slot you want:
`publishedAt: 2026-12-01T09:00:00+08:00` publishes at the 09:17 build on 1 Dec.
Expect a few minutes' drift on top — GitHub's scheduled runs are best-effort,
not punctual. To publish sooner, run **Actions → Deploy to Cloudflare → Run
workflow**; to publish immediately, give the post a past date.

`npm run dev` ignores the date and shows scheduled posts, so one can be previewed
without editing its `publishedAt` — an edit that, left behind, would publish the
post on the next build. `draft: true` still hides a post everywhere, dev included.

## Newsletter

Self-hosted, bilingual, double opt-in. Signup in D1, sending through Amazon
SES, and every issue also a permanent indexable page under `/newsletter/` —
which is the whole reason it is here rather than on a hosted platform.

The newsletter has **its own D1 database**, `newsletter-db`, bound as
`NEWSLETTER_DB` and reached through `getNewsletterDb()` (`src/db/index.ts`).
It is deliberately not the job tracker's `job-tracker-db`: the subscriber list
is personal data belonging to the public site, the tracker is a private side
project, and separate databases mean an export, a restore or a hand-written
`d1 execute` against one cannot reach the other. Schema lives in
`src/db/newsletter-schema.ts`, migrations in `migrations/newsletter/`.

### How an issue gets sent

Scheduling lives in the article's own frontmatter. There is no admin UI and
nothing to remember after merging: the field below is the whole of it.

1. **Write it.** Either a post with `newsletter: true` in its frontmatter
   (which keeps its own `/posts/<slug>/` URL), or an entry in
   `src/content/issues/` for something that is not an article — link roundups,
   short notes. See `src/content/issues/_template.*.md`.
2. **Say when to email it.** Add `newsletterSendAt` to **both** language
   files, with the Taipei offset:

   ```yaml
   newsletter: true
   newsletterSendAt: 2026-12-10T11:00:00+08:00
   ```

   **The presence of this field is what sends the issue.** Leave it out and
   the piece publishes to the site and the archive and no email is ever sent,
   which is the default for every post. No UTC arithmetic: YAML parses the
   offset, and the build writes UTC into the manifest.
3. **Merge to `main`.** The build publishes the issue's page, its email body
   (`/newsletter/email/<translationKey>.<lang>.json`) and the send manifest
   (`/newsletter/email/schedule.json`). `.github/workflows/deploy.yml` builds
   on every push plus 01:17 / 05:17 / 13:17 UTC.
4. **The cron tick does the rest.** `src/worker.ts` runs
   `runNewsletterTick()` every minute. It reconciles `campaigns` against the
   manifest, claims any campaign whose `scheduled_at` has passed, checks the
   page is live, materialises `deliveries` rows, and drains a batch.

Changing your mind, before the send starts:

| You do | What happens |
| --- | --- |
| edit `newsletterSendAt` | the campaign moves to the new time |
| delete `newsletterSendAt` | the campaign is cancelled |
| re-add it later | the campaign is revived at the new time |
| edit the article after it sent | nothing — a sent campaign is never touched again |

### One-time: the `source` column

`newsletterSendAt` does nothing until `campaigns.source` exists. The deploy
workflow never applies migrations, so apply it yourself, once per environment,
**before** relying on frontmatter scheduling:

```powershell
npx wrangler d1 migrations apply newsletter-db --remote
```

That applies `migrations/newsletter/0001_charming_doctor_strange.sql`, a single
`ALTER TABLE ... ADD source text DEFAULT 'manual' NOT NULL`. Until it runs, the
reconciler's queries error, the tick logs it and carries on, and existing
hand-written campaigns keep sending exactly as before.

### Reconciliation, and what it refuses to do

`reconcileSchedule()` in `src/lib/newsletter/tick.ts` is the only thing that
writes a send time into the database, and it is a **reconciler**, not a hook
fired at publish time: every minute it reads the whole desired state and makes
the table match. A missed build, a Worker restart or a replayed deploy all
converge on the same place, because there is no event to lose. The decisions
themselves are a pure function in `src/lib/newsletter/schedule.ts`, which is
what `scripts/check-newsletter.mjs` exercises.

What it will not do, each one deliberate:

- **Touch a campaign a human wrote.** `campaigns.source` is `"frontmatter"`
  for a row the reconciler created and `"manual"` for anything else — and
  `"manual"` is the column **default**, so every row written by a
  hand-rolled `d1 execute`, and every row that predates this column, is safe
  from it. Hand-written rows still work exactly as before.
- **Touch a campaign that is `sending` or `sent`.** Mail in flight cannot be
  rescheduled and sent mail cannot be unsent, so fixing a typo in the article
  a month later changes nothing. The `UPDATE`s re-check the status in their
  `WHERE` clause, so even a campaign that starts sending *between* the read
  and the write is left alone.
- **Send on a time more than 24h in the past** (`STALE_SEND_GRACE_MS`). A
  build running late should still send — a few hours late is better than not
  at all — but a back-dated article, a typo'd year or an old file restored
  from git must never mail the list. Past the grace period the entry is
  ignored and logged.
- **Act on a manifest it cannot fetch or parse.** A missing
  `schedule.json` means a broken or old build, never "the content now asks
  for nothing". Cancelling the week's send because an asset 404'd would be the
  worst available reading of an ambiguous signal.

A conflicting or one-sided `newsletterSendAt` (set in zh-TW but not en, or two
different times) is a **build error**, from the `validate-translations`
integration — a campaign sends the translation pair, so an ambiguous time has
no sensible winner.

### Two schedulers, and the race between them

**GitHub Actions publishes the page; the Worker's cron sends the email.** They
know nothing about each other, so a campaign scheduled too close to a build —
or a build that runs late, which GitHub makes no promise about — would email
everyone a link to a 404.

Frontmatter scheduling closes this by construction: the manifest is produced
by the same build as the page and the email body, so a campaign created from
it cannot exist before the page does. There is nothing to time.

Two defences remain, and they still matter for a hand-written campaign row:

- the tick `HEAD`s the issue's page and refuses to send on anything but a 200,
  releasing the campaign so a later tick retries. The send slides; nothing
  breaks.
- schedule 15–20 minutes *after* a build slot.

For the intended Wednesday 11:00 Taipei slot:

```
Wed 01:00 UTC  (09:00 Taipei)  post publishedAt
Wed 01:17 UTC  (09:17 Taipei)  build -> page, email body and schedule.json live
Wed 03:00 UTC  (11:00 Taipei)  newsletterSendAt -> tick sends
```

Cron is UTC-only. Taiwan has no DST, so these stay correct year-round.

### Scheduling from the admin

`/admin/newsletter` lists every published issue. Set a time and (optionally)
warm-up tiers, and it writes a `source: "manual"` campaign row — the same kind
as the hand-written insert below, so the reconciler leaves it alone. You can
move or cancel it until the tick claims it, send a `[TEST]` copy to one
address, and preview the email. Issues with `newsletterSendAt` in their file
are shown read-only (the build owns them), and sent or sending issues are
locked. Results stay on `/admin/campaigns`.

**Take over in admin.** An issue whose file has `newsletterSendAt` is scheduled
by the build, so its card is read-only. **Take over in admin** removes that
line from each language's file, by a commit to `main` or, with the **Open a
PR** checkbox on, by a pull request. When the change deploys, the build cancels
the send it had pending, and the card then shows the schedule form. Nothing is
sent in between, but the old send time is gone, so schedule a new one. It is
refused once the issue is sending or sent. Needs the same `GITHUB_TOKEN` as
editing (below).

### Editing from the admin

**Edit text** on a card opens `/admin/newsletter/edit`: title, email subject,
description, TL;DR and body, with a live preview of the email (the real email
layout, rendered in the browser) and **Send test** for the unsaved draft.
**Save to git** commits the Markdown file to `main` through the GitHub API, so
git stays the source of truth. The push triggers `deploy.yml`, and the page
shows the deploy's progress. The email body is built by that deploy, so the
old text is what sends until it finishes. Editing a campaign that is mid-send
is refused, and only the four fields above plus the body can be changed;
everything else in the frontmatter is carried through byte for byte.

The **Open a PR** switch in the editor's top bar (remembered per browser)
changes what Save does. Off, it commits to `main` and deploys at once. On, it
puts the edit on a new `newsletter-edit/...` branch and opens a pull request;
nothing deploys until you merge it, the build check runs first, and the page
follows the PR through merge and deploy. Editing is paused while that PR is
open, since the file versions on the page are then out of date. Saving both
languages together opens one PR.

### Email copy: wording for the email only

**Edit text** changes the blog post, and the email with it. To word the email
differently without touching the article, use **Email copy** on the card
(`/admin/newsletter/email-copy`). It keeps the wording in a file of its own,
`src/content/emails/<translationKey>.<lang>.md`:

```markdown
---
translationKey: "why-ltem"
lang: "en"
source: "posts"        # or "issues"
subject: "An email-only subject"
title: "An email-only headline"
description: "Inbox preview line."
tldr: "Email-only summary."
---

Optional intro in Markdown, shown under the headline.
```

Every field is optional and a blank one falls back to the blog post's, so a
copy can change just the subject, or just add an intro. The body is an
**intro**: the email shows the headline, your intro, a light grey divider, the
TL;DR and then the whole post. It never replaces the article. The build applies a copy
only when it builds the email body (`/newsletter/email/*.json`); pages, the
archive and feeds never read it, so it cannot change what the blog shows. A
copy that points at no newsletter post or issue (a typo in the key, a draft,
a post without `newsletter: true`) fails the build rather than silently
emailing the blog's wording. The editor shows the live email preview, sends a
test of the unsaved copy, and supports the same **Open a PR** switch. Saving
every field blank removes the file. Like any edit, it reaches the email after
the deploy that follows the save.

The **Email subject** field in **Edit text** (`newsletterSubject`) still works
and is the fallback when a copy sets no subject of its own.

One-time setup, so saving works (previewing and test sends do not need it):

```bash
npx wrangler secret put GITHUB_TOKEN
```

Use a fine-grained token limited to this repository with **Contents: read and
write**, plus **Pull requests: read and write** if you use the Open a PR switch
and **Actions: read** for deploy progress. `NEWSLETTER_EDIT_BRANCH` (default `main`) and `GITHUB_REPO` (default
this repository) can be set as variables if needed.

### Sending one by hand

Still supported, and still the way to send to a subset of warm-up tiers (which
frontmatter has no field for). Insert a row and leave `source` alone — it
defaults to `manual`, which is what keeps the reconciler off it:

```bash
npx wrangler d1 execute newsletter-db --remote --command   "INSERT INTO campaigns (id, translation_key, collection, status, scheduled_at, target_tiers, created_at, updated_at)    VALUES ('2026-12-10-my-slug', 'my-translation-key', 'posts', 'scheduled', '2026-12-10T03:00:00Z', '[1]', datetime('now'), datetime('now'));"
```

A manual row **wins** over frontmatter for the same issue: the reconciler sees
a key it does not own, logs that it is leaving it alone, and creates nothing.
That is what stops the two from double-sending.

To see where anything stands:

```bash
npx wrangler d1 execute newsletter-db --remote --command   "SELECT id, source, status, scheduled_at, sent_at FROM campaigns ORDER BY created_at DESC LIMIT 10;"
```

### Why the email body is built, not rendered at send time

The Workers **free** plan allows **10 ms of CPU** and **50 external
subrequests** per invocation. Rendering Markdown, inlining styles and deriving
a plain-text alternative once per recipient would never fit. So it happens once
per language at build time, and the only per-recipient work left is one string
replace for that subscriber's unsubscribe footer. The body is fetched through
the `ASSETS` binding — an internal subrequest, which does not count against
the 50.

`NEWSLETTER_BATCH_SIZE` in `src/lib/newsletter/tick.ts` is **15**,
deliberately conservative. `observability` is on, so raise it against measured
CPU per tick rather than by guessing. On the paid plan (30 s CPU, 10,000
subrequests) it can go to several hundred and a send finishes in one tick.

### Two independent lists, never a fallback

zh-TW and en are separate lists, not translations of one send — the same
reasoning as the two RSS feeds (see `src/utils/feed.ts`). A campaign covers the
translation *pair*, and if one language has no published counterpart the sender
**skips** it rather than falling back. Sending Chinese to the English list is
the one failure mode here that actually costs subscribers.

`subscribers.lang` is always a guess until the subscriber says otherwise:
resolved server-side from the signup page's path (never from the posted `lang`
field, which is user input), and `lang_source` records which. Every email
footer carries a preferences link, which is how a guess gets corrected.

### The NEWSLETTER_PUBLIC flag

`src/utils/flags.ts` holds `NEWSLETTER_PUBLIC`. It is now `true`; the commit
that flipped it is the record of when the newsletter went public.

While it is `false`, the header subscribe button, the homepage entry and the
in-post signup form do not render, the archive pages are `noindex, nofollow`,
and the newsletter and privacy routes are left out of the sitemap and
commented out of `public/llms.txt`. The routes themselves still work, so the
whole signup → confirm → send → unsubscribe loop can be exercised by
visiting `/newsletter/` directly.

Why it existed: in the SES sandbox, mail is only delivered to verified
addresses, so a visitor who signed up would have been told to check their
inbox and would have received nothing. SES has production access in
`ap-southeast-2`, so that no longer applies.

Setting it back to `false` is the kill switch if sending has to stop. Do it
together with re-commenting the two blocks in `public/llms.txt` marked
`NEWSLETTER (add back when ...)` — a static file cannot read the flag.

### Before the first real send

These are not optional:

- [ ] SES domain verified (DKIM), custom MAIL FROM on `bounce.` with exactly
      one MX, SPF, DMARC
- [x] SES **production access** granted — `ap-southeast-2`, confirmed
      2026-12-09 (50,000/day, 14/sec; the sandbox is 200/day to verified
      addresses only)
- [ ] `hello@` and `unsubscribe@` routed to a real inbox via Cloudflare Email
      Routing
- [x] **The SNS webhook live and tested** — confirmed 2026-12-09, topic
      `ses-newsletter-events` in `ap-southeast-2`. Proven with the mailbox
      simulator: SES sent, the bounce arrived 0.8s later, and the address
      suppressed itself to `bounced` with the delivery marked to match.
      It has to stay working: without `/api/newsletter/ses-events`, hard
      bounces and complaints accumulate invisibly, every later send repeats
      them, and the rate mailbox providers judge the domain on climbs until
      SES suspends the account. See "Wiring up the SNS webhook" below before
      changing anything about it.
- [ ] SES account-level suppression list enabled, as a second net
- [x] Secrets set — **never in `wrangler.jsonc`, this repo is public**:
      ```
      npx wrangler secret put AWS_ACCESS_KEY_ID
      npx wrangler secret put AWS_SECRET_ACCESS_KEY
      npx wrangler secret put SES_REGION            # ap-southeast-2
      npx wrangler secret put SES_CONFIGURATION_SET # newsletter
      npx wrangler secret put TURNSTILE_SECRET_KEY
      ```
      With the AWS pair unset, sending degrades to `NoopMailer`, which logs
      instead of sending — so the whole flow is testable before SES exists.
      All five are set as of 2026-12-09, and enforcement is confirmed: a POST
      to the signup route with no Turnstile token is answered with a 400
      `signupBotCheck`, ahead of any database write or send.

      Order matters if these are ever rotated or set up again. Set
      `PUBLIC_TURNSTILE_SITE_KEY` (below) and deploy BEFORE
      `TURNSTILE_SECRET_KEY`: with the secret set and no site key in the page
      there is no token to check, and every signup is rejected. The reverse
      gap is the quiet one — with the secret unset `verifyTurnstile` returns
      `true` for everyone, so the widget renders, visitors solve it, and
      nothing checks the answer. The form has no bot protection beyond the
      honeypot, and each bot signup costs a real confirmation send whose
      bounce lands on the sending domain's reputation.

      `wrangler secret list` shows names only, never values, so confirm
      `SES_REGION` reads `ap-southeast-2` by overwriting it rather than by
      reading it back.
- [x] **`PUBLIC_TURNSTILE_SITE_KEY` set as a GitHub repository _variable_**
      (Settings -> Secrets and variables -> Actions -> Variables), not a
      secret: it is rendered into the page. `deploy.yml` passes it to the
      build, and `NewsletterForm.astro` defaults to it, so no call site has
      to pass it. Unset, the widget never renders and `verifyTurnstile` is
      skipped -- the form looks identical either way, which is why this is
      easy to miss. Copy `.env.example` to `.env` to render it locally.
- [x] `NEWSLETTER_PUBLIC` flipped to `true` (see src/utils/flags.ts) and the
      `llms.txt` blocks uncommented
- [ ] Warm up. A new domain sending to an imported list is the classic way to
      burn reputation. Use `warmup_tier` / `target_tiers`, newest signups
      first, and stop if tier 1 bounces above ~5% or draws any complaint.

### Wiring up the SNS webhook

Three steps, all in `ap-southeast-2`. Two of them fail silently, which is worth
knowing before rather than after.

1. **SNS -> Topics -> Create topic**, Standard, `newsletter-ses-events`.
2. **Create subscription** on that topic. Protocol **HTTPS**, endpoint
   `https://studiounfolding.cc/api/newsletter/ses-events`, and leave
   **raw message delivery OFF** -- raw delivery strips the SNS envelope that
   carries `Signature` and `SigningCertURL`, so every message would fail
   verification and be refused with a 403.
3. **SES -> Configuration sets -> `newsletter` -> Event destinations.** Bounce
   and Complaint at minimum; Delivery, Reject and Rendering failure cost
   nothing and are recorded without acting. Destination: the topic above.
   **Open and Click** are optional engagement tracking — check them too to
   see open/click counts on `/admin/campaigns`; SES then injects a tracking
   pixel and rewrites links automatically, no other setup needed. Skip them
   if that engagement data is not wanted (open tracking in particular is
   skewed: Apple Mail Privacy Protection fetches the pixel on every message,
   read or not).

The subscription confirms itself: the handshake is signature-verified, recorded
in `email_events`, and the `SubscribeURL` fetched, all inside the route. So
"Confirmed" in the console with nothing in `email_events` means the handshake
went somewhere else -- check the subscription's **Protocol** column, because
the dropdown does not default to HTTPS and an `EMAIL` subscription confirmed by
clicking a link in an inbox looks identical afterwards.

Proof it works is a row in the table, not a green console:

```
npx wrangler d1 execute newsletter-db --remote --command "SELECT type, created_at FROM email_events ORDER BY created_at DESC LIMIT 5;"
```

#### Why the Worker relabels the Content-Type

SNS posts `Content-Type: text/plain; charset=UTF-8` and sends no `Origin`
header. Astro turns on `security.checkOrigin` by default for
`output: "server"`, and that check refuses any POST carrying a Content-Type an
HTML form could have produced unless an `Origin` matches the site -- so every
notification was rejected with "Cross-site POST form submissions are forbidden"
*before* the route ran. Nothing reached the handler, nothing was logged by it,
and the subscription sat at "Pending confirmation" with no explanation.

`src/worker.ts` therefore relabels the Content-Type as JSON for that one path
(see `needsJsonRelabel` in `src/lib/newsletter/sns.ts`, which the checks cover).
The site-wide check stays on, because it still guards the signup and
preferences forms. Nothing is weakened: this endpoint's real defence is RSA
signature verification against the SNS signing certificate, which an `Origin`
header could never provide, and it holds a session for nobody.

### Journey map emails

`POST /api/map-email/send` emails someone their map from
app.studiounfolding.cc (repo `journey-map`), with one optional reminder 5 days
later. The code is in `src/lib/map-email/`; the emailed links open
`/map-email/`. It uses the newsletter's SES, Turnstile and `SESSION_SECRET`
secrets, and needs migration `0010_add_map_emails` applied before it can send:

```
npx wrangler d1 migrations apply newsletter-db --remote
```

How people answered the reminder:

```
npx wrangler d1 execute newsletter-db --remote --command "SELECT answer, count(*) FROM map_emails WHERE reminder = 'sent' GROUP BY answer;"
```

### Splitting the newsletter out of job-tracker-db

A one-time move, needed once per environment. The newsletter's four tables
(`subscribers`, `campaigns`, `deliveries`, `email_events`) started life inside
`job-tracker-db`; they now live in `newsletter-db`. Nothing is dropped until
the copy has been checked.

`newsletter-db` already exists in the Cloudflare account and its
`database_id` is committed in `wrangler.jsonc`, so there is nothing to create.
What remains:

```powershell
# 1. Create the tables, copy the rows, print the counts on both sides.
powershell -ExecutionPolicy Bypass -File scripts\split-newsletter-db.ps1

# 2. Deploy, so the Worker reads and writes the new database.
npm run deploy
```

Then check the live flow — sign up with a throwaway address, confirm, change
the language on the preferences page, unsubscribe — and only after that
reclaim the space in the old database:

```powershell
# DESTRUCTIVE. Drops the four tables from job-tracker-db.
npx wrangler d1 migrations apply job-tracker-db --remote
```

That last command applies `migrations/tracker/0002_drop_newsletter_tables.sql`.
There is no hurry: leaving the old tables in place costs nothing but a little
storage, and they are the fallback if anything about the copy looks wrong. The
deploy workflow never applies migrations, so this only ever happens when you
run it.

For local development, the same three steps with `--local` in place of
`--remote` — or just `npx wrangler d1 migrations apply newsletter-db --local`
and a fresh empty list.

### Importing from Substack

```bash
node scripts/import-substack.mjs ~/substack-export.csv --tiers 50,150,400
npx wrangler d1 execute newsletter-db --file=scripts/import-subscribers.sql --remote
```

It writes SQL rather than touching D1, so the statements can be read first.
Columns are located by matching the header row, since Substack's format
varies — if it cannot find one it prints the header and the candidate list.

Rows with a signup date are imported `active` with that date preserved as
consent evidence. Rows with **no** date, and role addresses (`info@`,
`support@`), are imported `pending` and are never sent to: there is no consent
to rely on. Former subscribers in the export are skipped. Re-running is safe
(`ON CONFLICT(email) DO NOTHING`), so it cannot resurrect anyone who has since
unsubscribed, bounced or complained.

The export carries no language, so everyone lands on zh-TW with
`lang_source = 'default'`. That is why the migration announcement should be
bilingual and lead with a "choose your language" link — the one email where
that is the right call.

### Previewing an email before sending

```bash
npm run build                                   # bodies are built, not live
node scripts/preview-email.mjs                  # list published issues
node scripts/preview-email.mjs <translationKey> # write HTML + text previews
node scripts/preview-email.mjs --confirm        # the double opt-in email
```

Writes to `preview/` (gitignored). It applies the same `personalize()` the
sender applies per recipient, so the output is byte-for-byte what a subscriber
receives apart from the token. A browser is a generous renderer — for anything
you are about to send to the whole list, mail one to yourself and look at it in
a real client.

Gmail clips a message over ~102 KB; the script prints the size.

### Checks

```bash
node scripts/check-newsletter.mjs
```

Smoke tests for the pure logic: language resolution, token shape,
bounce/complaint interpretation, the SNS certificate host check, the
Content-Type relabel the webhook depends on, the schedule reconciler's
decisions, and the email HTML→text conversion. Run it after touching
`src/lib/newsletter/`.

## Job Tracker

A private job search tracker lives at `/tracker/`. It uses **Cloudflare D1**
(SQLite) via **Drizzle ORM** and is English-only (outside the bilingual routing).

### Pages

- `/tracker/` — Dashboard with pipeline summary, stats, action items
- `/tracker/jobs/` — Jobs list (table + board view) with drag-and-drop, filter, sort, CSV export
- `/tracker/jobs/[id]/` — Job detail with edit mode, notes auto-save, events panel
- `/tracker/timeline/` — Reverse-chronological event feed with type filter and pagination

### Features

- Global search via **Cmd+K** / **Ctrl+K**
- Toast notifications for all actions
- Responsive: sidebar becomes bottom tab bar on mobile
- Drag-and-drop board with optimistic updates
- CSV export from the Jobs page

### Setup

1. Create the D1 database: `npx wrangler d1 create job-tracker-db`
2. Copy the returned `database_id` into `wrangler.jsonc` (replace `placeholder-replace-me`)
3. Apply the migrations: `npx wrangler d1 migrations apply job-tracker-db --local` (for local dev) or without `--local` for production — they come from `migrations/tracker/`, per `migrations_dir` in `wrangler.jsonc`
4. (Optional) Seed sample data: `npx wrangler d1 execute job-tracker-db --local --file=scripts/seed-tracker.sql`
5. Run `npm run dev` — visit `http://localhost:4321/tracker/`

### Database schema

Four tables managed by Drizzle ORM (`src/db/schema.ts`):
- `jobs` — company, role, status, salary, location, source, url, notes, tags
- `events` — job_id, type, title, description, date, reminder_at
- `contacts` — name, company, title, email, phone, linkedin_url
- `job_contacts` — many-to-many link between jobs and contacts

To regenerate migrations after schema changes: `npm run db:generate` (tracker)
or `npm run db:generate:newsletter` (newsletter). Each writes to its own folder
under `migrations/`, so the two databases never share a migration.

## Translation status

Both languages currently carry **complete, hand-written copy** — the English
pages are real content, not placeholders. If a new page is ever added zh-first,
wrap the not-yet-translated English in a `[TRANSLATE: …]` marker so it's easy to
grep for later. There are **no `[TRANSLATE:]` markers in the repo today.**

## To do before going live

- **Contact form** falls back to a `mailto:` link (no backend). Swap the form
  `action` for a static form handler (e.g. a Cloudflare Worker endpoint, Formspree)
  when deploying.
- The **About** page uses a temporary **"PH" monogram** in place of a headshot —
  drop a square photo into `public/assets/brand/` and wire it in.
- **`/privacy/` needs review.** It is a factual description of what
  `src/db/newsletter-schema.ts` actually stores, not a legal document — read it against
  個資法 / GDPR obligations before launch, and update it whenever the schema
  changes.
- **Newsletter:** work through the "Before the first real send" checklist
  above. The signup flow, archive and sender all work without AWS (sending
  degrades to a no-op that logs), so everything except delivery can be
  exercised first.
