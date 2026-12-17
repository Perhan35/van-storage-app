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
