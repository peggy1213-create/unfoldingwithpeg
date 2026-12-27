import { getNewsletterDb } from "../../db";
import { mailerFromEnv } from "../newsletter/ses";
import { claimDueReminders, finishReminder, forgetOld } from "./queries";
import { renderReminderEmail } from "./templates";

/** Kept small for the free plan's limits, which the newsletter tick shares. */
const BATCH = 5;

/** Sends the reminders that are due. Runs every minute from src/worker.ts. */
export async function runMapEmailTick(env: Record<string, unknown>) {
  const db = getNewsletterDb();
  const result = { claimed: 0, sent: 0, failed: 0 };

  if (new Date().getUTCMinutes() === 0) await forgetOld(db);

  const rows = await claimDueReminders(db, BATCH);
  result.claimed = rows.length;
  const mailer = mailerFromEnv(env);

  for (const row of rows) {
    if (!row.email || !row.token) {
      await finishReminder(db, row, "failed");
      continue;
    }
    const send = await mailer.send({
      to: row.email,
      ...renderReminderEmail({
        lang: row.lang,
        token: row.token,
        topic: row.topic ?? "",
        step: row.step ?? "",
      }),
    });
    if (send.ok) result.sent++;
    else {
      result.failed++;
      console.error(`[map-email] reminder failed: ${send.error}`);
    }
    await finishReminder(db, row, send.ok ? "sent" : send.retryable ? "retry" : "failed");
  }
  return result;
}
