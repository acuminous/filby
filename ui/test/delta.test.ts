import { describe, expect, it } from 'vitest';

import { carriedAt, changeOf } from '../src/delta';
import { field } from './fixtures';

const FIELDS = [field('code', 'TEXT', { key: true }), field('name'), field('rate', 'NUMERIC')];
const STANDARD = { code: 'Standard', name: 'Standard rate', rate: '20.00' };

describe('delta', () => {
  it('reads a record that did not exist before as new, with no old values', () => {
    expect(changeOf({ action: 'SET', record: STANDARD, previous: null }, FIELDS)).toEqual({ kind: 'new', record: STANDARD, old: {} });
  });

  it('reads a record with other values than before as updated, with the old value of each field that changed and of no other', () => {
    const record = { ...STANDARD, rate: '17.50' };
    expect(changeOf({ action: 'SET', record, previous: STANDARD }, FIELDS)).toEqual({ kind: 'updated', record, old: { rate: '20.00' } });
    const renamed = { code: 'Standard', name: 'Standard', rate: '17.50' };
    expect(changeOf({ action: 'SET', record: renamed, previous: STANDARD }, FIELDS)).toEqual({ kind: 'updated', record: renamed, old: { name: 'Standard rate', rate: '20.00' } });
  });

  it('reads a record set again with the values it had as set again, with the old value of each field outside the key', () => {
    expect(changeOf({ action: 'SET', record: STANDARD, previous: { ...STANDARD } }, FIELDS)).toEqual({ kind: 'again', record: STANDARD, old: { name: 'Standard rate', rate: '20.00' } });
  });

  it('gives the old value of every field of a record set again when the entity has no field outside the key', () => {
    const fields = [field('park_code', 'TEXT', { key: true }), field('model_code', 'TEXT', { key: true })];
    const record = { park_code: 'DC', model_code: 'RIO' };
    expect(changeOf({ action: 'SET', record, previous: { ...record } }, fields)).toEqual({ kind: 'again', record, old: record });
  });

  it('reads a deleted record as the record that went, which is the record before the change set', () => {
    expect(changeOf({ action: 'DELETE', record: { code: 'Standard' }, previous: STANDARD }, FIELDS)).toEqual({ kind: 'deleted', record: STANDARD, old: {} });
  });

  it('reads a deleted record that did not exist as its key alone', () => {
    expect(changeOf({ action: 'DELETE', record: { code: 'Standard' }, previous: null }, FIELDS)).toEqual({ kind: 'deleted', record: { code: 'Standard' }, old: {} });
  });

  it('compares arrays, objects and nulls by value', () => {
    const fields = [field('code', 'TEXT', { key: true }), field('surfaces', 'beach_surface[]'), field('facts', 'JSONB'), field('opened', 'DATE', { nullable: true })];
    const record = { code: 'SB', surfaces: ['Sandy', 'Rocky'], facts: { dogs: true, flags: ['blue'] }, opened: null };
    const previous = { code: 'SB', surfaces: ['Sandy', 'Rocky'], facts: { dogs: true, flags: ['blue'] }, opened: null };
    expect(changeOf({ action: 'SET', record, previous }, fields).kind).toBe('again');
    expect(changeOf({ action: 'SET', record, previous: { ...previous, surfaces: ['Sandy'] } }, fields)).toEqual({ kind: 'updated', record, old: { surfaces: ['Sandy'] } });
    expect(changeOf({ action: 'SET', record, previous: { ...previous, facts: { dogs: false, flags: ['blue'] } } }, fields)).toEqual({ kind: 'updated', record, old: { facts: { dogs: false, flags: ['blue'] } } });
    expect(changeOf({ action: 'SET', record, previous: { ...previous, opened: '2020-03-01' } }, fields)).toEqual({ kind: 'updated', record, old: { opened: '2020-03-01' } });
  });

  it('takes a field the record did not have before, because ALTER_ENTITY added it since, as null before', () => {
    const fields = [...FIELDS, field('note', 'TEXT', { nullable: true, since: 7 })];
    const noted = { ...STANDARD, note: 'Reviewed' };
    expect(changeOf({ action: 'SET', record: noted, previous: STANDARD }, fields)).toEqual({ kind: 'updated', record: noted, old: { note: null } });
    const unnoted = { ...STANDARD, note: null };
    expect(changeOf({ action: 'SET', record: unnoted, previous: STANDARD }, fields)).toEqual({ kind: 'again', record: unnoted, old: { name: 'Standard rate', rate: '20.00', note: null } });
  });

  it('keeps the fields an entity carries at a change set, leaving out those ALTER_ENTITY added later', () => {
    const fields = [...FIELDS, field('note', 'TEXT', { since: 7 })];
    expect(carriedAt(fields, 6).map(({ name }) => name)).toEqual(['code', 'name', 'rate']);
    expect(carriedAt(fields, 7).map(({ name }) => name)).toEqual(['code', 'name', 'rate', 'note']);
    expect(carriedAt(fields, 8).map(({ name }) => name)).toEqual(['code', 'name', 'rate', 'note']);
  });
});
