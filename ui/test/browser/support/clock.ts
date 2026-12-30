import config from '../playwright.config.js';

const ZONE = config.use?.timezoneId as string;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function momentOf(date: string, time: string, weekday: string) {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const named = WEEKDAYS[new Date(wall).getUTCDay()];
  if (named !== weekday) throw new Error(`${date} is a ${named}, and not a ${weekday}`);
  return new Date(wall - aheadAt(wall - aheadAt(wall)));
}

function aheadAt(instant: number) {
  const { year, month, day, hour, minute, second } = Object.fromEntries(PARTS.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(year as number, (month as number) - 1, day, hour, minute, second) - instant;
}
