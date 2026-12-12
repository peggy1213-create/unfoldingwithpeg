import { getNewsletterDb } from "../../db";
import { mailerFromEnv } from "../newsletter/ses";
import {
  claimDueAdminEmails,
  finishAdminEmail,
  normalizeRecipients,
  type AdminEmailResult,
} from "./queries";
import { applyPlaceholders, withEmailFallback } from "./personalize";
import { renderAdminEmail } from "./send-email";

export interface AdminEmailTickResult {
  claimed: number;
  sent: number;
  failed: number;
}

/**
 * One pass of the scheduled admin-email sender, called from the Worker's
 * `scheduled` handler every minute, alongside the newsletter tick.
 *
 * Simpler than the newsletter: a row is claimed, every recipient on it is
 * sent to in this same pass, and the row is marked done. There is no
 * per-recipient ledger to resume from because the recipient list is small by
 * construction (see ADMIN_EMAIL_MAX_RECIPIENTS) — the whole thing is sized to
 * fit in one tick, not spread across several the way a campaign is.
 */
export async function runAdminEmailTick(
  env: Record<string, unknown>,
): Promise<AdminEmailTickResult> {
  const result: AdminEmailTickResult = { claimed: 0, sent: 0, failed: 0 };
  const db = getNewsletterDb();
  const now = new Date().toISOString();

  let claimed;
  try {
    claimed = await claimDueAdminEmails(db, now);
  } catch (err) {
    console.error("[admin] claim failed", err);
    return result;
  }
  result.claimed = claimed.length;
  if (claimed.length === 0) return result;

  const mailer = mailerFromEnv(env);

  for (const row of claimed) {
    let recipients: ReturnType<typeof normalizeRecipients> = [];
    try {
      recipients = normalizeRecipients(JSON.parse(row.recipients));
    } catch {
      console.error(`[admin] email ${row.id} has unparseable recipients`);
    }

    const results: AdminEmailResult[] = [];

    for (const { to, vars } of recipients) {
      // `vars` is empty for a plain broadcast, in which case
      // applyPlaceholders leaves the template untouched — one path for
      // both. `Email` is always available even without a sheet column
      // named that.
      const personalizedVars = withEmailFallback(vars, to);
      const rendered = renderAdminEmail(
        applyPlaceholders(row.subject, personalizedVars),
        applyPlaceholders(row.body, personalizedVars),
      );

      // unsubscribeUrl deliberately omitted — see the same note in
      // pages/admin/api/send-email.ts.
      const send = await mailer.send({
        to,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      results.push({ to, ok: send.ok, error: send.ok ? undefined : send.error });
      if (send.ok) result.sent++;
      else result.failed++;
    }

    // "failed" only when NOTHING went out — a mixed batch is still "sent",
    // with the per-recipient failures visible in result_json on the admin
    // page. There is no retry: SES throttling or a bad address is recorded,
    // not requeued, which matches there being no per-recipient ledger to
    // retry from.
    const status = recipients.length > 0 && results.every((r) => !r.ok)
      ? "failed"
      : "sent";
    try {
      await finishAdminEmail(db, row.id, status, results);
    } catch (err) {
      console.error(`[admin] failed to record outcome for ${row.id}`, err);
    }
  }

  return result;
}
