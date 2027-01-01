/**
 * Validation for scheduling a newsletter send from /admin/newsletter.
 *
 * Pure, so the rules that stop a bad send are testable without a database.
 */

/** A send must be at least this far ahead, so it cannot fire before the user can change their mind. */
export const MIN_LEAD_MS = 2 * 60 * 1000;
/** Far-future times are almost always a typo'd year. */
export const MAX_LEAD_MS = 366 * 24 * 60 * 60 * 1000;

export type ScheduleInputResult =
  | { ok: true; scheduledAt: string; tiers?: number[] }
  | { ok: false; error: string };

export function validateScheduleInput(
  raw: { scheduledAt?: unknown; tiers?: unknown },
  now: number,
): ScheduleInputResult {
  if (typeof raw.scheduledAt !== "string" || raw.scheduledAt.trim() === "") {
    return { ok: false, error: "Pick a send time." };
  }
  const parsed = Date.parse(raw.scheduledAt);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: "That send time is not a valid date." };
  }
  if (parsed < now + MIN_LEAD_MS) {
    return { ok: false, error: "The send time must be at least 2 minutes from now." };
  }
  if (parsed > now + MAX_LEAD_MS) {
    return { ok: false, error: "The send time is more than a year away — check the year." };
  }

  let tiers: number[] | undefined;
  if (raw.tiers !== undefined && raw.tiers !== null) {
    if (
      !Array.isArray(raw.tiers) ||
      !raw.tiers.every((n) => Number.isInteger(n) && n >= 1 && n <= 4)
    ) {
      return { ok: false, error: "Tiers must be whole numbers from 1 to 4." };
    }
    // An empty list means "every tier", the same as omitting it.
    if (raw.tiers.length > 0) {
      tiers = [...new Set(raw.tiers as number[])].sort((a, b) => a - b);
    }
  }

  return { ok: true, scheduledAt: new Date(parsed).toISOString(), ...(tiers ? { tiers } : {}) };
}
