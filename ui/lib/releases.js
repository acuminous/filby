import parseDuration from 'parse-duration';

const DEFAULTS = { refreshInterval: '1m', retryInterval: '10s', retryTimeout: '1m', pageSize: 10 };

export const PAGE_SIZE_MAX = 100;

const ROW_LIMIT = 100000;

export function createHooks({ refreshInterval = DEFAULTS.refreshInterval } = {}) {
  return { refreshInterval: parseDuration(refreshInterval) };
}

export function createWorkbook({ rowLimit = ROW_LIMIT } = {}) {
  return { rowLimit };
}

export function createReleases(releases = {}) {
  const { pageSize, ...durations } = Object.fromEntries(Object.entries(DEFAULTS).map(([key, value]) => [key, releases[key] ?? value]));
  return { ...Object.fromEntries(Object.entries(durations).map(([key, value]) => [key, parseDuration(value)])), pageSize };
}
