// When the "about to expire" reminder of an item fires. Shared by the
// notifications and the item form, so what the form announces is what happens.

export const DEFAULT_REMINDER_DAYS = 7;
export const MAX_REMINDER_DAYS = 3650;
const REMINDER_HOUR = 9;

// 0 is a real choice (the day itself), so it must never fall back to the default.
export function sanitizeReminderDays(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return DEFAULT_REMINDER_DAYS;
  return Math.min(MAX_REMINDER_DAYS, Math.floor(v));
}

// 9:00 local time, `reminderDays` before the expiration date ("YYYY-MM-DD").
export function reminderDate(expirationDate: string, reminderDays: number): Date {
  const [y, m, d] = expirationDate.split("-").map(Number);
  return new Date(y, m - 1, d - reminderDays, REMINDER_HOUR, 0, 0, 0);
}

// "Me le rappeler demain" on a reminder, by item id: when it comes back (epoch
// ms), and the expiration date it was about. Another date makes it void.
export type Snoozes = Record<string, { at: number; expires: string }>;

// 9:00 the day after `now`.
export function snoozeDate(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, REMINDER_HOUR, 0, 0, 0);
}

export function parseSnoozes(stored: string | null): Snoozes {
  try {
    const parsed = JSON.parse(stored ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// When an item's next reminder fires; null when there is none left.
export function nextReminder(
  item: { id: string; expiration_date: string | null; reminder_days: number },
  snoozes: Snoozes,
  now: Date = new Date()
): Date | null {
  if (!item.expiration_date) return null;
  const planned = reminderDate(item.expiration_date, item.reminder_days);
  if (planned > now) return planned;
  const snooze = snoozes[item.id];
  if (snooze?.expires !== item.expiration_date || !(snooze.at > now.getTime())) return null;
  return new Date(snooze.at);
}
