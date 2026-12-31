import parseDuration from 'parse-duration';

import { WRITES_PER_TIMEOUT } from './activity.js';

const DEFAULTS = { refreshInterval: '1m', retryInterval: '10s', retryTimeout: '1m', pageSize: 10 };

export const PAGE_SIZE_MAX = 100;

const ROW_LIMIT = 100000;
const KEEP_ALIVE_MIN = 1000;

export function createHooks({ refreshInterval = DEFAULTS.refreshInterval } = {}) {
  return { refreshInterval: parseDuration(refreshInterval) };
}

export function createWorkbook({ timezone, lockTimezone = false, rowLimit = ROW_LIMIT, textTypes = [] } = {}, servers) {
  const drafted = servers.find(({ drafts }) => drafts !== undefined);
  if (!drafted) return undefined;
  if (timezone === undefined) throw new Error(`The space '${drafted.space}' has drafts, and workbook.timezone is not set`);
  return { timezone, lockTimezone, rowLimit, ...(textTypes.length > 0 && { textTypes }) };
}

export function keepAliveFor(idleLimit) {
  return Math.max(KEEP_ALIVE_MIN, Math.floor(idleLimit / WRITES_PER_TIMEOUT));
}

export function createReleases(releases = {}) {
  const { pageSize, ...durations } = Object.fromEntries(Object.entries(DEFAULTS).map(([key, value]) => [key, releases[key] ?? value]));
  return { ...Object.fromEntries(Object.entries(durations).map(([key, value]) => [key, parseDuration(value)])), pageSize };
}
