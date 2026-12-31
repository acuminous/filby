import { offsetIn, offsetsOf } from './zones';

export type Moment = { seconds: number; fraction: string };

const SECOND = 1000;
const STAMP = /^(?:timestamp(?:\s*\(\d+\))?\s+with\s+time\s+zone|timestamptz(?:\s*\(\d+\))?)$/i;
const READ = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d{1,2}):(\d\d)(?::(\d\d)(?:\.(\d+))?)?)?(?:\s*(Z|[+-]\d{1,2}(?::?\d\d){0,2}))?$/i;
const OFFSET_PARTS = /^([+-])(\d{1,2})(?::?(\d\d))?(?::?(\d\d))?$/;
const UNZONED = /^(?:[+-]?infinity|epoch)$/i;
const OFFSET = /\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*[ap]m)?\s*[+-]\d{1,2}(?::?\d{2}){0,2}$/i;
const ZULU = /\d\s*z$/i;
const ABBREVIATION = /[\s\d][a-z]{3,5}$/i;
const NAMED = /[a-z_]+(?:\/[a-z0-9_+-]+)+$/i;

type Read = { wall: number; fraction: string; offset: number | undefined };

export function isStamp(type: string) {
  return STAMP.test(type.trim());
}

function read(text: string): Read | undefined {
  const [, year, month, day, hour, minute = '0', second = '0', decimals = '', zone] = READ.exec(text.trim()) ?? [];
  if (year === undefined || (zone !== undefined && hour === undefined)) return undefined;
  const date = new Date(Date.UTC(2000, 0, 1, Number(hour ?? 0), Number(minute), Number(second)));
  date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  const kept = date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day) && Number(hour ?? 0) < 24 && Number(minute) < 60 && Number(second) < 60;
  if (!kept) return undefined;
  const offset = zone === undefined ? undefined : offsetOf(zone);
  return Number.isNaN(offset) ? undefined : { wall: date.getTime(), fraction: decimals.replace(/0+$/, ''), offset };
}

function offsetOf(zone: string) {
  if (/^z$/i.test(zone)) return 0;
  const [, sign, hours, minutes = '0', seconds = '0'] = OFFSET_PARTS.exec(zone) ?? [];
  if (hours === undefined || Number(hours) > 15 || Number(minutes) > 59 || Number(seconds) > 59) return Number.NaN;
  return (sign === '-' ? -1 : 1) * (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * SECOND;
}

export function momentOf(text: string): Moment | undefined {
  const found = read(text);
  return found?.offset === undefined ? undefined : { seconds: (found.wall - found.offset) / SECOND, fraction: found.fraction };
}

export function comparableStamp(text: string) {
  const moment = momentOf(text);
  if (!moment) return text;
  return moment.fraction ? `${moment.seconds}.${moment.fraction}` : String(moment.seconds);
}

export function compareStamps(a: string, b: string) {
  const [one, other] = [momentOf(a), momentOf(b)];
  if (!one || !other) return a < b ? -1 : a > b ? 1 : 0;
  return one.seconds - other.seconds || (one.fraction < other.fraction ? -1 : one.fraction > other.fraction ? 1 : 0);
}

export function shownStamp(text: string, zone: string) {
  const moment = momentOf(text);
  if (!moment) return text;
  const instant = moment.seconds * SECOND;
  const shown = written(instant + offsetIn(zone, instant), moment.fraction, offsetIn(zone, instant));
  const back = shown === undefined ? undefined : momentOf(shown);
  return shown !== undefined && back?.seconds === moment.seconds && back.fraction === moment.fraction ? shown : text;
}

export function enteredStamp(text: string, zone: string): { value: string } | { refused: string } {
  const typed = text.trim();
  if (UNZONED.test(typed)) return { value: text };
  const found = read(typed);
  if (found?.offset !== undefined) return { value: text };
  if (!found) return [OFFSET, ZULU, ABBREVIATION, NAMED].some((zoned) => zoned.test(typed)) ? { value: text } : { refused: `"${typed}" is not a date and time such as 2027-06-01 09:00` };
  const [offset] = offsetsOf(zone, found.wall);
  const value = offset === undefined ? undefined : written(found.wall, found.fraction, offset);
  return value === undefined ? { refused: `${typed} is not a time in ${zone}` } : { value };
}

function written(wall: number, fraction: string, offset: number) {
  const date = new Date(wall);
  const year = date.getUTCFullYear();
  if (Number.isNaN(year) || year < 0 || year > 9999) return undefined;
  const [day, time] = [date.toISOString().slice(0, 10), date.toISOString().slice(11, 19)];
  const seconds = Math.abs(offset) / SECOND;
  const [hours, minutes, rest] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return `${day} ${time}${fraction ? `.${fraction}` : ''}${offset < 0 ? '-' : '+'}${two(hours)}:${two(minutes)}${rest ? `:${two(rest)}` : ''}`;
}

function two(value: number) {
  return String(value).padStart(2, '0');
}
