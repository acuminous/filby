import { describe, expect, it } from 'vitest';

import { instantOf, isAcceptedZone, isZone, zoneNamed, zoneNames } from '../../src/workbook/zones';

describe('instantOf', () => {
  it.each([
    ['2027-01-01', '00:00', 'UTC', '2027-01-01T00:00:00.000Z'],
    ['2027-01-01', '00:00', 'Europe/London', '2027-01-01T00:00:00.000Z'],
    ['2027-07-01', '00:00', 'Europe/London', '2027-06-30T23:00:00.000Z'],
    ['2027-07-01', '09:30', 'America/New_York', '2027-07-01T13:30:00.000Z'],
    ['2027-01-01', '09:30', 'America/New_York', '2027-01-01T14:30:00.000Z'],
    ['2027-01-01', '00:00', 'Asia/Kolkata', '2026-12-31T18:30:00.000Z'],
    ['2027-01-01', '00:00', 'Pacific/Kiritimati', '2026-12-31T10:00:00.000Z'],
    ['2027-03-28', '00:59', 'Europe/London', '2027-03-28T00:59:00.000Z'],
    ['2027-03-28', '02:00', 'Europe/London', '2027-03-28T01:00:00.000Z'],
    ['2027-10-31', '00:30', 'Europe/London', '2027-10-30T23:30:00.000Z'],
    ['2027-10-31', '02:00', 'Europe/London', '2027-10-31T02:00:00.000Z'],
  ])('reads %s %s in %s as %s', (date, time, zone, expected) => {
    expect(instantOf(date, time, zone)?.toISOString()).toBe(expected);
  });

  it('reads a time that the clocks repeat as one of its two instants', () => {
    expect(['2027-10-31T00:30:00.000Z', '2027-10-31T01:30:00.000Z']).toContain(instantOf('2027-10-31', '01:30', 'Europe/London')?.toISOString());
  });

  it.each([
    ['', '00:00', 'UTC'],
    ['2027-01-01', '', 'UTC'],
    ['2027-01-01', '00:00', 'Europe/Nowhere'],
    ['2027-01-01', '00:00', ''],
  ])('has no instant for %j %j in %j', (date, time, zone) => {
    expect(instantOf(date, time, zone)).toBeUndefined();
  });
});

describe('zone names', () => {
  it('lists the zones the browser knows, with UTC and the one given, in order and once each', () => {
    const names = zoneNames('Europe/London');
    expect(names).toContain('UTC');
    expect(names).toContain('Europe/London');
    expect(names).toContain('America/New_York');
    expect(names).toEqual([...new Set(names)].sort((a, b) => a.localeCompare(b)));
  });

  it('leaves out a zone that is not UTC or a region, and still lists UTC', () => {
    expect(zoneNames('Etc/UTC', 'GMT', 'Etc/GMT-9', 'CET')).toEqual(zoneNames());
    expect(zoneNames('GMT')).toContain('UTC');
    expect(zoneNames().filter((name) => !isAcceptedZone(name))).toEqual([]);
  });

  it.each(['UTC', 'utc', 'Europe/London', 'europe/london', 'America/Argentina/Buenos_Aires', 'US/Pacific'])('accepts the zone %j', (zone) => {
    expect(isAcceptedZone(zone)).toBe(true);
  });

  it.each(['GMT', 'CET', 'BST', 'EST5EDT', '+01:00', 'Etc/UTC', 'Etc/GMT-9', 'etc/utc', 'Asia/Nowhere', ''])('does not accept the zone %j', (zone) => {
    expect(isAcceptedZone(zone)).toBe(false);
  });

  it('finds a zone whatever the case it was typed in', () => {
    expect(zoneNamed(' europe/london ', zoneNames('UTC'))).toBe('Europe/London');
    expect(zoneNamed('Europe', zoneNames('UTC'))).toBeUndefined();
  });

  it('knows a zone from a name that is not one', () => {
    expect(isZone('Asia/Tokyo')).toBe(true);
    expect(isZone('Asia/Nowhere')).toBe(false);
  });
});
