/**
 * Browser-side helpers shared by the admin's two editors (the blog post editor
 * and the email copy editor): talking to the admin API, and following a save
 * through its pull request and deploy.
 */

export const esc = (s: string): string => {
  const d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
};

export async function api(
  method: "GET" | "POST",
  url: string,
  payload?: unknown,
): Promise<{ ok: boolean; data: any }> {
  const res = await fetch(url, {
    method,
    ...(payload
      ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }
      : {}),
  });
  const data = await res.json().catch(() => ({ ok: false, error: "Unexpected response." }));
  return { ok: res.ok && data.ok !== false, data };
}

export type BannerKind = "ok" | "warn" | "";

/**
 * Follow a save to the end. `banner` paints the status line; the watcher owns
 * one timer, so starting a new watch stops the previous one.
 */
export interface WatcherText {
  /** Shown when the deploy succeeds; `link` is the "View run" anchor (or ""). */
  deployed?: (link: string) => string;
  /** Shown when a PR is opened; `link` is the anchor to it. */
  prOpened?: (link: string) => string;
  /** Called once, when a deploy that this watcher followed has succeeded. */
  onDeployed?: () => void;
}

export function createWatcher(
  editUrl: string,
  banner: (html: string, kind: BannerKind) => void,
  text: WatcherText = {},
) {
  let timer: number | undefined;
  const stop = () => clearInterval(timer);

  function watchDeploy(sha: string) {
    stop();
    const started = Date.now();
    banner("Saved. Waiting for the deploy to start…", "");
    const poll = async () => {
      const { ok, data } = await api("GET", `${editUrl}?status=${sha}`);
      if (!ok) return banner(esc(data.error ?? "Couldn't check the deploy."), "warn");
      const link = data.url ? ` <a href="${esc(data.url)}" target="_blank" rel="noreferrer">View run</a>` : "";
      if (data.state === "success") {
        stop();
        text.onDeployed?.();
        banner(text.deployed ? text.deployed(link) : `Saved and deployed — the new text is now in the email.${link}`, "ok");
      } else if (data.state === "failed") {
        stop();
        banner(`The deploy failed, so the site and email still have the OLD text. Check the run, then fix the file.${link}`, "warn");
      } else if (Date.now() - started > 15 * 60_000) {
        stop();
        banner(`Still not deployed after 15 minutes.${link}`, "warn");
      } else {
        banner(`Saved. ${data.state === "running" ? "Deploying…" : "Waiting for the deploy to start…"}${link}`, "");
      }
    };
    timer = window.setInterval(poll, 10_000);
    void poll();
  }

  /** Wait for a PR to be merged, then follow its deploy. */
  function watchPr(
    number: number,
    url: string,
    on: { merged: () => void; closed: () => void },
  ) {
    stop();
    const link = `<a href="${esc(url)}" target="_blank" rel="noreferrer">PR #${number}</a>`;
    banner(text.prOpened ? text.prOpened(link) : `Opened ${link}. Nothing goes live until you merge it. Editing is paused until then.`, "ok");
    const poll = async () => {
      const { ok, data } = await api("GET", `${editUrl}?pr=${number}`);
      if (!ok) return;
      if (data.state === "merged") {
        stop();
        on.merged();
        if (data.mergeSha) watchDeploy(data.mergeSha);
        else banner(`${link} was merged.`, "ok");
      } else if (data.state === "closed") {
        stop();
        on.closed();
        banner(`${link} was closed without merging, so the edit was not published. Reload to start again.`, "warn");
      }
    };
    timer = window.setInterval(poll, 15_000);
  }

  return { watchDeploy, watchPr, stop };
}
