import { describe, expect, it } from 'vitest';

import { type Touch, type Undeployed, countingAgainst, highestApplied } from '../../src/workbook/undeployed';

const JUNE = new Date('2027-06-01T00:00:00Z');
const PARK = { name: 'Park', version: 1 };
const BEACH = { name: 'Beach', version: 1 };

const changeSet = (effective: string, ...entities: { name: string; version: number }[]): Touch => ({ operation: 'ADD_CHANGE_SET', description: 'A change set', effective, entities });
const migration = (level: number, ...operations: Touch[]): Undeployed => ({ namespace: 'default', level, name: `00${level}.change.yaml`, touched: { known: true, operations } });

describe('the highest level applied in each namespace', () => {
  it('is one entry for each namespace', () => {
    expect(highestApplied([{ namespace: 'default', level: 2 }, { namespace: 'filby', level: 40 }, { namespace: 'default', level: 13 }, { namespace: 'default', level: 0 }])).toEqual([{ namespace: 'default', level: 13 }, { namespace: 'filby', level: 40 }]);
    expect(highestApplied([])).toEqual([]);
  });
});

describe('an undeployed migration that counts against a workbook', () => {
  it('has a change set for one of its entities that takes effect on or before its own', () => {
    expect(countingAgainst([migration(14, changeSet('2027-05-01T00:00:00Z', PARK))], [PARK, BEACH], JUNE)).toEqual([{ name: '0014.change.yaml', entities: [PARK] }]);
    expect(countingAgainst([migration(14, changeSet('2027-06-01T00:00:00Z', PARK))], [PARK], JUNE)).toEqual([{ name: '0014.change.yaml', entities: [PARK] }]);
  });

  it('does not count when its change set takes effect later', () => {
    expect(countingAgainst([migration(14, changeSet('2027-06-01T00:00:00.001Z', PARK))], [PARK], JUNE)).toEqual([]);
  });

  it('does not count when its change set is for another entity, or another version of the entity', () => {
    expect(countingAgainst([migration(14, changeSet('2027-05-01T00:00:00Z', BEACH, { name: 'Park', version: 2 }))], [PARK], JUNE)).toEqual([]);
  });

  it('alters or drops one of its entities, whenever the workbook takes effect', () => {
    const altered = migration(14, { operation: 'ALTER_ENTITY', entities: [PARK] });
    const dropped = migration(15, { operation: 'DROP_ENTITY', entities: [BEACH] });
    expect(countingAgainst([dropped, altered], [PARK, BEACH], new Date('2020-01-01T00:00:00Z'))).toEqual([{ name: '0015.change.yaml', entities: [BEACH] }, { name: '0014.change.yaml', entities: [PARK] }]);
    expect(countingAgainst([dropped, altered], [{ name: 'Price', version: 1 }], JUNE)).toEqual([]);
  });

  it('counts whatever the workbook holds when Filby cannot tell what it touches', () => {
    const sql: Undeployed = { namespace: 'default', level: 14, name: '0014.indexes.sql', link: 'https://repository.example.com/0014.indexes.sql', touched: { known: false } };
    expect(countingAgainst([sql], [PARK], JUNE)).toEqual([{ name: '0014.indexes.sql', link: 'https://repository.example.com/0014.indexes.sql', entities: undefined }]);
  });

  it('names each entity once, however many of its operations touch it', () => {
    expect(countingAgainst([migration(14, changeSet('2027-05-01T00:00:00Z', PARK, BEACH), changeSet('2027-05-02T00:00:00Z', PARK), { operation: 'ALTER_ENTITY', entities: [PARK] })], [PARK, BEACH], JUNE)).toEqual([{ name: '0014.change.yaml', entities: [PARK, BEACH] }]);
  });

  it('is none when nothing is undeployed', () => {
    expect(countingAgainst([], [PARK], JUNE)).toEqual([]);
  });
});
