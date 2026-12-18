function pad(n: number): string {
  return n.toString().padStart(2, "0");
}

// Parses "YYYY-MM-DD" by components (not `new Date(iso)`) to avoid UTC/local
// timezone shifts when the date has no time component.
export function formatExpiration(iso: string, locale: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (locale.startsWith("fr")) return `${pad(d)}.${pad(m)}.${y}`;
  return new Date(y, m - 1, d).toLocaleDateString(locale);
}

// "5 janvier 2027", in the app's language.
export function formatLongDate(date: Date, locale: string): string {
  const text = date.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
  // French writes the first of the month "1er", which Intl doesn't know.
  return locale.startsWith("fr") ? text.replace(/^1 /, "1er ") : text;
}

export function formatLongIso(iso: string, locale: string): string {
  return formatLongDate(parseIsoDate(iso), locale);
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

// Stays in the month it lands on: August 31 plus 6 months is the last day of
// February, not March 3.
export function addMonths(date: Date, months: number): Date {
  const lastDay = new Date(date.getFullYear(), date.getMonth() + months + 1, 0);
  return new Date(
    lastDay.getFullYear(),
    lastDay.getMonth(),
    Math.min(date.getDate(), lastDay.getDate())
  );
}

export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// The DB stores timestamps the way SQLite's datetime('now') writes them:
// "YYYY-MM-DD HH:MM:SS", UTC. Older backups also carry ISO strings
// ("2026-09-08T17:06:17.334Z"), and the two don't sort or compare as text
// ("T" > " "), so anything coming in from outside is folded to the SQLite
// form. Unparseable or missing values become "now".
const SQLITE_TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

export function toSqliteTimestamp(value: unknown, now: Date = new Date()): string {
  if (typeof value === "string" && SQLITE_TIMESTAMP.test(value)) return value;
  const parsed = typeof value === "string" ? new Date(value) : null;
  const d = parsed && !Number.isNaN(parsed.getTime()) ? parsed : now;
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  );
}
