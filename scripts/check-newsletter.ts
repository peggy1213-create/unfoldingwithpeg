/**
 * Smoke tests for the newsletter's pure logic.
 *
 *   node --experimental-strip-types scripts/check-newsletter.ts
 *
 * Covers only the modules with no Astro or Workers imports, which is
 * deliberate: those are the ones where a silent mistake is dangerous rather
 * than merely visible.
 *
 *   - language resolution, because a forged `lang` field or a crafted Referer
 *     must not be able to move someone onto the wrong list
 *   - token shape, because a token is the only credential in this system
 *   - bounce/complaint interpretation, because suppressing too little gets the
 *     sending domain blocked and suppressing too much silently loses readers
 *   - the SNS signing-certificate host check, because a lookalike domain
 *     passing it would let anyone forge a complaint
 *   - the email HTML/text conversion, which runs at build time and is hard to
 *     eyeball
 *   - the schedule reconciler's decisions, because that is what turns a line
 *     of frontmatter into real email leaving for real people
 *
 * No test runner and no dependency: Node 22 (see package.json engines) strips
 * the types itself. Run it after touching anything under src/lib/newsletter/.
 */

import { isPlausibleEmail, normalizeEmail, isRoleAddress } from "../src/lib/newsletter/email.ts";
import { langFromReferer, langFromAcceptLanguage, parseLang } from "../src/lib/newsletter/lang.ts";
import { isWellFormedToken, generateToken, timingSafeEqual } from "../src/lib/newsletter/tokens.ts";
import { clientIpFrom, isValidIp } from "../src/lib/newsletter/client-ip.ts";
import { htmlToText, inlineEmailStyles } from "../src/lib/newsletter/inline-styles.ts";
import { interpretSesNotification, isTrustedCertUrl, needsJsonRelabel, SES_EVENTS_PATH } from "../src/lib/newsletter/sns.ts";
import { confirmUrl, unsubscribeUrl, unsubscribePageUrl, preferencesUrl } from "../src/lib/newsletter/strings.ts";
import { parseScheduleManifest, planScheduleReconcile, managedCampaignId, tiersToColumn, SCHEDULE_VERSION, type CampaignState } from "../src/lib/newsletter/schedule.ts";
import { validateScheduleInput, MIN_LEAD_MS } from "../src/lib/admin/newsletter-schedule.ts";
import { EMAIL_SPEC, applyEdits, parseDoc, type FieldSpec } from "../src/lib/admin/frontmatter-edit.ts";
import { GhError, deleteFile, getPrStatus, ghConfig, openEditPr, putFile } from "../src/lib/admin/github.ts";
import { buildIssueBodyHtml, buildIssueBodyText } from "../src/lib/newsletter/issue-body.ts";
import { applyEmailCopy, emailCopyKey } from "../src/lib/newsletter/email-copy.ts";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { enqueueDeliveries, countUnenqueued, cancelStaleQueued } from "../src/lib/newsletter/queries.ts";
import { join, resolve, dirname } from "node:path";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { cond ? pass++ : (fail++, console.log("  FAIL:", name)); };

const O = "https://studiounfolding.cc";

// --- email ---
ok("valid", isPlausibleEmail("a@b.co"));
ok("plus tag kept", normalizeEmail(" A+Tag@Ex.COM ") === "a+tag@ex.com");
ok("no at", !isPlausibleEmail("nope"));
ok("double dot", !isPlausibleEmail("a..b@c.com"));
ok("numeric tld", !isPlausibleEmail("a@b.c0"));
ok("1char tld", !isPlausibleEmail("a@b.c"));
ok("space", !isPlausibleEmail("a b@c.com"));
ok("role", isRoleAddress("info@x.com") && !isRoleAddress("peggy@x.com"));

// --- language (the security-relevant one) ---
ok("referer en", langFromReferer(`${O}/en/posts/x/`, O) === "en");
ok("referer zh", langFromReferer(`${O}/posts/x/`, O) === "zh-TW");
ok("referer /en exact", langFromReferer(`${O}/en`, O) === "en");
ok("referer /english not en", langFromReferer(`${O}/english/`, O) === "zh-TW");
ok("offsite rejected", langFromReferer("https://evil.com/en/", O) === null);
ok("garbage rejected", langFromReferer("not-a-url", O) === null);
ok("null rejected", langFromReferer(null, O) === null);
ok("accept-lang zh-CN maps zh-TW", langFromAcceptLanguage("zh-CN,zh;q=0.9") === "zh-TW");
ok("accept-lang q order", langFromAcceptLanguage("en;q=0.4,zh-TW;q=0.9") === "zh-TW");
ok("accept-lang en wins", langFromAcceptLanguage("en-GB,en;q=0.9") === "en");
ok("accept-lang star skipped", langFromAcceptLanguage("*") === null);
ok("accept-lang q=0 dropped", langFromAcceptLanguage("en;q=0") === null);
ok("parseLang rejects junk", parseLang("de") === null && parseLang("en") === "en");

// --- tokens ---
const tok = generateToken();
ok("token well formed", isWellFormedToken(tok));
ok("token urlsafe", /^[A-Za-z0-9_-]+$/.test(tok));
ok("token rejects path", !isWellFormedToken("../../etc/passwd"));
ok("token rejects sql", !isWellFormedToken("' OR 1=1--"));
ok("token rejects short", !isWellFormedToken("abc"));
ok("token rejects nonstring", !isWellFormedToken(42));
ok("timingSafe eq", timingSafeEqual("abc", "abc") && !timingSafeEqual("abc", "abd"));
ok("tokens unique", generateToken() !== generateToken());

// --- client IP ---
// The header is the only trusted source, and a missing one must be null
// rather than a thrown error: that throw was a 500 on every local signup.
const req = (headers: Record<string, string>) =>
  new Request("https://studiounfolding.cc/api/newsletter/subscribe", { headers });
ok("ipv4", isValidIp("203.0.113.9"));
ok("ipv4 octet > 255", !isValidIp("203.0.113.300"));
ok("ipv6", isValidIp("2001:db8::1"));
ok("ipv6 double elision", !isValidIp("2001::db8::1"));
ok("not an ip", !isValidIp("localhost"));
ok("empty not an ip", !isValidIp(""));
ok("header read", clientIpFrom(req({ "cf-connecting-ip": "203.0.113.9" })) === "203.0.113.9");
ok("header trimmed", clientIpFrom(req({ "cf-connecting-ip": " 203.0.113.9 " })) === "203.0.113.9");
ok("no header is null, not a throw", clientIpFrom(req({})) === null);
ok("junk header is null", clientIpFrom(req({ "cf-connecting-ip": "not-an-ip" })) === null);
ok(
  "x-forwarded-for ignored",
  clientIpFrom(req({ "x-forwarded-for": "203.0.113.9" })) === null,
);

// --- html/text ---
const h = `<p>Hi <a href="https://x.com">there</a></p><h2>Head</h2><ul><li>one</li><li>two</li></ul>`;
const txt = htmlToText(h);
ok("text keeps url", txt.includes("there (https://x.com)"));
ok("text underlines heading", txt.includes("Head\n----"));
ok("text bullets", txt.includes("- one") && txt.includes("- two"));
ok("text strips tags", !txt.includes("<"));
const inl = inlineEmailStyles(h);
ok("inlines p", /<p style="/.test(inl));
ok("inlines a", /<a href="https:\/\/x.com" style="/.test(inl));
ok("preserves existing style", inlineEmailStyles('<p style="color:red">x</p>').includes('style="color:red"'));
ok("self-closing hr kept", /<hr style="[^"]+" \/>/.test(inlineEmailStyles("<hr />")));
ok("pre>code no bg", inlineEmailStyles("<pre><code>x</code></pre>").includes("background:transparent"));

// --- SNS / SES ---
ok("permanent bounce suppresses", interpretSesNotification({
  notificationType: "Bounce", mail: { messageId: "m1" },
  bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: "A@B.com" }] },
}).suppress[0]?.email === "a@b.com");
ok("transient bounce does NOT suppress", interpretSesNotification({
  notificationType: "Bounce", mail: { messageId: "m2" },
  bounce: { bounceType: "Transient", bouncedRecipients: [{ emailAddress: "a@b.com" }] },
}).suppress.length === 0);
ok("complaint always suppresses", interpretSesNotification({
  notificationType: "Complaint", mail: { messageId: "m3" },
  complaint: { complainedRecipients: [{ emailAddress: "c@d.com" }] },
}).suppress[0]?.status === "complained");
ok("delivery is noop", interpretSesNotification({ notificationType: "Delivery", mail: { messageId: "m" } }).suppress.length === 0);
ok("cert url ok", isTrustedCertUrl("https://sns.us-east-1.amazonaws.com/x.pem"));
ok("cert lookalike rejected", !isTrustedCertUrl("https://notamazonaws.com/x.pem"));
ok("cert http rejected", !isTrustedCertUrl("http://sns.us-east-1.amazonaws.com/x.pem"));
ok("cert non-pem rejected", !isTrustedCertUrl("https://sns.us-east-1.amazonaws.com/x.js"));
ok("cert subdomain-suffix rejected", !isTrustedCertUrl("https://evil-amazonaws.com/x.pem"));

// --- Link targets ---
// Every URL put in front of a reader must resolve to a route that exists.
// The confirmation link shipped pointing at /api/newsletter/confirm, which
// was never a route — the page is /newsletter/confirm/. The email sent, the
// reader clicked, and got a 404. Nothing else catches this: the helper
// returns a plausible string, and the build never asks whether the path is
// real.
// Walk up from the working directory to the repo root. Not derived from
// import.meta.url: the runner bundles this file into a temp directory, so
// the module's own path says nothing about where the repo is.
function repoRoot(): string {
  let dir = resolve(process.cwd());
  for (let i = 0; i < 10; i++) {
    if (existsSync(join(dir, "astro.config.mjs"))) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  throw new Error("repo root not found — run this from inside the repository");
}
const ROOT = repoRoot();

/** The source file Astro would serve `path` from, or null if there is none. */
function routeFile(path: string): string | null {
  const clean = path.replace(/^\//, "").replace(/\/$/, "");
  const candidates = [
    `src/pages/${clean}.astro`,
    `src/pages/${clean}.ts`,
    `src/pages/${clean}/index.astro`,
  ];
  return candidates.find((c) => existsSync(join(ROOT, c))) ?? null;
}

const token = "x".repeat(40);
for (const [label, url] of [
  ["confirm", confirmUrl(token)],
  ["unsubscribe (header target)", unsubscribeUrl(token)],
  ["unsubscribe (page)", unsubscribePageUrl(token)],
  ["preferences", preferencesUrl(token)],
] as const) {
  const { pathname, searchParams } = new URL(url);
  ok(`${label} link resolves to a route`, routeFile(pathname) !== null);
  ok(`${label} link carries the token`, searchParams.get("token") === token);
}

// --- schedule reconciliation ---
// The dangerous module: every action it emits either sends email or stops a
// send. Each case below is something that must not go wrong in production.

const T0 = Date.parse("2026-12-10T03:00:00.000Z");
const HOUR = 3600_000;
const at = (h: number) => new Date(T0 + h * HOUR).toISOString();
const future = at(2);

const manifest = (sendAt: string, key = "k1") => [
  { translationKey: key, collection: "posts" as const, sendAt },
];
const row = (over: Partial<CampaignState> = {}): CampaignState => ({
  id: managedCampaignId("posts", "k1"),
  translation_key: "k1",
  collection: "posts",
  status: "scheduled",
  scheduled_at: future,
  target_tiers: null,
  source: "frontmatter",
  ...over,
});
const plan = (m: Parameters<typeof planScheduleReconcile>[0], e: CampaignState[]) =>
  planScheduleReconcile(m, e, T0);

// Manifest validation: anything not fully understood must mean "change nothing".
ok("manifest ok", parseScheduleManifest({ version: SCHEDULE_VERSION, issues: [] })?.length === 0);
ok("manifest wrong version rejected", parseScheduleManifest({ version: 99, issues: [] }) === null);
ok("manifest without issues array rejected", parseScheduleManifest({ version: SCHEDULE_VERSION }) === null);
ok("manifest null rejected", parseScheduleManifest(null) === null);
ok("manifest drops bad entries, keeps good", parseScheduleManifest({
  version: SCHEDULE_VERSION,
  issues: [
    { translationKey: "", collection: "posts", sendAt: future },
    { translationKey: "a", collection: "nope", sendAt: future },
    { translationKey: "b", collection: "posts", sendAt: "not a date" },
    { translationKey: "c", collection: "posts", sendAt: future },
  ],
})?.length === 1);

// Tiers. Absent means every tier, which is the dangerous default, so each way
// of getting it by accident has a test.
ok("manifest keeps valid tiers, sorted and de-duplicated", (() => {
  const m = parseScheduleManifest({ version: SCHEDULE_VERSION, issues: [{ translationKey: "a", collection: "issues", sendAt: future, tiers: [3, 2, 2] }] });
  return JSON.stringify(m?.[0]?.tiers) === "[2,3]";
})());
for (const [label, bad] of [["empty", []], ["out of range", [5]], ["zero", [0]], ["non-integer", [1.5]], ["strings", ["2"]], ["not an array", 2]] as const) {
  ok(`manifest drops an entry with ${label} tiers (never reads it as every tier)`,
    parseScheduleManifest({ version: SCHEDULE_VERSION, issues: [{ translationKey: "a", collection: "issues", sendAt: future, tiers: bad }] })?.length === 0);
}
ok("version 1 manifest is refused (old Workers ignore tiers)", parseScheduleManifest({ version: 1, issues: [] }) === null);
ok("tiersToColumn: none means every tier", tiersToColumn(undefined) === null && tiersToColumn([]) === null);
ok("tiersToColumn: sorted JSON", tiersToColumn([3, 2, 2]) === "[2,3]");
ok("create carries the tiers", (() => {
  const a = plan([{ translationKey: "t", collection: "issues", sendAt: future, tiers: [2] }], []).actions[0];
  return a?.kind === "create" && JSON.stringify(a.tiers) === "[2]";
})());
ok("unchanged tiers are a no-op", plan([{ translationKey: "k1", collection: "posts", sendAt: future, tiers: [2] }], [row({ target_tiers: "[2]" })]).actions.length === 0);
ok("changed tiers move the campaign", plan([{ translationKey: "k1", collection: "posts", sendAt: future, tiers: [2] }], [row({ target_tiers: null })]).actions.some((a) => a.kind === "move"));
ok("removed tiers move it back to every tier", (() => {
  const a = plan(manifest(future), [row({ target_tiers: "[2]" })]).actions[0];
  return a?.kind === "move" && a.tiers === undefined;
})());
ok("a sent campaign ignores a later tier edit", plan([{ translationKey: "k1", collection: "posts", sendAt: future, tiers: [1] }], [row({ status: "sent", target_tiers: "[2]" })]).actions.length === 0);

// Creating.
ok("new send time creates a campaign", plan(manifest(future), []).actions[0]?.kind === "create");
ok("created id is deterministic", managedCampaignId("posts", "k1") === "fm:posts:k1");

// Idempotence. The tick runs this every minute, so "nothing to do" has to be
// the common case or the table would churn on every pass.
ok("unchanged schedule is a no-op", plan(manifest(future), [row()]).actions.length === 0);

// Moving and reviving.
ok("changed time moves it", plan(manifest(at(5)), [row()]).actions.some((a) => a.kind === "move"));
ok("cancelled campaign revives", plan(manifest(future), [row({ status: "canceled" })]).actions.some((a) => a.kind === "move"));
ok("draft campaign gets scheduled", plan(manifest(future), [row({ status: "draft", scheduled_at: null })]).actions.some((a) => a.kind === "move"));

// The no-touch rules.
ok("mid-send campaign untouched", plan(manifest(at(9)), [row({ status: "sending" })]).actions.length === 0);
ok("sent campaign untouched", plan(manifest(at(9)), [row({ status: "sent" })]).actions.length === 0);
ok("manual campaign untouched", plan(manifest(at(9)), [row({ source: "manual", id: "by-hand" })]).actions.length === 0);
ok("manual campaign never cancelled", plan([], [row({ source: "manual", id: "by-hand" })]).actions.length === 0);

// Auto-cancel.
ok("removed send time cancels", plan([], [row()]).actions[0]?.kind === "cancel");
ok("empty manifest never un-sends", plan([], [row({ status: "sent" })]).actions.length === 0);
ok("empty manifest never stops a send in flight", plan([], [row({ status: "sending" })]).actions.length === 0);

// Stale dates: the guard against a back-dated article blasting the list.
ok("23h late still sends", plan(manifest(at(-23)), []).actions.length === 1);
ok("25h late is ignored", plan(manifest(at(-25)), []).actions.length === 0);
ok("stale entry does not cancel its own campaign", plan(manifest(at(-25)), [row()]).actions.every((a) => a.kind !== "cancel"));

// Several issues in one pass, and keys namespaced per collection.
{
  const { actions } = plan([{ translationKey: "k2", collection: "issues", sendAt: future }], [row()]);
  ok("independent issues handled together",
    actions.length === 2 && actions.some((a) => a.kind === "create") && actions.some((a) => a.kind === "cancel"));
}
ok("same key in another collection is a different issue",
  plan([{ translationKey: "k1", collection: "issues", sendAt: future }], [row()])
    .actions.filter((a) => a.kind === "create").length === 1);

// --- the queries that build a campaign's send list, against real SQLite ---
//
// Regression guard for a campaign that was marked sent with 85 of its 87
// subscribers never mailed: the old enqueue inserted 50 rows a statement, which
// is 300 bound parameters, and D1 allows 100. The handful-of-subscribers
// campaigns before it never got close. The stand-in database below refuses any
// statement over 100 parameters, the way D1 does, so a query that scales its
// parameters with the list size fails here instead of in production.
{
  const sqlite = new DatabaseSync(":memory:");
  const dir = join(ROOT, "migrations/newsletter");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    for (const stmt of readFileSync(join(dir, f), "utf8").split("--> statement-breakpoint")) {
      if (stmt.trim()) sqlite.exec(stmt);
    }
  }
  const D1_PARAM_LIMIT = 100;
  let widest = 0;
  const db = drizzle(async (query, params, method) => {
    widest = Math.max(widest, params.length);
    if (params.length > D1_PARAM_LIMIT) throw new Error(`too many SQL variables (${params.length})`);
    const stmt = sqlite.prepare(query);
    if (method === "run") { stmt.run(...(params as never[])); return { rows: [] }; }
    const rows = stmt.all(...(params as never[])).map((r) => Object.values(r));
    return { rows: method === "get" ? (rows[0] as unknown[]) : rows };
  }) as never;

  const now = "2027-01-01T00:00:00.000Z";
  const add = (i: number, lang: string, tier: number, status = "active") =>
    sqlite.prepare(
      "INSERT INTO subscribers (id,email,lang,lang_source,status,unsubscribe_token,consent_source,warmup_tier,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    ).run(`s${i}`, `u${i}@example.com`, lang, "default", status, `tok${i}`, "form", tier, now, now);
  sqlite.prepare("INSERT INTO campaigns (id,translation_key,status,created_at,updated_at) VALUES (?,?,?,?,?)").run("c1", "k", "sending", now, now);

  for (let i = 0; i < 250; i++) add(i, "zh-TW", 2);            // the case that broke
  for (let i = 250; i < 253; i++) add(i, "en", 2);
  for (let i = 253; i < 260; i++) add(i, "zh-TW", 1);          // wrong tier
  for (let i = 260; i < 265; i++) add(i, "zh-TW", 2, "unsubscribed");
  const count = (lang: string) => (sqlite.prepare("SELECT count(*) AS n FROM deliveries WHERE campaign_id='c1' AND lang=?").get(lang) as { n: number }).n;

  await enqueueDeliveries(db, "c1", "zh-TW", [2]);
  ok("250 subscribers in one language are all enqueued", count("zh-TW") === 250);
  ok("no statement came near the parameter limit", widest <= 10);
  ok("other languages are not pulled in", count("en") === 0);
  ok("a second enqueue adds nothing (safe to repeat every tick)", (await enqueueDeliveries(db, "c1", "zh-TW", [2]), count("zh-TW") === 250));
  ok("tiers are respected: tier 1 and unsubscribed are left out",
    (sqlite.prepare("SELECT count(*) AS n FROM deliveries d JOIN subscribers s ON s.id=d.subscriber_id WHERE s.warmup_tier<>2 OR s.status<>'active'").get() as { n: number }).n === 0);
  ok("nothing missing once enqueued", (await countUnenqueued(db, "c1", "zh-TW", [2])) === 0);
  ok("the other language is reported as not yet enqueued", (await countUnenqueued(db, "c1", "en", [2])) === 3);

  await enqueueDeliveries(db, "c1", "en", null);
  ok("no tier list means every tier", (await countUnenqueued(db, "c1", "en", null)) === 0 && count("en") === 3);
  add(300, "zh-TW", 2);
  ok("a late signup shows up as missing", (await countUnenqueued(db, "c1", "zh-TW", [2])) === 1);

  // Many subscribers leave after being enqueued; clearing them must not bind one parameter per id.
  sqlite.exec("UPDATE subscribers SET status='unsubscribed' WHERE id IN (SELECT id FROM subscribers WHERE lang='zh-TW' AND warmup_tier=2 AND id<>'s300' LIMIT 150)");
  const cancelled = await cancelStaleQueued(db, "c1");
  ok("150 stale deliveries are cancelled in one statement", cancelled === 150);
  ok("and only those", (sqlite.prepare("SELECT count(*) AS n FROM deliveries WHERE campaign_id='c1' AND status='failed'").get() as { n: number }).n === 150);
}

// The Content-Type relabel that lets SNS past Astro's origin check. This one
// is a regression guard with a story: without it, `security.checkOrigin`
// refused every notification before the route ran, the subscription sat at
// "Pending confirmation" with nothing in the logs, and no bounce or complaint
// could reach the suppression list.
const relabel = (ct: string | null, path = SES_EVENTS_PATH, method = "POST") =>
  needsJsonRelabel(method, path, ct);

ok("SNS text/plain is relabelled", relabel("text/plain; charset=UTF-8"));
ok("bare text/plain is relabelled", relabel("text/plain"));
ok("a missing Content-Type is relabelled", relabel(null));
ok("JSON is left alone", !relabel("application/json"));
ok("JSON with a charset is left alone", !relabel("application/json; charset=utf-8"));
ok("the trailing-slash path is covered", relabel("text/plain", `${SES_EVENTS_PATH}/`));
ok("a lowercase method still matches", relabel("text/plain", SES_EVENTS_PATH, "post"));
ok("GET is left alone", !relabel("text/plain", SES_EVENTS_PATH, "GET"));
ok("no other route is touched", !relabel("text/plain", "/api/newsletter/subscribe"));
ok("a path merely starting with it is not touched",
  !relabel("text/plain", `${SES_EVENTS_PATH}-other`));

// Admin scheduling input (/admin/newsletter). These rules are what stand
// between a mistyped form and an email to the whole list.
{
  const now = Date.parse("2027-01-10T00:00:00Z");
  const at = (ms: number) => new Date(now + ms).toISOString();
  const v = (scheduledAt: unknown, tiers?: unknown) => validateScheduleInput({ scheduledAt, tiers }, now);
  ok("admin: a time well ahead is accepted", v(at(3600_000)).ok === true);
  ok("admin: a missing time is refused", v(undefined).ok === false);
  ok("admin: garbage is refused", v("tomorrow-ish").ok === false);
  ok("admin: a past time is refused", v(at(-3600_000)).ok === false);
  ok("admin: under the minimum lead is refused", v(at(MIN_LEAD_MS - 1000)).ok === false);
  ok("admin: over a year away is refused", v(at(400 * 86400_000)).ok === false);
  const sorted = v(at(3600_000), [3, 1, 3]);
  ok("admin: tiers are sorted and de-duplicated",
    sorted.ok && JSON.stringify(sorted.tiers) === "[1,3]");
  ok("admin: empty tiers mean every tier", (() => { const r = v(at(3600_000), []); return r.ok && r.tiers === undefined; })());
  ok("admin: tier 5 is refused", v(at(3600_000), [5]).ok === false);
  ok("admin: a non-integer tier is refused", v(at(3600_000), [1.5]).ok === false);
  ok("admin: a string tier is refused", v(at(3600_000), ["1"]).ok === false);
}

// Editing a newsletter file from the admin. The file is then built and
// published, so a wrongly rewritten frontmatter is a broken deploy.
{
  const doc = [
    "---",
    "title: Hello: a plain scalar with a colon-space? no",
    "description: 'It''s single quoted'",
    'tldr: "Already \\"quoted\\""',
    "tags:",
    "  - newsletter",
    "publishedAt: 2027-01-01",
    "lang: en",
    "translationKey: k",
    "# keep this comment",
    "newsletterSendAt: 2027-01-01T11:00:00+08:00",
    "---",
    "",
    "Body one.",
    "",
    "## Heading",
    "",
  ];
  const lf = doc.join("\n");
  const crlf = doc.join("\r\n");

  const p = parseDoc(lf);
  ok("edit: reads a plain scalar", p.fields.title.value.startsWith("Hello:") && p.fields.title.editable);
  ok("edit: reads a single-quoted value", p.fields.description.value === "It's single quoted");
  ok("edit: reads a double-quoted value", p.fields.tldr.value === 'Already "quoted"');
  ok("edit: a missing key is present=false", p.fields.newsletterSubject.present === false);
  ok("edit: body drops the leading blank line", p.body.startsWith("Body one."));

  ok("edit: no change leaves the file byte-identical", (() => {
    try { return applyEdits(lf, { description: "It's single quoted", body: p.body }) === lf; } catch { return false; }
  })());

  const changed = applyEdits(lf, { title: 'New: "title" & more', body: "Edited.\n" });
  ok("edit: title is rewritten as a quoted string", changed.includes('title: "New: \\"title\\" & more"'));
  ok("edit: other lines are untouched", changed.includes("# keep this comment") &&
    changed.includes("newsletterSendAt: 2027-01-01T11:00:00+08:00") && changed.includes("  - newsletter"));
  ok("edit: the body is replaced", changed.endsWith("---\n\nEdited.\n"));
  ok("edit: the result parses back to the same title", parseDoc(changed).fields.title.value === 'New: "title" & more');

  const added = applyEdits(lf, { newsletterSubject: "A subject" });
  ok("edit: an absent optional key is added", parseDoc(added).fields.newsletterSubject.value === "A subject");
  ok("edit: the added key stays inside the frontmatter", added.indexOf("newsletterSubject") < added.indexOf("\n---\n\nBody"));

  const removed = applyEdits(lf, { tldr: "" });
  ok("edit: clearing an optional key removes its line", !removed.includes("tldr:"));

  const c = applyEdits(crlf, { title: "Changed", body: "a\nb\n" });
  ok("edit: CRLF files stay CRLF", !/[^\r]\n/.test(c) && c.includes("a\r\nb\r\n"));

  const throws = (fn: () => unknown) => { try { fn(); return false; } catch { return true; } };
  ok("edit: empty title is refused", throws(() => applyEdits(lf, { title: "  " })));
  ok("edit: over-long description is refused", throws(() => applyEdits(lf, { description: "x".repeat(201) })));
  ok("edit: over-long subject is refused", throws(() => applyEdits(lf, { newsletterSubject: "x".repeat(121) })));
  ok("edit: empty body is refused", throws(() => applyEdits(lf, { body: "\n\n" })));
  ok("edit: a file with no frontmatter is refused", throws(() => parseDoc("just text")));

  const folded = lf.replace("title: Hello: a plain scalar with a colon-space? no", "title: >-\n  A folded\n  title");
  ok("edit: a multi-line field is reported not editable", parseDoc(folded).fields.title.editable === false);
  ok("edit: editing a multi-line field is refused", throws(() => applyEdits(folded, { title: "x" })));
  ok("edit: other fields of such a file still edit", applyEdits(folded, { description: "ok" }).includes('description: "ok"'));

  // The real files in the repo must parse and survive a no-op edit unchanged.
  const real = "src/content/issues/newsletter-is-moving.en.md";
  if (existsSync(real)) {
    const raw = readFileSync(real, "utf8");
    const rp = parseDoc(raw);
    ok("edit: a real issue file parses", rp.fields.title.editable && rp.fields.newsletterSubject.present);
    ok("edit: a real issue file survives a no-op edit", applyEdits(raw, { body: rp.body }).replace(/\r\n/g, "\n") === raw.replace(/\r\n/g, "\n"));
  }
}


// Opening an edit as a pull request. GitHub is stubbed, so this checks the
// sequence (base head -> branch -> commit on that branch -> PR) and that
// nothing is ever written to the base branch.
{
  const real = globalThis.fetch;
  const calls: { method: string; url: string; body: any }[] = [];
  const stub = (handler: (method: string, path: string) => { status: number; json: unknown }) => {
    globalThis.fetch = (async (input: any, init: any = {}) => {
      const url = String(input);
      const method = init.method ?? "GET";
      calls.push({ method, url, body: init.body ? JSON.parse(init.body) : undefined });
      const r = handler(method, url.replace("https://api.github.com/repos/o/r", ""));
      return new Response(JSON.stringify(r.json), { status: r.status });
    }) as typeof fetch;
  };
  const cfg = ghConfig({ GITHUB_TOKEN: "t", GITHUB_REPO: "o/r" });
  const input = {
    branchName: "newsletter-edit/k-abc",
    title: "T", body: "B",
    files: [{ path: "src/content/issues/a.en.md", content: "x", sha: "blob1", message: "m" }],
  };

  (async () => {
    stub((m, path) => {
      if (m === "GET" && path === "/git/ref/heads/main") return { status: 200, json: { object: { sha: "base123" } } };
      if (m === "POST" && path === "/git/refs") return { status: 201, json: {} };
      if (m === "PUT") return { status: 200, json: { commit: { sha: "c1" }, content: { sha: "blob2" } } };
      if (m === "POST" && path === "/pulls") return { status: 201, json: { number: 7, html_url: "https://github.com/o/r/pull/7" } };
      return { status: 500, json: {} };
    });
    const pr = await openEditPr(cfg, input);
    ok("pr: returns the PR number and link", pr.prNumber === 7 && pr.prUrl.endsWith("/pull/7"));
    ok("pr: the branch starts at the base head", calls.find((c) => c.url.endsWith("/git/refs"))?.body.sha === "base123");
    ok("pr: commits go to the new branch, never the base",
      calls.filter((c) => c.method === "PUT").every((c) => c.body.branch === "newsletter-edit/k-abc"));
    ok("pr: the PR targets the base branch", calls.find((c) => c.url.endsWith("/pulls"))?.body.base === "main");
    ok("pr: the new blob sha is reported", pr.blobShas["src/content/issues/a.en.md"] === "blob2");

    calls.length = 0;
    stub((m, path) => {
      if (m === "GET") return { status: 200, json: { object: { sha: "base123" } } };
      if (m === "POST" && path === "/git/refs") return { status: 201, json: {} };
      if (m === "PUT") return { status: 200, json: { commit: { sha: "c1" }, content: { sha: "b" } } };
      return { status: 403, json: { message: "Resource not accessible by personal access token" } };
    });
    let msg = "";
    try { await openEditPr(cfg, input); } catch (e) { msg = e instanceof GhError ? e.message : "other"; }
    ok("pr: a token without PR access says so and names the branch",
      msg.includes("Pull requests") && msg.includes("newsletter-edit/k-abc"));

    calls.length = 0;
    stub(() => ({ status: 404, json: {} }));
    let refused = false;
    try { await openEditPr({ ...cfg, token: undefined }, input); } catch { refused = true; }
    ok("pr: no token refuses before calling GitHub", refused && calls.length === 0);

    stub(() => ({ status: 200, json: { state: "closed", merged: true, merge_commit_sha: "m1", html_url: "u" } }));
    const merged = await getPrStatus(cfg, 7);
    ok("pr: a merged PR reports its merge commit", merged.state === "merged" && merged.mergeSha === "m1");
    stub(() => ({ status: 200, json: { state: "closed", merged: false, html_url: "u" } }));
    ok("pr: a closed-unmerged PR is 'closed'", (await getPrStatus(cfg, 8)).state === "closed");
    stub(() => ({ status: 200, json: { state: "open", merged: false, html_url: "u" } }));
    ok("pr: an open PR is 'open'", (await getPrStatus(cfg, 9)).state === "open");


    // ---- email copies -----------------------------------------------------
    const entry = {
      collection: "posts", translationKey: "k", lang: "en", slug: "s", title: "Blog title",
      description: "Blog desc", tldr: "Blog tldr", subject: "Blog subject", html: "<p>blog body</p>",
      tags: [], publishedAt: new Date(0), updatedAt: new Date(0), href: "/x", emailOnly: false,
    } as any;
    ok("copy: no copy leaves the entry untouched", applyEmailCopy(entry, undefined) === entry);
    const full = applyEmailCopy(entry, {
      source: "posts", translationKey: "k", lang: "en",
      subject: "S", title: "T", description: "D", tldr: "L", html: "<p>email body</p>",
    });
    ok("copy: subject, headline, description and TL;DR are replaced",
      full.subject === "S" && full.title === "T" && full.description === "D" && full.tldr === "L");
    ok("copy: the body becomes an intro, and the post's own html is untouched",
      full.intro === "<p>email body</p>" && full.html === "<p>blog body</p>");
    const fullHtml = buildIssueBodyHtml(full);
    const at = (needle: string) => fullHtml.indexOf(needle);
    ok("email: headline, intro, rule, TL;DR, then the post",
      at(">T</h1>") > -1 && at("email body") > at(">T</h1>") && at("<hr") > at("email body")
      && at("L</p>") > at("<hr") && at("blog body") > at("L</p>"));
    ok("email: the rule after the intro is the light grey one", /<hr style="[^"]*border-top:1px solid #e6e4e2/.test(fullHtml));
    const fullText = buildIssueBodyText(full);
    ok("email text: headline, intro, ---, TL;DR, post",
      fullText.indexOf("email body") > fullText.indexOf("T\n") && fullText.indexOf("---") > fullText.indexOf("email body")
      && fullText.indexOf("L\n") > fullText.indexOf("---") && fullText.indexOf("blog body") > fullText.indexOf("L\n"));
    ok("email: no intro means no extra rule",
      !buildIssueBodyHtml(entry).includes("<hr") && !buildIssueBodyText(entry).includes("---\n\n" + "Blog tldr"));
    ok("copy: the original entry is not mutated", entry.title === "Blog title" && entry.html === "<p>blog body</p>");
    const partial = applyEmailCopy(entry, { source: "posts", translationKey: "k", lang: "en", subject: "Only subject" });
    ok("copy: blank fields fall back to the blog's",
      partial.subject === "Only subject" && partial.title === "Blog title" && partial.html === "<p>blog body</p>" && partial.intro === undefined && partial.tldr === "Blog tldr");
    const headline = applyEmailCopy(entry, { source: "posts", translationKey: "k", lang: "en", title: "New headline" });
    ok("copy: a new headline with no subject drives the subject", headline.subject === "New headline");
    ok("copy: keys are namespaced by source and language",
      emailCopyKey("posts", "k", "en") !== emailCopyKey("issues", "k", "en") && emailCopyKey("posts", "k", "en") !== emailCopyKey("posts", "k", "zh-TW"));

    const fresh = `---\ntranslationKey: "k"\nlang: "en"\nsource: "posts"\n---\n`;
    const written = applyEdits(fresh, { subject: "Hi", title: "", description: "", tldr: "", body: "" }, { spec: EMAIL_SPEC, bodyRequired: false });
    ok("copy file: writes only the fields that are set", written.includes('subject: "Hi"') && !written.includes("title:") && !written.includes("tldr:"));
    ok("copy file: an empty body is allowed", parseDoc(written, EMAIL_SPEC).body === "");
    const body = applyEdits(written, { subject: "Hi", body: "Line one\n\nLine two" }, { spec: EMAIL_SPEC, bodyRequired: false });
    ok("copy file: round-trips a body", parseDoc(body, EMAIL_SPEC).body.trim() === "Line one\n\nLine two");
    ok("copy file: keeps translationKey, lang and source", body.includes('translationKey: "k"') && body.includes('lang: "en"') && body.includes('source: "posts"'));
    let tooLong = "";
    try { applyEdits(fresh, { subject: "x".repeat(121) }, { spec: EMAIL_SPEC, bodyRequired: false }); } catch (e: any) { tooLong = e.message; }
    ok("copy file: an over-long subject is refused", tooLong.length > 0);
    const cleared = applyEdits(body, { subject: "", body: "" }, { spec: EMAIL_SPEC, bodyRequired: false });
    ok("copy file: blanking a field removes its line", !cleared.includes("subject:"));

    calls.length = 0;
    stub((m) => (m === "PUT" ? { status: 201, json: { commit: { sha: "c1" }, content: { sha: "b1" } } } : { status: 404, json: {} }));
    await putFile(cfg, "src/content/emails/k.en.md", "x", undefined, "create");
    ok("copy: creating a file sends no sha", calls[0].method === "PUT" && !("sha" in calls[0].body));
    await putFile(cfg, "src/content/emails/k.en.md", "x", "abc", "update");
    ok("copy: updating a file sends its sha", calls[1].body.sha === "abc");
    calls.length = 0;
    stub(() => ({ status: 200, json: { commit: { sha: "d1", html_url: "u" } } }));
    const del = await deleteFile(cfg, "src/content/emails/k.en.md", "abc", "rm");
    ok("copy: delete sends DELETE with the sha and returns the commit",
      calls[0].method === "DELETE" && calls[0].body.sha === "abc" && del.commitSha === "d1");
    stub(() => ({ status: 409, json: {} }));
    let conflict = "";
    try { await deleteFile(cfg, "p", "old", "rm"); } catch (e) { conflict = e instanceof GhError ? e.message : "other"; }
    ok("copy: a stale delete says the file changed", conflict.includes("changed"));
    calls.length = 0;
    stub((m, path) => {
      if (m === "GET") return { status: 200, json: { object: { sha: "base1" } } };
      if (m === "POST" && path === "/git/refs") return { status: 201, json: {} };
      if (m === "PUT") return { status: 201, json: { commit: { sha: "c" }, content: { sha: "b" } } };
      if (m === "DELETE") return { status: 200, json: { commit: { sha: "d" } } };
      return { status: 201, json: { number: 5, html_url: "https://x/pull/5" } };
    });
    await openEditPr(cfg, {
      branchName: "email-copy/k-1", title: "T", body: "B",
      files: [
        { path: "src/content/emails/k.en.md", content: "new", message: "create" },
        { path: "src/content/emails/k.zh-TW.md", content: "", sha: "s9", delete: true, message: "rm" },
      ],
    });
    const onBranch = calls.filter((c) => c.method === "PUT" || c.method === "DELETE");
    ok("copy: a PR can create one file and delete another, both on the new branch",
      onBranch.length === 2 && onBranch.every((c) => c.body.branch === "email-copy/k-1") && onBranch[0].method === "PUT" && onBranch[1].method === "DELETE");


    // ---- taking a send over from the build --------------------------------
    const TAKE: FieldSpec = { newsletterSendAt: { max: 64, required: false } };
    const drop = (raw: string) => applyEdits(raw, { newsletterSendAt: "" }, { spec: TAKE });
    const withSend = `---\ntitle: "T"\nnewsletter: true\nnewsletterSendAt: 2026-12-29T10:00:00+08:00 # when\ntags: ["a"]\n---\n\nBody text.\n`;
    const dropped = drop(withSend);
    ok("takeover: removes the newsletterSendAt line", !dropped.includes("newsletterSendAt"));
    ok("takeover: everything else is byte-for-byte the same", dropped === withSend.replace(/newsletterSendAt:[^\n]*\n/, ""));
    ok("takeover: CRLF files keep their line endings", drop(withSend.replace(/\n/g, "\r\n")) === withSend.replace(/\n/g, "\r\n").replace(/newsletterSendAt:[^\r]*\r\n/, ""));
    ok("takeover: a file without the line is unchanged", drop(dropped) === dropped);
    ok("takeover: a quoted value is removed too", !drop(withSend.replace("2026-12-29T10:00:00+08:00 # when", '"2026-12-29T10:00:00+08:00"')).includes("newsletterSendAt"));
    const multiRaw = withSend.replace("newsletterSendAt: 2026-12-29T10:00:00+08:00 # when", "newsletterSendAt: >-\n  2026-12-29");
    const multiState = parseDoc(multiRaw, TAKE).fields.newsletterSendAt;
    ok("takeover: a multi-line value is reported as present but not editable", multiState.present && !multiState.editable);
    ok("takeover: a single-line value is reported as editable", parseDoc(withSend, TAKE).fields.newsletterSendAt.editable);
    const realIssue = (await import("node:fs")).readFileSync("src/content/issues/newsletter-is-moving.en.md", "utf8");
    const realDropped = drop(realIssue);
    ok("takeover: works on a real issue file and keeps its tiers and body",
      realIssue.includes("newsletterSendAt") && !realDropped.includes("newsletterSendAt")
      && realDropped.split("\n").length === realIssue.split("\n").length - 1 && realDropped.endsWith(realIssue.slice(realIssue.lastIndexOf("---\n"))));

    globalThis.fetch = real;
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
  })();
}
