const MINUTE = 60000;
const REGION = /^(?!etc\/)[^/]+\//i;
const UTC = /^utc$/i;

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
  const first = wall - offsetAt(zone, wall);
  return new Date(wall - offsetAt(zone, first));
}

export function offsetAt(zone: string, instant: number) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(instant);
  const part = (type: string) => Number(parts.find((each) => each.type === type)?.value);
  const shown = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'));
  return shown - Math.floor(instant / MINUTE) * MINUTE;
}
