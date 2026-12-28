import { dateAt, longDate, monthOffset, shortDate } from './dates.js';

export const LANES = [
  { name: 'Roaming in Switzerland', values: [[0, 5, 'Not offered'], [5, 17, 'Extra'], [17, 24, 'Included']] },
  { name: 'Unlimited plan, hotspot data', values: [[0, 9, '20 GB'], [9, 20, '50 GB'], [20, 24, 'No limit']] },
  { name: 'Student discount', values: [[0, 12, 'Ages 18 to 24'], [12, 24, 'Any student']] },
];

const LAST_LABELLED_START_MONTH = 8;

export const position = (range, day) => `${(day / range.days) * 100}%`;

export const layout = (range) =>
  LANES.map(({ name, values }) => ({
    name,
    values: values.map(([from, to, value]) => {
      const first = monthOffset(range, from);
      const end = monthOffset(range, to);
      return { value, first, end, left: position(range, first), width: `calc(${position(range, end - first)} - 4px)` };
    }),
  }));

export function years(range) {
  const months = Array.from({ length: 24 }, (_, month) => ({ month, date: dateAt(range, monthOffset(range, month)) }));
  return months
    .filter(({ month, date }) => date.getUTCMonth() === 0 || (month === 0 && date.getUTCMonth() <= LAST_LABELLED_START_MONTH))
    .map(({ month, date }) => ({ year: date.getUTCFullYear(), left: position(range, monthOffset(range, month)) }));
}

export function show(range, days) {
  const shown = layout(range).flatMap(({ values }) => values).map(({ first, end, value }) => ({ value, on: days.some((day) => day >= first && day < end) }));
  const label = days.length > 1 ? days.map((day) => dateAt(range, day).getUTCFullYear()).join(' and ') : longDate(dateAt(range, days[0]));
  const current = shown.filter(({ on }) => on).map(({ value }) => value);
  return { label, on: shown.map(({ on }) => on), description: `${label}: ${current.join(', ')}` };
}

export const comingQuestion = (range) => `What’s coming on ${shortDate(dateAt(range, range.next))}?`;
