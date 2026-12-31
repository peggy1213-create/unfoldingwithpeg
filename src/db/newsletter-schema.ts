import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";

// ===========================================================================
// Newsletter
// ===========================================================================
//
// Four tables behind the newsletter at /newsletter/ (see README):
//
//   subscribers   one row per email address, per-language, double opt-in
//   campaigns     one row per issue to send — keyed on a translationKey, so a
//                 single campaign covers the zh-TW and en versions of an issue
//   deliveries    one row per (campaign, subscriber) — the send ledger, which
//                 is what makes sending idempotent and resumable
//   email_events  raw SES/SNS notifications, kept for audit
//   admin_emails  one-off emails sent from /admin/email, not through the
//                 subscriber list — immediate or scheduled for later
//
// They live in their own D1 database, bound as `NEWSLETTER_DB` and reached
// through getNewsletterDb() — NOT the `DB` binding the job tracker uses. The
// two are separate on purpose: the subscriber list is personal data belonging
// to the public site, the tracker is a private side project, and keeping them
// apart means an export, a restore or a `d1 execute` against one cannot touch
// the other. Their migrations are generated and applied separately too; see
// drizzle.newsletter.config.ts and migrations/newsletter/.

export const subscribers = sqliteTable(
  "subscribers",
  {
    id: text("id").primaryKey(),
    // Always stored lowercased and trimmed — see normalizeEmail() in
    // src/lib/newsletter/email.ts. UNIQUE, so a double signup is an upsert
    // rather than a duplicate send.
    email: text("email").notNull().unique(),
    // Which language's issues this subscriber receives. There is no "both":
    // each language is an independent list, mirroring the two RSS feeds (see
    // the rationale in src/utils/feed.ts).
    lang: text("lang", { enum: ["zh-TW", "en"] })
    .notNull()
    .default("zh-TW"),
    // How `lang` was decided. "page" = the locale of the signup form's page,
    // "header" = Accept-Language fallback, "default" = neither was usable (every
    // Substack import lands here), "user" = they chose it on the preferences
    // page. Lets a later query separate stated preferences from guesses.
    lang_source: text("lang_source", {
    enum: ["page", "header", "default", "user"],
    })
    .notNull()
    .default("default"),
    // "pending" until the confirmation link is clicked (double opt-in); only
    // "active" rows are ever sent to. The three terminal states are distinct on
    // purpose: "unsubscribed" is the subscriber's choice, "bounced" and
    // "complained" are forced by SES feedback and must never be re-subscribed
    // by an import.
    status: text("status", {
    enum: ["pending", "active", "unsubscribed", "bounced", "complained"],
    })
    .notNull()
    .default("pending"),
    // Where the signup came from: a page path ("/posts/why-astro/"), or
    // "substack-import".
    source: text("source"),
    // Single-use, cleared on confirmation.
    confirm_token: text("confirm_token"),
    confirmed_at: text("confirmed_at"),
    // Permanent and never rotated: it is embedded in the List-Unsubscribe header
    // of every email ever sent, so a link in a two-year-old issue must still
    // work. Also the key for the preferences page.
    unsubscribe_token: text("unsubscribe_token").notNull().unique(),
    // Optional exit feedback, captured on the unsubscribe page at the moment
    // someone leaves — never required, since asking for a reason must not
    // become friction on the way out. `unsubscribe_reason` is a closed set for
    // reporting; `unsubscribe_note` is whatever they typed. Both null for the
    // vast majority of unsubscribes (one-click providers never send them) and
    // for anyone who unsubscribed before this existed.
    unsubscribe_reason: text("unsubscribe_reason", {
      enum: ["too_many_emails", "not_relevant", "never_signed_up", "other"],
    }),
    unsubscribe_note: text("unsubscribe_note"),
    // Consent evidence. `consent_source` distinguishes a signup through the
    // site's own double opt-in from a Substack row, and `consent_at` carries
    // the original Substack signup date so the record survives the migration.
    consent_source: text("consent_source", {
    enum: ["form", "substack_import"],
    })
    .notNull()
    .default("form"),
    consent_at: text("consent_at"),
    // Send-order bucket, 1 (first) to 4 (last). Set at import to stage a
    // new-domain warm-up; a campaign targets a subset via campaigns.target_tiers.
    // Signups through the form get tier 1 — the list is already warm by then.
    warmup_tier: integer("warmup_tier").notNull().default(1),
    imported_at: text("imported_at"),
    // SHA-256 of the signup IP, not the IP itself: enough to show consent came
    // from somewhere plausible and to spot abuse, without storing the address.
    ip_hash: text("ip_hash"),
    user_agent: text("user_agent"),
    created_at: text("created_at")
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
    updated_at: text("updated_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    // The enqueue query: "active subscribers in this language, in these
    // warm-up tiers".
    index("subscribers_status_lang_tier").on(
      table.status,
      table.lang,
      table.warmup_tier,
    ),
    // Confirmation-link lookup. `unsubscribe_token` needs no index of its own:
    // its UNIQUE constraint already provides one.
    index("subscribers_confirm_token").on(table.confirm_token),
  ],
);

export const campaigns = sqliteTable("campaigns", {
  id: text("id").primaryKey(),
  // The `translationKey` of the post or issue this campaign sends. Keyed on
  // the translation pair rather than one entry id, because one campaign sends
  // both languages — and the "validate-translations" integration already
  // guarantees at build time that a key exists in both.
  translation_key: text("translation_key").notNull(),
  // Which collection the key lives in, so the sender knows where to look.
  collection: text("collection", { enum: ["posts", "issues"] })
    .notNull()
    .default("posts"),
  // Subject lines per language. Either may be null, in which case the sender
  // falls back to the entry's own title.
  subject_zh: text("subject_zh"),
  subject_en: text("subject_en"),
  // "scheduled" is the only state the cron tick will claim, and it claims via
  // a conditional UPDATE so two overlapping ticks cannot both take it.
  status: text("status", {
    enum: ["draft", "scheduled", "sending", "sent", "canceled"],
  })
    .notNull()
    .default("draft"),
  // ISO 8601 UTC. The tick sends when this has passed AND the issue's page is
  // live (see isIssueLive() in src/lib/newsletter/tick.ts) — the page is built
  // by GitHub Actions, on a different schedule from this Worker's cron.
  scheduled_at: text("scheduled_at"),
  // JSON array of warmup tiers to send to, e.g. "[1]" or "[1,2,3,4]".
  // NULL means every tier.
  target_tiers: text("target_tiers"),
  // Who put this row here.
  //
  //   "frontmatter" - reconciled from an issue's `newsletterSendAt`, via the
  //                   build-time manifest at /newsletter/email/schedule.json.
  //                   The reconciler owns these: it moves one whose time
  //                   changed and cancels one whose field was removed.
  //   "manual"      - written by hand (a `wrangler d1 execute`). The
  //                   reconciler never touches these, which is why the
  //                   DEFAULT matters: every row that predates this column,
  //                   and every row inserted by a statement that does not
  //                   mention it, is manual and therefore safe from
  //                   auto-cancellation.
  source: text("source", { enum: ["frontmatter", "manual"] })
    .notNull()
    .default("manual"),
  sent_at: text("sent_at"),
  // Denormalised counts, written when the campaign finishes.
  stats_json: text("stats_json"),
  created_at: text("created_at")
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
  updated_at: text("updated_at")
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
});

export const deliveries = sqliteTable(
  "deliveries",
  {
    id: text("id").primaryKey(),
    campaign_id: text("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    subscriber_id: text("subscriber_id")
      .notNull()
      .references(() => subscribers.id),
    // Copied from the subscriber at enqueue time rather than joined at read
    // time, so per-language stats are a GROUP BY and a subscriber who later
    // switches language does not rewrite history.
    lang: text("lang", { enum: ["zh-TW", "en"] }).notNull(),
    // SES's message id, the join key for anything arriving on the SNS webhook.
    ses_message_id: text("ses_message_id"),
    status: text("status", {
      enum: ["queued", "sent", "failed", "bounced", "complained"],
    })
      .notNull()
      .default("queued"),
    error: text("error"),
    sent_at: text("sent_at"),
    // First-touch only, from SES engagement tracking via the SNS webhook.
    // Null until the matching event arrives; never overwritten after that,
    // so a later re-open or re-click (Apple Mail Privacy Protection fires
    // these on every message, instantly, whether or not it was really
    // opened) does not keep shifting the timestamp.
    opened_at: text("opened_at"),
    clicked_at: text("clicked_at"),
    created_at: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  // One row per (campaign, subscriber). This is the constraint that makes a
  // retried or resumed batch safe: a second attempt to enqueue the same
  // recipient is rejected by the database rather than sending twice. It is a
  // UNIQUE INDEX and not a composite PRIMARY KEY because the table already has
  // a single-column `id` primary key (SQLite allows only one), and `id` is
  // what the SNS webhook and the admin UI address a row by.
  (table) => [
    uniqueIndex("deliveries_campaign_subscriber").on(
      table.campaign_id,
      table.subscriber_id,
    ),
    // The tick's hot path: "the next N queued rows of this campaign".
    index("deliveries_campaign_status").on(table.campaign_id, table.status),
  ],
);

export const adminEmails = sqliteTable(
  "admin_emails",
  {
    id: text("id").primaryKey(),
    // JSON array of `AdminRecipient` (lib/admin/queries.ts): `{to, vars}`,
    // where `vars` fills that recipient's `{{Variable}}` placeholders —
    // empty for a plain broadcast, one row per entry from a Google Sheet
    // for a personalized send (lib/admin/google-sheets.ts). A row written
    // before personalization existed stores plain strings instead, which
    // normalizeRecipients() still reads correctly. Always sent as individual
    // messages — one `mailer.send()` call per recipient — never a single
    // email with several `To`/`Cc` addresses, so recipients never see each
    // other's address.
    recipients: text("recipients").notNull(),
    subject: text("subject").notNull(),
    // Plain text the recipient typed, with any `{{Variable}}` placeholders
    // left unresolved; src/lib/admin/send-email.ts renders it into the
    // branded HTML (and a matching plain-text part) at send time, not at
    // creation time, so there is one render path for an immediate
    // send and a scheduled one.
    body: text("body").notNull(),
    // "scheduled" is the only state the cron tick will claim, via a
    // conditional UPDATE — same pattern as campaigns.status. Unlike
    // campaigns, there is no per-recipient ledger table: the recipient list
    // here is small (capped — see ADMIN_EMAIL_MAX_RECIPIENTS) and sent whole
    // within one tick, so "sending" only exists to protect against two
    // overlapping ticks, not to make a batch resumable.
    status: text("status", {
      enum: ["scheduled", "sending", "sent", "failed", "canceled"],
    })
      .notNull()
      .default("scheduled"),
    scheduled_at: text("scheduled_at").notNull(),
    // Per-recipient outcome once the send is attempted, e.g.
    // `[{"to":"a@x.com","ok":true},{"to":"b@x.com","ok":false,"error":"..."}]`.
    // Null until then.
    result_json: text("result_json"),
    created_at: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updated_at: text("updated_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    sent_at: text("sent_at"),
  },
  (table) => [
    // The tick's claim query: "scheduled rows whose time has passed", plus
    // reclaiming one stuck `sending` from a tick that was killed mid-send.
    index("admin_emails_status_scheduled_at").on(
      table.status,
      table.scheduled_at,
    ),
  ],
);

export const emailEvents = sqliteTable("email_events", {
  id: text("id").primaryKey(),
  // Not a foreign key: a notification can arrive for a message whose delivery
  // row was never written (a send that failed mid-flight), and losing the
  // event would lose the bounce.
  ses_message_id: text("ses_message_id"),
  type: text("type", {
    enum: [
      "bounce",
      "complaint",
      "delivery",
      "send",
      "reject",
      "rendering_failure",
      "delivery_delay",
      "subscription",
      "open",
      "click",
      "other",
    ],
  }).notNull(),
  // The raw SNS message, verbatim, for auditing a suppression decision.
  payload_json: text("payload_json"),
  created_at: text("created_at")
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
});

// ===========================================================================
// Quiz responses
// ===========================================================================
//
// Submissions from the public quizzes on the site, starting with the
// pre-workshop quiz at /manifestationquiz (see src/lib/quiz/manifestation.ts).
// They live in this database, not the tracker's, because like the subscriber
// list they are personal data belonging to the public site.
//
// Deliberately minimal: an optional nickname the participant chose (no email,
// no IP, no user agent), their answers stored as option labels, and the mode
// derived from Q4. Read and exported at /admin/quiz.

export const quizResponses = sqliteTable(
  "quiz_responses",
  {
    id: text("id").primaryKey(),
    // Which quiz this row answers, e.g. "manifestation-2026-12".
    quiz: text("quiz").notNull(),
    nickname: text("nickname"),
    q1: text("q1").notNull(),
    q2: text("q2").notNull(),
    q3: text("q3").notNull(),
    q4: text("q4").notNull(),
    q5: text("q5").notNull(),
    // 0–10, optional.
    q6: integer("q6"),
    // What they typed after choosing 「其他」 on Q1 / Q3, if anything.
    q1_other: text("q1_other"),
    q3_other: text("q3_other"),
    mode: text("mode").notNull(),
    created_at: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [index("quiz_responses_quiz_created").on(table.quiz, table.created_at)],
);

// ===========================================================================
// Checkup reports
// ===========================================================================
//
// One row per submission of the Learning Transfer Check
// (src/components/resources/TrainingCheckupTool.astro). Unlike quizResponses
// above, this one DOES carry an email address: the whole point is a
// "view your report again" link mailed to the person who answered, so the
// token here is a credential (same shape as the newsletter's own tokens) and
// not just a row id.
//
// Deliberately NOT a foreign key to `subscribers`: unsubscribing from the
// newsletter later must not break a link to a report someone already has
// saved or printed.

export const checkupReports = sqliteTable(
  "checkup_reports",
  {
    id: text("id").primaryKey(),
    // Unguessable — see src/lib/newsletter/tokens.ts generateToken(). This is
    // what the emailed link carries; anyone holding it can view that report,
    // the same trust model as the confirmation and unsubscribe links.
    token: text("token").notNull().unique(),
    email: text("email").notNull(),
    lang: text("lang", { enum: ["zh-TW", "en"] }).notNull(),
    course_name: text("course_name"),
    stakes: text("stakes", { enum: ["routine", "high"] })
      .notNull()
      .default("routine"),
    // 0–2 each, matching the quiz's own option scores.
    q1: integer("q1").notNull(),
    q2: integer("q2").notNull(),
    q3: integer("q3").notNull(),
    q4: integer("q4").notNull(),
    created_at: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [index("checkup_reports_email_created").on(table.email, table.created_at)],
);

// ===========================================================================
// Sign-in codes
// ===========================================================================
//
// The 6-digit codes that sign a subscriber in to members-only resources (see
// src/lib/auth/). One row per email address: asking again replaces the code.
// Only a keyed hash of the code is stored, never the code itself.

export const loginCodes = sqliteTable("login_codes", {
  email: text("email").primaryKey(),
  code_hash: text("code_hash").notNull(),
  // ISO 8601 UTC, like every other timestamp here.
  expires_at: text("expires_at").notNull(),
  // Wrong or right guesses against the current code.
  attempts: integer("attempts").notNull().default(0),
  sent_at: text("sent_at").notNull(),
  // Codes sent since `window_started_at`, to cap sends per day.
  sends: integer("sends").notNull().default(1),
  window_started_at: text("window_started_at").notNull(),
});

// ===========================================================================
// Inquiries
// ===========================================================================
//
// Submissions from the "work with me" form on the homepage (see
// src/components/InquiryForm.astro and src/pages/api/inquiry.ts). Every row is
// also emailed to Peggy; this table is the record in case that email is lost.
// Personal data, so it lives here beside the subscriber list, not in the
// tracker's database.

export const inquiries = sqliteTable(
  "inquiries",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    organization: text("organization"),
    // learning-design | facilitation | edtech | platform-dev | other
    topic: text("topic").notNull(),
    message: text("message").notNull(),
    lang: text("lang").notNull(),
    // Whether the notification email to Peggy was accepted by SES.
    notified: integer("notified").notNull().default(0),
    created_at: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [index("inquiries_created").on(table.created_at)],
);

// ===========================================================================
// Journey map emails
// ===========================================================================
//
// "Send me this map" on app.studiounfolding.cc (repo journey-map). One row per
// map emailed; see src/lib/map-email/. The picture itself is never stored.
//
// `email`, `topic` and `step` are kept only while a reminder is waiting to go
// out, and cleared once it is sent or cancelled. After 30 days `token` and
// `email_key` go too, which leaves an anonymous row: dates, language, answer.

export const mapEmails = sqliteTable(
  "map_emails",
  {
    id: text("id").primaryKey(),
    // In the emailed links that cancel the reminder or answer it.
    token: text("token").unique(),
    email: text("email"),
    // Keyed hashes of the address and the sender's IP, for the daily limits.
    // `ip_key` is cleared after a day.
    email_key: text("email_key"),
    ip_key: text("ip_key"),
    lang: text("lang", { enum: ["zh-TW", "en"] }).notNull(),
    topic: text("topic"),
    step: text("step"),
    // "none" when the reminder box was not ticked.
    reminder: text("reminder", {
      enum: ["none", "scheduled", "sending", "sent", "failed", "canceled"],
    }).notNull(),
    remind_at: text("remind_at"),
    answer: text("answer", { enum: ["tried", "partly", "not_yet"] }),
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
  },
  (table) => [
    index("map_emails_reminder").on(table.reminder, table.remind_at),
    index("map_emails_created").on(table.created_at),
  ],
);

// Addresses that must never get a map email again: someone asked, or the
// address bounced or complained. Only the keyed hash, not the address.
export const mapEmailBlocks = sqliteTable("map_email_blocks", {
  email_key: text("email_key").primaryKey(),
  created_at: text("created_at").notNull(),
});
