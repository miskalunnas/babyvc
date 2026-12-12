const LOCALE = 'en-US';

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date as "YYYY-MM-DD". */
export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "11:30 AM" */
export function formatTime(d: Date): string {
  return d.toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' });
}

/** "Saturday, December 12" */
export function formatLongDate(d: Date): string {
  return d.toLocaleDateString(LOCALE, { weekday: 'long', month: 'long', day: 'numeric' });
}

/** "Saturday, December 12, 2026, 11:30 AM" */
export function formatNowLabel(d: Date): string {
  return `${formatLongDate(d)}, ${d.getFullYear()}, ${formatTime(d)}`;
}

/** "Sat" */
export function formatWeekdayShort(d: Date): string {
  return d.toLocaleDateString(LOCALE, { weekday: 'short' });
}

/** "16:00" -> "4:00 PM" */
export function formatClock(hhmm: string): string {
  const minutes = minutesOf(hhmm);
  if (minutes === null) return hhmm;
  const h24 = Math.floor(minutes / 60);
  const m = minutes % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad(m)} ${h24 < 12 ? 'AM' : 'PM'}`;
}

/** "16:00" -> 960. Returns null if the string is not a valid 24-hour time. */
export function minutesOf(hhmm: string | undefined): number | null {
  if (!hhmm) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

export function minutesNow(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

const TWELVE_HOUR = /\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\b/i;
const TWENTY_FOUR_HOUR = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;

/** Finds a clock time written inside free text ("... at 4:00 PM ...") and returns it as "HH:MM". */
export function extractTime(text: string): string | undefined {
  const twelve = TWELVE_HOUR.exec(text);
  if (twelve) {
    const hour = Number(twelve[1]);
    const minute = Number(twelve[2] ?? '0');
    if (hour >= 1 && hour <= 12 && minute <= 59) {
      const isPm = twelve[3].toLowerCase() === 'p';
      const h24 = (hour % 12) + (isPm ? 12 : 0);
      return `${pad(h24)}:${pad(minute)}`;
    }
  }
  const twentyFour = TWENTY_FOUR_HOUR.exec(text);
  if (twentyFour) return `${pad(Number(twentyFour[1]))}:${twentyFour[2]}`;
  return undefined;
}

export function hasTimeInText(text: string): boolean {
  return extractTime(text) !== undefined;
}

export function greetingFor(d: Date): string {
  const h = d.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/** "just now", "12 minutes ago", "2 hours ago" */
export function formatAgo(from: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - from.getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes === 1) return '1 minute ago';
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
}
