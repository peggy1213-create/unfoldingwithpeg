/**
 * Turn a Substack subscriber export into SQL for the `subscribers` table.
 *
 *   node scripts/import-substack.mjs <export.csv> [--out scripts/import-subscribers.sql]
 *                                    [--tiers 50,150,400 | --tier N] [--dry-run]
 *
 * Then review the SQL and apply it the same way as the tracker seed:
 *
 *   npx wrangler d1 execute newsletter-db --file=scripts/import-subscribers.sql
 *   # add --remote to run it against production rather than the local replica
 *
 * It writes a file rather than talking to D1 directly on purpose: an import is
 * a one-shot, hard-to-undo operation on real people's addresses, so the
 * generated statements should be read by a human before they run. Nothing
 * happens until you execute the file.
 *
 * WHY WARM-UP TIERS
 * -----------------
 * `warmup_tier` buckets subscribers 1..4 by signup recency, and a campaign
 * targets a subset through `campaigns.target_tiers`. A newly verified sending
 * domain has no reputation, and a Substack list always contains addresses that
 * have gone stale since signup. Sending to everyone at once invites a bounce
 * spike on the very first campaign, which is what gets an SES account
 * throttled or suspended. Newest signups go in tier 1 because they are the
 * likeliest to remember subscribing and the least likely to be dead or to
 * report the mail as spam.
 *
 * WHY STATUSES DIFFER
 * -------------------
 * Rows that look like a genuine, dated signup are imported `active`. Rows with
 * no signup date, and shared mailboxes (info@, support@), are imported
 * `pending`: nobody at a role address consented to a personal newsletter, and
 * an undated row has no consent evidence at all. Pending rows are never sent
 * to, so they sit inert until a re-permission campaign invites them to opt in
 * properly.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID, randomBytes } from "node:crypto";

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const positional = argv.filter((a) => !a.startsWith("--"));
const flag = (name, fallback = undefined) => {
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const next = argv[i + 1];
  return next && !next.startsWith("--") ? next : true;
};

const inputPath = positional[0];
if (!inputPath) {
  console.error(
    "usage: node scripts/import-substack.mjs <export.csv> [--out FILE] [--tiers 50,150,400] [--dry-run]",
  );
  process.exit(1);
}

const outPath = flag("out", "scripts/import-subscribers.sql");
const dryRun = flag("dry-run", false) === true;
const tierSizes = String(flag("tiers", "50,150,400"))
  .split(",")
  .map((n) => Number.parseInt(n.trim(), 10))
  .filter((n) => Number.isInteger(n) && n > 0);

// ---------------------------------------------------------------------------
// CSV parsing
// ---------------------------------------------------------------------------

/**
 * Minimal RFC 4180 parser: quoted fields, embedded commas, doubled quotes,
 * and both line endings. Written out rather than taking a dependency, because
 * this script runs once and a subscriber list should not pass through code
 * nobody here has read.
 */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  // Strip a UTF-8 BOM, which Excel adds and which would otherwise become part
  // of the first header name.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      // Swallow the \n of a \r\n pair.
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      // Skip blank lines, including a trailing newline at end of file.
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }

  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }

  return rows;
}

/**
 * Find the column holding each thing we need.
 *
 * Substack's export format has changed over the years and differs between
 * free and paid publications, so columns are located by matching the header
 * row against candidate names rather than by position. An unrecognised header
 * is reported with the full list, so the fix is to add a candidate here.
 */
const COLUMN_CANDIDATES = {
  email: ["email", "email_address", "e-mail"],
  createdAt: [
    "created_at",
    "subscribed_at",
    "subscription_date",
    "signup_date",
    "start date",
    "date",
    "created",
  ],
  active: ["active_subscription", "is_active", "status", "subscribed"],
  // Newer exports carry a cancel date instead of an active flag: a value means
  // the person has left.
  cancelledAt: ["cancel date", "cancelled_at", "canceled_at"],
};

function findColumns(header) {
  const normalised = header.map((h) => h.trim().toLowerCase());
  const found = {};
  for (const [key, candidates] of Object.entries(COLUMN_CANDIDATES)) {
    const index = normalised.findIndex((h) => candidates.includes(h));
    if (index !== -1) found[key] = index;
  }
  return found;
}

// ---------------------------------------------------------------------------
// Email handling
// ---------------------------------------------------------------------------

/** Mirrors normalizeEmail() in src/lib/newsletter/email.ts. */
function normalizeEmail(raw) {
  return raw.trim().toLowerCase();
}

/** Mirrors isPlausibleEmail() in src/lib/newsletter/email.ts. */
function isPlausibleEmail(email) {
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
  if (
    !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(
      domain,
    )
  ) {
    return false;
  }
  const tld = domain.split(".").pop() ?? "";
  return tld.length >= 2 && /^[a-z]+$/.test(tld);
}

/** Mirrors ROLE_LOCAL_PARTS in src/lib/newsletter/email.ts. */
const ROLE_LOCAL_PARTS = new Set([
  "abuse", "admin", "administrator", "all", "billing", "contact", "everyone",
  "help", "hello", "hostmaster", "info", "mail", "marketing", "no-reply",
  "noreply", "office", "postmaster", "root", "sales", "security", "staff",
  "support", "team", "webmaster",
]);

function isRoleAddress(email) {
  return ROLE_LOCAL_PARTS.has(email.split("@")[0] ?? "");
}

/** base64url token, matching generateToken() in tokens.ts. */
function generateToken() {
  return randomBytes(32).toString("base64url");
}

function sqlString(value) {
  if (value === null || value === undefined) return "NULL";
  return `'${String(value).replace(/'/g, "''")}'`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const rows = parseCsv(readFileSync(inputPath, "utf8"));
if (rows.length < 2) {
  console.error(`${inputPath}: no data rows found`);
  process.exit(1);
}

const [header, ...dataRows] = rows;
const columns = findColumns(header);

if (columns.email === undefined) {
  console.error(
    `Could not find an email column. Header row was:\n  ${header.join(" | ")}\n` +
      `Add the right name to COLUMN_CANDIDATES.email in this script.`,
  );
  process.exit(1);
}

console.log(`Header: ${header.join(" | ")}`);
console.log(
  `Columns found: ${Object.entries(columns)
    .map(([k, v]) => `${k}=${header[v]?.trim()}`)
    .join(", ")}`,
);
if (columns.createdAt === undefined) {
  console.warn(
    "! No signup-date column found. Every row will be imported as `pending`,\n" +
      "  because without a date there is no evidence of consent.",
  );
}

const seen = new Map();
const skipped = { invalid: 0, duplicate: 0, unsubscribed: 0 };

for (const row of dataRows) {
  const email = normalizeEmail(row[columns.email] ?? "");
  if (!isPlausibleEmail(email)) {
    skipped.invalid++;
    continue;
  }

  // Substack marks a former subscriber in the export. Importing one as active
  // would mail somebody who already left, which is both wrong and a complaint
  // waiting to happen.
  if (columns.active !== undefined) {
    const value = (row[columns.active] ?? "").trim().toLowerCase();
    if (["false", "0", "no", "unsubscribed", "inactive"].includes(value)) {
      skipped.unsubscribed++;
      continue;
    }
  }

  if (
    columns.cancelledAt !== undefined &&
    (row[columns.cancelledAt] ?? "").trim() !== ""
  ) {
    skipped.unsubscribed++;
    continue;
  }

  const rawDate =
    columns.createdAt !== undefined ? (row[columns.createdAt] ?? "").trim() : "";
  const parsed = rawDate ? new Date(rawDate) : null;
  const consentAt =
    parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : null;

  if (seen.has(email)) {
    // Keep the earliest signup: it is the real consent date.
    const existing = seen.get(email);
    if (consentAt && (!existing.consentAt || consentAt < existing.consentAt)) {
      existing.consentAt = consentAt;
    }
    skipped.duplicate++;
    continue;
  }

  seen.set(email, { email, consentAt, role: isRoleAddress(email) });
}

// Newest first, so tier 1 is the most recent cohort. Rows with no date sort
// last, which is right: they are also the ones imported `pending`.
const subscribers = [...seen.values()].sort((a, b) => {
  if (a.consentAt && b.consentAt) return b.consentAt.localeCompare(a.consentAt);
  if (a.consentAt) return -1;
  if (b.consentAt) return 1;
  return 0;
});

// Assign tiers from the --tiers boundaries; everything past the last boundary
// falls into the final tier.
const boundaries = [];
let running = 0;
for (const size of tierSizes) {
  running += size;
  boundaries.push(running);
}

// --tier N puts every row in one tier. Use a tier no form signup has (form
// signups are tier 1), and a campaign with target_tiers "[N]" reaches the
// Substack list only.
const fixedTier = Number.parseInt(String(flag("tier", "")), 10);

function tierFor(index) {
  if (Number.isInteger(fixedTier) && fixedTier > 0) return fixedTier;
  for (let t = 0; t < boundaries.length; t++) {
    if (index < boundaries[t]) return t + 1;
  }
  return boundaries.length + 1;
}

const now = new Date().toISOString();
const statements = [];
const tierCounts = {};
let activeCount = 0;
let pendingCount = 0;

subscribers.forEach((sub, index) => {
  // No consent date, or a shared mailbox -> pending, never mailed until they
  // opt in themselves.
  const status = sub.consentAt && !sub.role ? "active" : "pending";
  if (status === "active") activeCount++;
  else pendingCount++;

  const tier = tierFor(index);
  tierCounts[tier] = (tierCounts[tier] ?? 0) + 1;

  statements.push(
    `INSERT INTO subscribers (` +
      `id, email, lang, lang_source, status, source, confirm_token, ` +
      `confirmed_at, unsubscribe_token, consent_source, consent_at, ` +
      `warmup_tier, imported_at, ip_hash, user_agent, created_at, updated_at` +
      `) VALUES (` +
      [
        sqlString(randomUUID()),
        sqlString(sub.email),
        // Substack's export carries no language. Everyone starts on zh-TW with
        // lang_source 'default' — an explicit record that this is a guess, not
        // a preference. The migration announcement is bilingual for exactly
        // this reason, and its "choose your language" link is what corrects it
        // (setting lang_source to 'user').
        sqlString("zh-TW"),
        sqlString("default"),
        sqlString(status),
        sqlString("substack-import"),
        // No confirm_token: an imported row is not a pending signup awaiting a
        // click, and getStalePending() deliberately ignores rows without one.
        "NULL",
        // confirmed_at mirrors the Substack signup for an active row: that IS
        // when they confirmed, on the old platform.
        status === "active" ? sqlString(sub.consentAt) : "NULL",
        sqlString(generateToken()),
        sqlString("substack_import"),
        sqlString(sub.consentAt),
        String(tier),
        sqlString(now),
        "NULL",
        "NULL",
        sqlString(sub.consentAt ?? now),
        sqlString(now),
      ].join(", ") +
      `) ON CONFLICT(email) DO NOTHING;`,
  );
});

const sql = [
  `-- Substack import generated ${now}`,
  `-- Source: ${inputPath}`,
  `--`,
  `-- Apply with:`,
  `--   npx wrangler d1 execute newsletter-db --file=${outPath}`,
  `--   (add --remote for production)`,
  `--`,
  `-- ${subscribers.length} subscribers: ${activeCount} active, ${pendingCount} pending.`,
  `-- Warm-up tiers: ${Object.entries(tierCounts)
    .map(([t, c]) => `tier ${t} = ${c}`)
    .join(", ")}`,
  `--`,
  `-- ON CONFLICT(email) DO NOTHING means re-running this is safe and will not`,
  `-- resurrect anyone who has since unsubscribed, bounced or complained.`,
  ``,
  ...statements,
  ``,
].join("\n");

console.log("");
console.log(`Parsed      : ${dataRows.length} rows`);
console.log(`Importing   : ${subscribers.length}`);
console.log(`  active    : ${activeCount}`);
console.log(`  pending   : ${pendingCount}  (no signup date, or a role address)`);
console.log(`Skipped     :`);
console.log(`  invalid   : ${skipped.invalid}`);
console.log(`  duplicate : ${skipped.duplicate}`);
console.log(`  former    : ${skipped.unsubscribed}`);
console.log("");
console.log(
  `Warm-up tiers: ${Object.entries(tierCounts)
    .map(([t, c]) => `tier ${t} = ${c}`)
    .join(", ")}`,
);

if (dryRun) {
  console.log("\n--dry-run: no file written.");
} else {
  writeFileSync(outPath, sql, "utf8");
  console.log(`\nWrote ${outPath} — review it, then run:`);
  console.log(`  npx wrangler d1 execute newsletter-db --file=${outPath}`);
}
