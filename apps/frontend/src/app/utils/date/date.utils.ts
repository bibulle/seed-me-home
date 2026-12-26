const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

// They are slow to create, and used for each line at each refresh of the page
const dateFormats = new Map<string, Intl.DateTimeFormat>();
const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();

/** For example "Dec 26, 2026, 6:39 PM" (UTC) */
export function formatDateTime(date: Date | number, lang = 'en'): string {
  if (!dateFormats.has(lang)) {
    dateFormats.set(lang, new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }));
  }
  return dateFormats.get(lang).format(date);
}

/** For example "in 3 hours" */
export function formatFromNow(date: number, lang = 'en'): string {
  if (!relativeFormats.has(lang)) {
    relativeFormats.set(lang, new Intl.RelativeTimeFormat(lang));
  }
  const seconds = Math.round((date - Date.now()) / 1000);
  const units: [number, Intl.RelativeTimeFormatUnit][] = [
    [YEAR, 'year'],
    [MONTH, 'month'],
    [DAY, 'day'],
    [HOUR, 'hour'],
    [MINUTE, 'minute'],
  ];
  const [length, unit] = units.find(([l]) => Math.abs(seconds) >= l) || [1, 'second'];
  return relativeFormats.get(lang).format(Math.round(seconds / length), unit);
}
