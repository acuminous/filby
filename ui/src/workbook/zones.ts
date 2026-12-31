const SECOND = 1000;
const DAY = 24 * 60 * 60 * SECOND;
const OFFSETS_HELD = 8192;
const REGION = /^(?!etc\/)[^/]+\//i;
const UTC = /^utc$/i;
const formats = new Map<string, Intl.DateTimeFormat>();
const steadyOffsets = new Map<string, number | null>();

export function zoneNames(...known: string[]): string[] {
  const supported = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  return [...new Set([...known, 'UTC', ...supported])].filter(isAcceptedZone).sort((a, b) => a.localeCompare(b));
}

export function isAcceptedZone(zone: string) {
  return UTC.test(zone) || (REGION.test(zone) && isZone(zone));
}

export function isZone(zone: string) {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return zone !== '';
  } catch {
    return false;
  }
}

export function zoneNamed(text: string, names: readonly string[]) {
  const wanted = text.trim().toLowerCase();
  return names.find((name) => name.toLowerCase() === wanted);
}

export function instantOf(date: string, time: string, zone: string): Date | undefined {
  const [, year, month, day] = /^(\d{4,})-(\d\d)-(\d\d)$/.exec(date) ?? [];
  const [, hour, minute] = /^(\d\d):(\d\d)/.exec(time) ?? [];
  if (!year || !hour || !isZone(zone)) return undefined;
  const wall = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  if (Number.isNaN(wall)) return undefined;
  const [offset] = offsetsOf(zone, wall);
  return offset === undefined ? undefined : new Date(wall - offset);
}

export function offsetAt(zone: string, instant: number) {
  const parts = formatOf(zone).formatToParts(instant);
  const part = (type: string) => Number(parts.find((each) => each.type === type)?.value);
  const shown = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return shown - Math.floor(instant / SECOND) * SECOND;
}

export function offsetIn(zone: string, instant: number) {
  const day = Math.floor(instant / DAY);
  const key = `${zone} ${day}`;
  let steady = steadyOffsets.get(key);
  if (steady === undefined) {
    const [first, last] = [offsetAt(zone, day * DAY), offsetAt(zone, (day + 1) * DAY)];
    steady = first === last ? first : null;
    if (steadyOffsets.size >= OFFSETS_HELD) steadyOffsets.clear();
    steadyOffsets.set(key, steady);
  }
  return steady ?? offsetAt(zone, instant);
}

export function offsetsOf(zone: string, wall: number): number[] {
  const either = new Set([offsetIn(zone, wall - DAY), offsetIn(zone, wall + DAY)]);
  return [...either].filter((offset) => offsetIn(zone, wall - offset) === offset).sort((a, b) => b - a);
}

function formatOf(zone: string) {
  const held = formats.get(zone);
  if (held) return held;
  const made = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  formats.set(zone, made);
  return made;
}
