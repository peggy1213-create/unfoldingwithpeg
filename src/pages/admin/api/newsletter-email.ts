import type { APIRoute } from "astro";
// Worker bindings and secrets — see src/pages/api/newsletter/subscribe.ts for
// why this import, not `Astro.locals.runtime.env`, is how they're reached.
import { env } from "cloudflare:workers";
import { getNewsletterDb } from "../../../db";
import { getCampaignsForKey } from "../../../lib/newsletter/queries";
import { EMAIL_SPEC, EditError, applyEdits, parseDoc } from "../../../lib/admin/frontmatter-edit";
import { GhError, deleteFile, getDeployStatus, getFile, getPrStatus, ghConfig, openEditPr, putFile } from "../../../lib/admin/github";
import { getNewsletterEntries, type NewsletterEntry } from "../../../utils/newsletter";
import type { Lang } from "../../../utils/i18n";

// Calls GitHub and reads D1 — must run server-side.
export const prerender = false;

/**
 * Read and write an issue's EMAIL COPY: wording used in the newsletter email
 * instead of the blog post's (src/content/emails/<key>.<lang>.md).
 *
 * A copy is a separate file, so writing it can never change the blog post.
 * Saving goes through the same GitHub commit / pull request path as the post
 * editor (src/pages/admin/api/newsletter-edit.ts), and the same rules apply:
 * the path is computed here from the issue's key, never taken from a request.
 *
 * Authorization is NOT checked here: see src/middleware.ts (/admin prefix).
 */

const LANGS: Lang[] = ["zh-TW", "en"];
const cfg = () => ghConfig(env as unknown as Record<string, unknown>);
const copyPath = (key: string, lang: Lang) => `src/content/emails/${key}.${lang}.md`;
const COPY_FIELDS = Object.keys(EMAIL_SPEC);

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

/** The copy file, or null when there isn't one yet. */
async function readCopy(config: ReturnType<typeof cfg>, key: string, lang: Lang) {
  try {
    return await getFile(config, copyPath(key, lang));
  } catch (err) {
    if (err instanceof GhError && err.status === 404) return null;
    throw err;
  }
}

export const GET: APIRoute = async ({ url }) => {
  // Progress of a save: a commit's deploy, or whether a PR was merged.
  const sha = url.searchParams.get("status");
  if (sha !== null) {
    if (!/^[0-9a-f]{7,40}$/.test(sha)) return json(400, { ok: false, error: "Bad commit." });
    try {
      return json(200, { ok: true, ...(await getDeployStatus(cfg(), sha)) });
    } catch (err) {
      return fail(err);
    }
  }
  const pr = url.searchParams.get("pr");
  if (pr !== null) {
    if (!/^\d{1,7}$/.test(pr)) return json(400, { ok: false, error: "Bad PR number." });
    try {
      return json(200, { ok: true, ...(await getPrStatus(cfg(), Number(pr))) });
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
    return json(404, { ok: false, error: "That issue isn't in the published content." });
  }

  const config = cfg();
  try {
    const langs: Record<string, unknown> = {};
    await Promise.all(
      LANGS.map(async (lang) => {
        const e = entries[lang];
        if (!e?.sourcePath) return;
        const [blogFile, copyFile] = await Promise.all([
          getFile(config, e.sourcePath),
          readCopy(config, key, lang),
        ]);
        const blog = parseDoc(blogFile.content);
        const copy = copyFile ? parseDoc(copyFile.content, EMAIL_SPEC) : null;
        langs[lang] = {
          blog: {
            title: blog.fields.title.value,
            description: blog.fields.description.value,
            tldr: blog.fields.tldr.value,
            subject: blog.fields.newsletterSubject.value,
            body: blog.body,
          },
          copy: {
            exists: Boolean(copyFile),
            sha: copyFile?.sha ?? null,
            fields: copy?.fields ?? null,
            body: copy?.body ?? "",
          },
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
  if ((collection !== "posts" && collection !== "issues") || !key) {
    return json(400, { ok: false, error: "Missing issue." });
  }
  const mode = body.mode === "pr" ? "pr" : "main";

  const langsIn = (body.langs ?? {}) as Record<string, { sha?: unknown; fields?: unknown; body?: unknown }>;
  const jobs: { lang: Lang; sha: string | null; fields: Record<string, string>; body: string }[] = [];
  for (const lang of LANGS) {
    const job = langsIn[lang];
    if (!job) continue;
    const raw = (job.fields ?? {}) as Record<string, unknown>;
    const fields: Record<string, string> = {};
    for (const f of COPY_FIELDS) {
      const v = raw[f] ?? "";
      if (typeof v !== "string") return json(400, { ok: false, error: `"${f}" must be text.` });
      fields[f] = v;
    }
    if (job.body !== undefined && typeof job.body !== "string") {
      return json(400, { ok: false, error: "The body must be text." });
    }
    if (job.sha !== null && job.sha !== undefined && typeof job.sha !== "string") {
      return json(400, { ok: false, error: "Bad file version." });
    }
    jobs.push({ lang, sha: (job.sha as string | null | undefined) || null, fields, body: (job.body as string) ?? "" });
  }
  if (jobs.length === 0) return json(400, { ok: false, error: "Nothing to save." });

  const entries = await findEntries(collection, key);
  for (const j of jobs) {
    if (!entries[j.lang]) {
      return json(404, { ok: false, error: `${j.lang}: that issue has no published version in that language.` });
    }
  }

  // Same reason as the post editor: a deploy landing mid-send would change the
  // email between batches.
  const rows = await getCampaignsForKey(getNewsletterDb(), collection, key);
  if (rows.some((c) => c.status === "sending")) {
    return json(409, { ok: false, error: "It is sending right now — wait until it finishes." });
  }

  const config = cfg();
  try {
    type Op = { lang: Lang; path: string; sha?: string; content: string; delete?: boolean };
    const ops: Op[] = [];
    const results: Record<string, { sha: string | null; exists: boolean }> = {};

    for (const j of jobs) {
      const path = copyPath(key, j.lang);
      const current = await readCopy(config, key, j.lang);

      if (current ? current.sha !== j.sha : j.sha !== null) {
        return json(409, {
          ok: false,
          error: `${j.lang}: the email copy changed on GitHub since you opened it. Reload and re-apply your edit.`,
        });
      }

      const blank = Object.values(j.fields).every((v) => v.trim() === "") && j.body.trim() === "";
      if (blank) {
        // Nothing left to override: remove the file rather than keep an inert one.
        if (current) ops.push({ lang: j.lang, path, sha: current.sha, content: "", delete: true });
        continue;
      }

      const base =
        current?.content ??
        `---\ntranslationKey: ${JSON.stringify(key)}\nlang: ${JSON.stringify(j.lang)}\nsource: ${JSON.stringify(collection)}\n---\n`;
      const next = applyEdits(base, { ...j.fields, body: j.body }, { spec: EMAIL_SPEC, bodyRequired: false });
      if (current && next === current.content) continue;
      ops.push({ lang: j.lang, path, sha: current?.sha, content: next });
    }
    if (ops.length === 0) return json(200, { ok: true, unchanged: true });

    const message = (op: Op) =>
      `${op.delete ? "Remove" : "Edit"} email copy (${op.lang}): ${key}\n\nEdited from /admin/newsletter.`;

    if (mode === "pr") {
      const langs = ops.map((o) => o.lang).join(" + ");
      const pr = await openEditPr(config, {
        branchName: `email-copy/${key.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 60)}-${Date.now().toString(36)}`,
        title: `Edit email copy: ${key} (${langs})`,
        body:
          `Email-only wording for \`${collection}/${key}\` (${langs}), made from /admin/newsletter.\n` +
          `The blog post itself is not changed.\n\n` +
          ops.map((o) => `- ${o.delete ? "removes" : "writes"} \`${o.path}\``).join("\n") +
          `\n\nMerging deploys the site, and the email body is rebuilt by that deploy.`,
        files: ops.map((o) => ({ path: o.path, content: o.content, sha: o.sha, delete: o.delete, message: message(o) })),
      });
      return json(200, { ok: true, mode, prNumber: pr.prNumber, prUrl: pr.prUrl, branch: pr.branch, results });
    }

    let last = { commitSha: "", commitUrl: "" };
    for (const o of ops) {
      if (o.delete) {
        last = await deleteFile(config, o.path, o.sha!, message(o));
        results[o.lang] = { sha: null, exists: false };
      } else {
        const put = await putFile(config, o.path, o.content, o.sha, message(o));
        last = put;
        results[o.lang] = { sha: put.blobSha || null, exists: true };
      }
    }
    return json(200, { ok: true, mode, commitSha: last.commitSha, commitUrl: last.commitUrl, results });
  } catch (err) {
    return fail(err);
  }
};

function fail(err: unknown): Response {
  if (err instanceof EditError) return json(400, { ok: false, error: err.message });
  if (err instanceof GhError) return json(err.status >= 400 && err.status < 600 ? err.status : 502, { ok: false, error: err.message });
  console.error("[admin] newsletter-email failed", err);
  return json(500, { ok: false, error: "Something went wrong." });
}

function json(status: number, data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
