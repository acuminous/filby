const DAY = 24 * 60 * 60 * 1000;
const SEASONS = ['Winter', 'Spring', 'Summer', 'Autumn'];

const monthsFrom = (date, months) => new Date(Date.UTC(date.getFullYear(), date.getMonth() + months, 1));
const format = (date, options) => date.toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });

export const effectiveDate = (today) => monthsFrom(today, 3);
export const season = (date) => SEASONS[Math.floor(((date.getUTCMonth() + 1) % 12) / 3)];
export const longDate = (date) => format(date, { day: 'numeric', month: 'long', year: 'numeric' });
export const shortDate = (date) => format(date, { day: 'numeric', month: 'long' });
export const isoDate = (date) => date.toISOString().slice(0, 10);

export const dateAt = (range, day) => new Date(range.start.getTime() + day * DAY);
export const monthOffset = ({ start }, month) => (Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + month, 1) - start) / DAY;

export function timeline(today) {
  const start = monthsFrom(today, -14);
  const end = monthsFrom(today, 10);
  const offset = (time) => (time - start) / DAY;
  return {
    start,
    end,
    days: offset(end),
    today: offset(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())),
    lastYear: offset(Date.UTC(today.getFullYear() - 1, today.getMonth(), today.getDate())),
    next: offset(effectiveDate(today)),
  };
}
