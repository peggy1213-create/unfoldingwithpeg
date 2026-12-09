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
 *
 * No test runner and no dependency: Node 22 (see package.json engines) strips
 * the types itself. Run it after touching anything under src/lib/newsletter/.
 */

import { isPlausibleEmail, normalizeEmail, isRoleAddress } from "../src/lib/newsletter/email.ts";
import { langFromReferer, langFromAcceptLanguage, parseLang } from "../src/lib/newsletter/lang.ts";
import { isWellFormedToken, generateToken, timingSafeEqual } from "../src/lib/newsletter/tokens.ts";
import { clientIpFrom, isValidIp } from "../src/lib/newsletter/client-ip.ts";
import { htmlToText, inlineEmailStyles } from "../src/lib/newsletter/inline-styles.ts";
import { interpretSesNotification, isTrustedCertUrl } from "../src/lib/newsletter/sns.ts";
import { confirmUrl, unsubscribeUrl, unsubscribePageUrl, preferencesUrl } from "../src/lib/newsletter/strings.ts";
import { existsSync } from "node:fs";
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
