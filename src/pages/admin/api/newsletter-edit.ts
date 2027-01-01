import type { APIRoute } from "astro";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { getCampaignsForKey } from "../../../lib/newsletter/queries";
import { EditError, FIELDS, applyEdits, parseDoc, type Edits } from "../../../lib/admin/frontmatter-edit";
import { GhError, getDeployStatus, getFile, ghConfig, putFile } from "../../../lib/admin/github";
import { getNewsletterEntries, type NewsletterEntry } from "../../../utils/newsletter";
import type { Lang } from "../../../utils/i18n";

// Calls GitHub and reads D1 — must run server-side.
export const prerender = false;

/**
 * Edit an issue's Markdown files from the admin by committing to git.
 *
 * Git stays the source of truth: a save is a commit, the existing deploy
 * workflow builds it, and only then does the email body change. Nothing here
 * touches the database's campaign rows or the send path.
 *
 * Authorization is NOT checked here: see src/middleware.ts (/admin prefix).
 *
 * The file path is never taken from the request. It is recomputed from the
 * content collection (NewsletterEntry.sourcePath), so this route cannot be
 * pointed at any other file in the repository.
 */

const LANGS: Lang[] = ["zh-TW", "en"];
const cfg = () => ghConfig(env as unknown as Record<string, unknown>);

async function findEntries(collection: string, key: string) {
  const out: Partial<Record<Lang, NewsletterEntry>> = {};
  for (const lang of LANGS) {
    const hit = (await getNewsletterEntries(lang, { includeScheduled: true })).find(
      (e) => e.collection === collection && e.translationKey === key && e.sourcePath,
    );
    if (hit) out[lang] = hit;
  }
  return out;
}

export const GET: APIRoute = async ({ url }) => {
  const config = cfg();

  // Deploy progress for a commit the editor just made.
  const sha = url.searchParams.get("status");
  if (sha !== null) {
    if (!/^[0-9a-f]{7,40}$/.test(sha)) return json(400, { ok: false, error: "Bad commit." });
    try {
      return json(200, { ok: true, ...(await getDeployStatus(config, sha)) });
    } catch (err) {
      return fail(err);
    }
  }

  const collection = url.searchParams.get("collection") ?? "";
  const key = url.searchParams.get("key") ?? "";
  if ((collection !== "posts" && collection !== "issues") || !key) {
    return json(400, { ok: false, error: "Missing issue." });
  }

  const entries = await findEntries(collection, key);
  if (!entries["zh-TW"] && !entries.en) {
    return json(404, { ok: false, error: "That issue is not published." });
  }

  try {
    const langs: Record<string, unknown> = {};
    await Promise.all(
      LANGS.map(async (lang) => {
        const e = entries[lang];
        if (!e?.sourcePath) return;
        const file = await getFile(config, e.sourcePath);
        const doc = parseDoc(file.content);
        langs[lang] = {
          path: e.sourcePath,
          sha: file.sha,
          fields: doc.fields,
          body: doc.body,
          // Not edited here, but the email shell needs them to render.
          href: e.href,
          category: e.category ?? null,
          publishedAt: e.publishedAt.toISOString(),
          emailOnly: e.emailOnly,
          tags: e.tags,
        };
      }),
    );

    const rows = await getCampaignsForKey(getNewsletterDb(), collection, key);
    const status = rows.some((c) => c.status === "sending")
      ? "sending"
      : rows.some((c) => c.status === "sent")
        ? "sent"
        : rows.some((c) => c.status === "scheduled")
          ? "scheduled"
          : null;

    return json(200, {
      ok: true,
      collection,
      translationKey: key,
      langs,
      campaignStatus: status,
      canSave: Boolean(config.token) && status !== "sending",
      saveBlockedReason: !config.token
        ? "GITHUB_TOKEN isn't set on the Worker, so edits can't be saved. Preview and test send still work."
        : status === "sending"
          ? "It is sending right now."
          : null,
      repo: config.repo,
      branch: config.branch,
    });
  } catch (err) {
    return fail(err);
  }
};

export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: "Invalid request body." });
  }

  const collection = body.collection;
  const key = typeof body.translationKey === "string" ? body.translationKey : "";
  const lang = body.lang === "en" ? "en" : body.lang === "zh-TW" ? "zh-TW" : null;
  const sha = typeof body.sha === "string" ? body.sha : "";
  if ((collection !== "posts" && collection !== "issues") || !key || !lang || !sha) {
    return json(400, { ok: false, error: "Missing issue, language or file version." });
  }

  const raw = (body.edits ?? {}) as Record<string, unknown>;
  const edits: Edits = {};
  for (const f of FIELDS) {
    if (raw[f] === undefined) continue;
    if (typeof raw[f] !== "string") return json(400, { ok: false, error: `"${f}" must be text.` });
    edits[f] = raw[f] as string;
  }
  if (raw.body !== undefined) {
    if (typeof raw.body !== "string") return json(400, { ok: false, error: "The body must be text." });
    edits.body = raw.body;
  }
  if (Object.keys(edits).length === 0) return json(400, { ok: false, error: "Nothing to save." });

  const entry = (await findEntries(collection, key))[lang];
  if (!entry?.sourcePath) {
    return json(404, { ok: false, error: "That issue has no published version in that language." });
  }

  // A campaign that is mid-send is reading its bodies from the current build;
  // a deploy landing halfway through would change the email between batches.
  const rows = await getCampaignsForKey(getNewsletterDb(), collection, key);
  if (rows.some((c) => c.status === "sending")) {
    return json(409, { ok: false, error: "It is sending right now — wait until it finishes." });
  }

  const config = cfg();
  try {
    const file = await getFile(config, entry.sourcePath);
    if (file.sha !== sha) {
      return json(409, {
        ok: false,
        error: "The file changed on GitHub since you opened it. Reload and re-apply your edit.",
      });
    }
    const next = applyEdits(file.content, edits);
    if (next === file.content) return json(200, { ok: true, unchanged: true });

    const commit = await putFile(
      config,
      entry.sourcePath,
      next,
      file.sha,
      `Edit newsletter (${lang}): ${key}\n\nEdited from /admin/newsletter.`,
    );
    const saved = parseDoc(next);
    return json(200, {
      ok: true,
      commitSha: commit.commitSha,
      commitUrl: commit.commitUrl,
      // The new blob sha, so a second save from the same page does not read as stale.
      sha: commit.blobSha || null,
      fields: saved.fields,
      body: saved.body,
    });
  } catch (err) {
    return fail(err);
  }
};

function fail(err: unknown): Response {
  if (err instanceof EditError) return json(400, { ok: false, error: err.message });
  if (err instanceof GhError) return json(err.status >= 400 && err.status < 600 ? err.status : 502, { ok: false, error: err.message });
  console.error("[admin] newsletter-edit failed", err);
  return json(500, { ok: false, error: "Something went wrong." });
}

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
