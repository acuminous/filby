import { describe, expect, it } from 'vitest';

import { formatAgo, formatDateTime, plural, timeZone } from '../src/format';

describe('formatDateTime', () => {
  it('formats an instant in the given locale and the local time zone', () => {
    expect(formatDateTime('2020-03-01T09:05:00.000Z', 'en-GB')).toBe('1 Mar 2020, 09:05');
    expect(formatDateTime('2020-03-01T09:05:00.000Z', 'en-US')).toBe('Mar 1, 2020, 9:05 AM');
  });

  it('defaults to the browser locale', () => {
    expect(formatDateTime('2020-03-01T09:05:00.000Z')).toBe(formatDateTime('2020-03-01T09:05:00.000Z', navigator.language));
  });

  it('shows seconds only when they are present', () => {
    expect(formatDateTime('2020-03-01T09:05:07.000Z', 'en-GB')).toBe('1 Mar 2020, 09:05:07');
  });

  it('leaves an unparseable value alone', () => {
    expect(formatDateTime('whenever', 'en-GB')).toBe('whenever');
  });
});

describe('formatAgo', () => {
  const NOW = Date.parse('2026-12-11T10:00:00.000Z');

  it('says how long ago an instant was, in the largest unit that fits', () => {
    const ago = (iso: string) => formatAgo(iso, NOW, 'en-GB');
    expect(ago('2026-12-11T09:59:50.000Z')).toBe('just now');
    expect(ago('2026-12-11T09:57:00.000Z')).toBe('3 minutes ago');
    expect(ago('2026-12-11T09:01:00.000Z')).toBe('59 minutes ago');
    expect(ago('2026-12-11T08:10:00.000Z')).toBe('2 hours ago');
    expect(ago('2026-12-09T14:05:00.000Z')).toBe('2 days ago');
    expect(ago('2026-10-05T10:25:00.000Z')).toBe('2 months ago');
    expect(ago('2024-09-16T10:12:00.000Z')).toBe('2 years ago');
  });

  it('says how soon an instant will be', () => {
    expect(formatAgo('2026-12-11T10:05:00.000Z', NOW, 'en-GB')).toBe('in 5 minutes');
  });

  it('leaves an unparseable value alone', () => {
    expect(formatAgo('whenever', NOW, 'en-GB')).toBe('whenever');
  });
});

describe('timeZone', () => {
  it('names the local time zone', () => {
    expect(timeZone()).toBe('UTC');
  });
});

describe('plural', () => {
  it('counts nouns', () => {
    expect(plural(1, 'change set')).toBe('1 change set');
    expect(plural(0, 'document')).toBe('0 documents');
  });
});
