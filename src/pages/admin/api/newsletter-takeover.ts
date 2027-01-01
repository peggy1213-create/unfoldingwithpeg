import type { APIRoute } from "astro";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { getCampaignsForKey } from "../../../lib/newsletter/queries";
import { EditError, applyEdits, parseDoc, type FieldSpec } from "../../../lib/admin/frontmatter-edit";
import { GhError, getFile, ghConfig, openEditPr, putFile } from "../../../lib/admin/github";
import { getNewsletterEntries, type NewsletterEntry } from "../../../utils/newsletter";
import type { Lang } from "../../../utils/i18n";

// Calls GitHub and reads D1 — must run server-side.
export const prerender = false;

/**
 * Hand an issue's send over from the build to the admin.
 *
 * An issue whose file has `newsletterSendAt` is scheduled by the build, so the
 * Schedule page can't touch it. This removes that one line from each language's
 * file, by a commit to the configured branch or by a pull request, and the
 * issue is then schedulable from the UI like any other.
 *
 * What happens to the send that's already pending is the build's doing, not
 * this route's: once the deploy lands, the schedule reconciler cancels a
 * `frontmatter` campaign whose `newsletterSendAt` is gone. So the issue stays
 * locked on the Schedule page until then, and nothing is sent in the gap.
 *
 * Refused once the issue is sending or sent: the line is then only history, and
 * removing it could not unsend anything.
 *
 * Authorization is NOT checked here: see src/middleware.ts (/admin prefix).
 */

const LANGS: Lang[] = ["zh-TW", "en"];
const SPEC: FieldSpec = { newsletterSendAt: { max: 64, required: false } };
const cfg = () => ghConfig(env as unknown as Record<string, unknown>);

export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: "Invalid request body." });
  }
  const collection = body.collection;
  const key = typeof body.translationKey === "string" ? body.translationKey : "";
  if ((collection !== "posts" && collection !== "issues") || !key) {
    return json(400, { ok: false, error: "Missing issue." });
  }
  const mode = body.mode === "pr" ? "pr" : "main";

  const entries: NewsletterEntry[] = [];
  for (const lang of LANGS) {
    for (const e of await getNewsletterEntries(lang, { includeScheduled: true })) {
      if (e.collection === collection && e.translationKey === key && e.sourcePath) entries.push(e);
    }
  }
  if (entries.length === 0) {
    return json(404, { ok: false, error: "That issue isn't in the published content." });
  }
  if (!entries.some((e) => e.sendAt)) {
    return json(409, { ok: false, error: "Its file has no newsletterSendAt, so there is nothing to take over." });
  }

  const rows = await getCampaignsForKey(getNewsletterDb(), collection, key);
  if (rows.some((c) => c.status === "sending")) {
    return json(409, { ok: false, error: "It is sending right now — wait until it finishes." });
  }
  if (rows.some((c) => c.status === "sent")) {
    return json(409, { ok: false, error: "It has already been sent, so there is nothing left to schedule." });
  }

  const config = cfg();
  try {
    const ops: { lang: Lang; path: string; sha: string; content: string; was: string }[] = [];
    for (const e of entries) {
      const file = await getFile(config, e.sourcePath!);
      const doc = parseDoc(file.content, SPEC);
      const state = doc.fields.newsletterSendAt;
      if (!state.present) continue;
      if (!state.editable) {
        throw new EditError(
          `${e.lang}: newsletterSendAt is written over several lines in the file, so it can't be removed here. Delete it in the file itself.`,
        );
      }
      const next = applyEdits(file.content, { newsletterSendAt: "" }, { spec: SPEC });
      if (next === file.content) continue;
      ops.push({ lang: e.lang, path: e.sourcePath!, sha: file.sha, content: next, was: state.value });
    }
    if (ops.length === 0) {
      return json(409, { ok: false, error: "No newsletterSendAt was found in its files. Reload the page." });
    }

    const was = [...new Set(ops.map((o) => o.was))].join(", ");
    const message = (lang: Lang) =>
      `Hand the newsletter send over to the admin (${lang}): ${key}\n\nRemoves newsletterSendAt (was ${was}) so the send is scheduled from /admin/newsletter.`;

    if (mode === "pr") {
      const pr = await openEditPr(config, {
        branchName: `newsletter-takeover/${key.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 60)}-${Date.now().toString(36)}`,
        title: `Hand newsletter send over to the admin: ${key}`,
        body:
          `Removes \`newsletterSendAt\` (was ${was}) from \`${collection}/${key}\`, so its send is scheduled from /admin/newsletter instead of by the build.\n\n` +
          ops.map((o) => `- \`${o.path}\``).join("\n") +
          `\n\nAfter this deploys, the build cancels the send it had pending. Schedule a new one from the admin.`,
        files: ops.map((o) => ({ path: o.path, content: o.content, sha: o.sha, message: message(o.lang) })),
      });
      return json(200, { ok: true, mode, was, prNumber: pr.prNumber, prUrl: pr.prUrl, branch: pr.branch });
    }

    let last = { commitSha: "", commitUrl: "" };
    for (const o of ops) last = await putFile(config, o.path, o.content, o.sha, message(o.lang));
    return json(200, { ok: true, mode, was, commitSha: last.commitSha, commitUrl: last.commitUrl });
  } catch (err) {
    if (err instanceof EditError) return json(400, { ok: false, error: err.message });
    if (err instanceof GhError) return json(err.status >= 400 && err.status < 600 ? err.status : 502, { ok: false, error: err.message });
    console.error("[admin] newsletter-takeover failed", err);
    return json(500, { ok: false, error: "Something went wrong." });
  }
};

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
