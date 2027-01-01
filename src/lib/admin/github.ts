/**
 * Minimal GitHub contents API client for the admin newsletter editor.
 *
 * Reads work without a token on a public repo (rate-limited); writing needs
 * `GITHUB_TOKEN`, a fine-grained token limited to this one repository with
 * Contents: read and write. It is a Worker secret, never in wrangler.jsonc —
 * this repository is public.
 */

const DEFAULT_REPO = "peggy1213-create/unfoldingwithpeg";
const DEFAULT_BRANCH = "main";

export interface GhConfig {
  token?: string;
  repo: string;
  branch: string;
}

export function ghConfig(env: Record<string, unknown>): GhConfig {
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  return {
    token: str(env.GITHUB_TOKEN),
    repo: str(env.GITHUB_REPO) ?? DEFAULT_REPO,
    branch: str(env.NEWSLETTER_EDIT_BRANCH) ?? DEFAULT_BRANCH,
  };
}

export class GhError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function gh(cfg: GhConfig, path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "newsletter-admin",
      ...(cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {}),
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  return res;
}

const encodePath = (p: string) => p.split("/").map(encodeURIComponent).join("/");

function fromBase64(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/** GitHub's own explanation of a failure, when it gave one. */
async function ghMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string };
    return data.message ? ` (${data.message})` : "";
  } catch {
    return "";
  }
}

export async function getFile(cfg: GhConfig, path: string): Promise<{ content: string; sha: string }> {
  const res = await gh(cfg, `/contents/${encodePath(path)}?ref=${encodeURIComponent(cfg.branch)}`);

  // Without a token the API is rate-limited per IP, and Workers share IPs, so
  // a 403 here is routinely "rate limit exceeded". The raw host has no such
  // cap, so read from it instead. There is no blob sha that way, which is
  // fine: without a token nothing can be saved anyway.
  if (!cfg.token && (res.status === 403 || res.status === 429)) {
    const raw = await fetch(
      `https://raw.githubusercontent.com/${cfg.repo}/${encodeURIComponent(cfg.branch)}/${encodePath(path)}`,
      { headers: { "User-Agent": "newsletter-admin" } },
    );
    if (raw.ok) return { content: await raw.text(), sha: "" };
  }

  if (res.status === 404) {
    throw new GhError(
      cfg.token
        ? `${path} isn't on branch "${cfg.branch}", or the token can't see ${cfg.repo}.`
        : `${path} isn't on branch "${cfg.branch}".`,
      404,
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw new GhError(
      `GitHub refused the read${await ghMessage(res)}. ` +
        (cfg.token
          ? `Check GITHUB_TOKEN can read ${cfg.repo} (Contents: read).`
          : "Set GITHUB_TOKEN on the Worker to avoid GitHub's anonymous rate limit."),
      res.status,
    );
  }
  if (!res.ok) throw new GhError(`GitHub read failed (${res.status})${await ghMessage(res)}.`, res.status);
  const data = (await res.json()) as { content?: string; sha?: string; encoding?: string };
  if (typeof data.content !== "string" || data.encoding !== "base64" || !data.sha) {
    throw new GhError("GitHub returned an unexpected response for that file.", 502);
  }
  return { content: fromBase64(data.content), sha: data.sha };
}

/** Commit `content` to `path`. `sha` must be the blob sha the edit was based on. */
export async function putFile(
  cfg: GhConfig,
  path: string,
  content: string,
  sha: string,
  message: string,
): Promise<{ commitSha: string; commitUrl: string; blobSha: string }> {
  if (!cfg.token) throw new GhError("GITHUB_TOKEN is not set, so edits can't be saved.", 503);
  const res = await gh(cfg, `/contents/${encodePath(path)}`, {
    method: "PUT",
    body: JSON.stringify({ message, content: toBase64(content), sha, branch: cfg.branch }),
  });
  if (res.status === 409 || res.status === 422) {
    throw new GhError("The file changed on GitHub since you opened it. Reload and re-apply your edit.", 409);
  }
  if (res.status === 401 || res.status === 403 || res.status === 404) {
    throw new GhError("GitHub refused the write. Check the token has Contents: write on this repository.", res.status);
  }
  if (!res.ok) throw new GhError(`GitHub write failed (${res.status}).`, res.status);
  const data = (await res.json()) as {
    commit?: { sha?: string; html_url?: string };
    content?: { sha?: string };
  };
  return {
    commitSha: data.commit?.sha ?? "",
    commitUrl: data.commit?.html_url ?? "",
    blobSha: data.content?.sha ?? "",
  };
}

export interface DeployStatus {
  state: "pending" | "running" | "success" | "failed";
  url: string | null;
}

/** The deploy workflow's run for a commit, as one word and a link. */
export async function getDeployStatus(cfg: GhConfig, sha: string): Promise<DeployStatus> {
  const res = await gh(cfg, `/actions/runs?head_sha=${encodeURIComponent(sha)}&per_page=20`);
  if (!res.ok) throw new GhError(`GitHub read failed (${res.status}).`, res.status);
  const data = (await res.json()) as {
    workflow_runs?: { name?: string; status?: string; conclusion?: string | null; html_url?: string }[];
  };
  const run = (data.workflow_runs ?? []).find((r) => /deploy/i.test(r.name ?? ""));
  if (!run) return { state: "pending", url: null };
  if (run.status !== "completed") {
    return { state: run.status === "queued" ? "pending" : "running", url: run.html_url ?? null };
  }
  return { state: run.conclusion === "success" ? "success" : "failed", url: run.html_url ?? null };
}
