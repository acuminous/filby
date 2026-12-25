import parseDuration from 'parse-duration';

const DURATIONS = { refreshInterval: '1m', retryInterval: '10s', retryTimeout: '1m' };
const ZERO_ALLOWED = ['refreshInterval'];
const PAGE_SIZE = { default: 10, min: 5 };

export const PAGE_SIZE_MAX = 100;

export function createReleases(releases = {}) {
  if (typeof releases !== 'object' || releases === null || Array.isArray(releases)) throw new Error('The releases option must be an object');
  const keys = [...Object.keys(DURATIONS), 'pageSize'];
  for (const key of Object.keys(releases)) if (!keys.includes(key)) throw new Error(`The releases option holds '${key}', which is not one of ${keys.join(', ')}`);
  const durations = Object.keys(DURATIONS).map((key) => [key, toMillis(key, releases[key] === undefined ? DURATIONS[key] : releases[key])]);
  return { ...Object.fromEntries(durations), pageSize: toPageSize(releases.pageSize === undefined ? PAGE_SIZE.default : releases.pageSize) };
}

function toMillis(key, value) {
  const millis = typeof value === 'string' ? parseDuration(value) : null;
  if (!Number.isFinite(millis) || millis < 0) throw new Error(`The releases option '${key}' is ${JSON.stringify(value)}, and must be a duration such as '${DURATIONS[key]}'`);
  if (millis === 0 && !ZERO_ALLOWED.includes(key)) throw new Error(`The releases option '${key}' is ${JSON.stringify(value)}, and must be greater than zero`);
  return millis;
}

function toPageSize(value) {
  if (!Number.isInteger(value) || value < PAGE_SIZE.min || value > PAGE_SIZE_MAX) throw new Error(`The releases option 'pageSize' is ${JSON.stringify(value)}, and must be a whole number from ${PAGE_SIZE.min} to ${PAGE_SIZE_MAX}`);
  return value;
}
