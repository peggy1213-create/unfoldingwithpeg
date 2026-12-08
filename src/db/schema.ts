import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";

export const jobs = sqliteTable("jobs", {
  id: text("id").primaryKey(),
  company: text("company").notNull(),
  role: text("role").notNull(),
  status: text("status", {
    enum: [
      "saved",
      "applied",
      "interview",
      "offer",
      "accepted",
      "rejected",
      "withdrawn",
      "ghosted",
      "archived",
    ],
  })
    .notNull()
    .default("saved"),
  salary: text("salary"),
  location: text("location"),
  source: text("source"),
  url: text("url"),
  notes: text("notes"),
  tags: text("tags").default("[]"),
  created_at: text("created_at")
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
  updated_at: text("updated_at")
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
});

export const events = sqliteTable("events", {
  id: text("id").primaryKey(),
  job_id: text("job_id")
    .notNull()
    .references(() => jobs.id),
  type: text("type", {
    enum: [
      "applied",
      "phone_screen",
      "interview",
      "take_home",
      "offer",
      "follow_up",
      "rejection",
      "status_change",
      "note",
      "other",
    ],
  }).notNull(),
  title: text("title").notNull(),
  description: text("description"),
  date: text("date").notNull(),
  reminder_at: text("reminder_at"),
  created_at: text("created_at")
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
});

export const contacts = sqliteTable("contacts", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  company: text("company"),
  title: text("title"),
  email: text("email"),
  phone: text("phone"),
  linkedin_url: text("linkedin_url"),
  notes: text("notes"),
  created_at: text("created_at")
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
});

export const jobContacts = sqliteTable(
  "job_contacts",
  {
    job_id: text("job_id")
      .notNull()
      .references(() => jobs.id),
    contact_id: text("contact_id")
      .notNull()
      .references(() => contacts.id),
    relationship: text("relationship"),
  },
  (table) => [primaryKey({ columns: [table.job_id, table.contact_id] })],
);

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
//
// They share the `DB` binding with the job tracker above: one D1 database, and
// no overlap in table names.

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
      "other",
    ],
  }).notNull(),
  // The raw SNS message, verbatim, for auditing a suppression decision.
  payload_json: text("payload_json"),
  created_at: text("created_at")
    .notNull()
    .$defaultFn(() => new Date().toISOString()),
});
