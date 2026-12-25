export function formatDateTime(iso: string, locale = navigator.language) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: date.getSeconds() ? 'medium' : 'short' }).format(date);
}

const MINUTE = 60000;
const SPANS: [number, Intl.RelativeTimeFormatUnit][] = [
  [60, 'minute'],
  [24, 'hour'],
  [30, 'day'],
  [12, 'month'],
];

export function formatAgo(iso: string, now = Date.now(), locale = navigator.language) {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return iso;
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'always' });
  let count = Math.round((time - now) / MINUTE);
  if (count === 0) return 'just now';
  for (const [size, unit] of SPANS) {
    if (Math.abs(count) < size) return format.format(count, unit);
    count = Math.round(count / size);
  }
  return format.format(count, 'year');
}

export function timeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
