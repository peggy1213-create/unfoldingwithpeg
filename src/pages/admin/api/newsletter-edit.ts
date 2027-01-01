import type { APIRoute } from "astro";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { getCampaignsForKey } from "../../../lib/newsletter/queries";
import { EditError, FIELDS, applyEdits, parseDoc, type Edits } from "../../../lib/admin/frontmatter-edit";
import { GhError, getDeployStatus, getFile, getPrStatus, ghConfig, openEditPr, putFile } from "../../../lib/admin/github";
import { emailCopyKey, getEmailCopies, getNewsletterEntries, type NewsletterEntry } from "../../../utils/newsletter";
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

  // Whether a PR this editor opened has been merged (and so is deploying).
  const pr = url.searchParams.get("pr");
  if (pr !== null) {
    if (!/^\d{1,7}$/.test(pr)) return json(400, { ok: false, error: "Bad PR number." });
    try {
      return json(200, { ok: true, ...(await getPrStatus(config, Number(pr))) });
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

    const copies = await getEmailCopies();
    return json(200, {
      ok: true,
      collection,
      translationKey: key,
      langs,
      emailCopy: LANGS.filter((l) => copies.has(emailCopyKey(collection, key, l))),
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
  if ((collection !== "posts" && collection !== "issues") || !key) {
    return json(400, { ok: false, error: "Missing issue." });
  }
  // "main" commits straight to the base branch (and so deploys at once);
  // "pr" puts the edit on a new branch and opens a pull request instead.
  const mode = body.mode === "pr" ? "pr" : "main";

  const langsIn = (body.langs ?? {}) as Record<string, { sha?: unknown; edits?: unknown }>;
  const jobs: { lang: Lang; sha: string; edits: Edits }[] = [];
  for (const lang of LANGS) {
    const job = langsIn[lang];
    if (!job) continue;
    const sha = typeof job.sha === "string" ? job.sha : "";
    const raw = (job.edits ?? {}) as Record<string, unknown>;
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
    if (!sha || Object.keys(edits).length === 0) {
      return json(400, { ok: false, error: `${lang}: missing file version or nothing to save.` });
    }
    jobs.push({ lang, sha, edits });
  }
  if (jobs.length === 0) return json(400, { ok: false, error: "Nothing to save." });

  const entries = await findEntries(collection, key);
  for (const j of jobs) {
    if (!entries[j.lang]?.sourcePath) {
      return json(404, { ok: false, error: `${j.lang}: that issue has no published version in that language.` });
    }
  }

  // A campaign that is mid-send is reading its bodies from the current build;
  // a deploy landing halfway through would change the email between batches.
  const rows = await getCampaignsForKey(getNewsletterDb(), collection, key);
  if (rows.some((c) => c.status === "sending")) {
    return json(409, { ok: false, error: "It is sending right now — wait until it finishes." });
  }

  const config = cfg();
  try {
    // Read and apply everything first, so a bad edit in the second language
    // is refused before the first has been written anywhere.
    const prepared: { lang: Lang; path: string; sha: string; content: string }[] = [];
    const results: Record<string, { sha: string | null; fields: unknown; body: string }> = {};
    for (const j of jobs) {
      const path = entries[j.lang]!.sourcePath!;
      const file = await getFile(config, path);
      if (file.sha !== j.sha) {
        return json(409, {
          ok: false,
          error: `${j.lang}: the file changed on GitHub since you opened it. Reload and re-apply your edit.`,
        });
      }
      const next = applyEdits(file.content, j.edits);
      if (next === file.content) continue;
      const saved = parseDoc(next);
      results[j.lang] = { sha: null, fields: saved.fields, body: saved.body };
      prepared.push({ lang: j.lang, path, sha: file.sha, content: next });
    }
    if (prepared.length === 0) return json(200, { ok: true, unchanged: true });

    const message = (lang: Lang) => `Edit newsletter (${lang}): ${key}\n\nEdited from /admin/newsletter.`;

    if (mode === "pr") {
      const langs = prepared.map((p) => p.lang).join(" + ");
      const pr = await openEditPr(config, {
        branchName: `newsletter-edit/${key.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 60)}-${Date.now().toString(36)}`,
        title: `Edit newsletter: ${key} (${langs})`,
        body:
          `Edit to \`${collection}/${key}\` (${langs}), made from /admin/newsletter.\n\n` +
          prepared.map((p) => `- \`${p.path}\``).join("\n") +
          `\n\nMerging deploys the site, and the email body is rebuilt by that deploy.`,
        files: prepared.map((p) => ({ path: p.path, content: p.content, sha: p.sha, message: message(p.lang) })),
      });
      // The blob shas are on the PR branch, not main, so the editor must not
      // reuse them for another save; it locks until the PR is merged or closed.
      return json(200, { ok: true, mode, prNumber: pr.prNumber, prUrl: pr.prUrl, branch: pr.branch, results });
    }

    let lastCommit = { commitSha: "", commitUrl: "" };
    for (const p of prepared) {
      const commit = await putFile(config, p.path, p.content, p.sha, message(p.lang));
      results[p.lang].sha = commit.blobSha || null;
      lastCommit = commit;
    }
    return json(200, { ok: true, mode, commitSha: lastCommit.commitSha, commitUrl: lastCommit.commitUrl, results });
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
