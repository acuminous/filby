import { describe, expect, it } from 'vitest';

import type { EntityField } from '../../src/types';
import { requestOf } from '../../src/workbook/check';
import { Sheet } from '../../src/workbook/sheet';
import { effectiveOf, endOf, frameOf, reversed, slugOf, writeChangeSet } from '../../src/workbook/write';
import { ENUMS, NAME, added, loadedSheet } from './fixtures';

const DC = 0;
const JUNE = { description: '2027 prices', date: '2027-06-01', time: '00:00', zone: 'Europe/London' };

const field = (name: string, type: string, key = false): EntityField => ({ name, type, key, nullable: !key, since: null });

function sheetOf(name: string, fields: EntityField[], records: Record<string, unknown>[] = [], version = 1) {
  const sheet = new Sheet({ entity: { name, version, fields }, enums: ENUMS });
  sheet.append(records);
  sheet.finish();
  return sheet;
}

function parks() {
  return sheetOf('Park', [field('code', 'TEXT', true), field('name', 'TEXT'), field('opened', 'DATE')], [
    { code: 'DC', name: 'Devon Cliffs', opened: '1955-05-28' },
    { code: 'GA', name: 'Greenacres', opened: null },
    { code: 'KP', name: 'Kiln Park', opened: '1961-06-03' },
  ]);
}

function frame(sheet: Sheet) {
  const found = frameOf(sheet);
  if (!found) throw new Error('The sheet has no changes');
  return found;
}

describe('the frame of a sheet', () => {
  it('holds each added and changed row whole, and the key of each deleted row', () => {
    const sheet = parks();
    sheet.edit([{ row: 0, column: 1, value: 'Devon Cliffs Resort' }]);
    sheet.deleteRows([1]);
    added(sheet, 2, { 0: 'SB', 1: 'Saltwick Bay' });
    expect(frame(sheet)).toMatchObject({ entity: { name: 'Park', version: 1 }, set: [['DC', 'Devon Cliffs Resort', '1955-05-28'], ['SB', 'Saltwick Bay', null]], deleted: [['GA']], counts: { added: 1, changed: 1, deleted: 1 } });
  });

  it('is nothing for a sheet with no changes', () => {
    expect(frameOf(parks())).toBeUndefined();
  });

  it('is nothing for a sheet that names no entity', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: DC, column: NAME, value: 'Devon' }]);
    expect(frameOf(sheet)).toBeUndefined();
  });
});

describe('the file name built from a description', () => {
  it.each([
    ['2027 prices', '2027-prices'],
    ['  Summer   Offers!  ', 'summer-offers'],
    ['Café & crèche: opening hours', 'cafe-creche-opening-hours'],
    ['VAT 20% -> 17.5%', 'vat-20-17-5'],
    ['../../etc/passwd', 'etc-passwd'],
    ['Park_Opening.Dates', 'park-opening-dates'],
    ['ﬁnal ２０２７', 'final-2027'],
  ])('%j becomes %s', (description, slug) => {
    expect(slugOf(description, 'change-set')).toBe(slug);
  });

  it('is the fallback for a description with no letter or digit', () => {
    for (const description of ['', '   ', '!!!', '—', '日本語']) expect(slugOf(description, 'change-set')).toBe('change-set');
  });

  it('keeps at most 60 characters, and never ends with a hyphen', () => {
    expect(slugOf(`${'a'.repeat(59)} b c`, 'change-set')).toBe('a'.repeat(59));
    expect(slugOf('x'.repeat(200), 'change-set')).toHaveLength(60);
  });
});

describe('the effective date written', () => {
  it('is the calendar date alone at midnight in a named zone', () => {
    expect(effectiveOf(JUNE)).toEqual({ instant: new Date('2027-05-31T23:00:00Z'), text: '2027-06-01' });
    expect(effectiveOf({ ...JUNE, zone: 'UTC' })).toEqual({ instant: new Date('2027-06-01T00:00:00Z'), text: '2027-06-01' });
    expect(effectiveOf({ ...JUNE, time: '' }).text).toBe('2027-06-01');
  });

  it('is the date and time with the offset of the zone at any other time', () => {
    expect(effectiveOf({ ...JUNE, time: '09:30' })).toEqual({ instant: new Date('2027-06-01T08:30:00Z'), text: '2027-06-01T09:30:00+01:00' });
    expect(effectiveOf({ ...JUNE, date: '2027-01-15', time: '09:30' }).text).toBe('2027-01-15T09:30:00+00:00');
    expect(effectiveOf({ ...JUNE, time: '18:00', zone: 'America/New_York' }).text).toBe('2027-06-01T18:00:00-04:00');
    expect(effectiveOf({ ...JUNE, time: '06:15', zone: 'Asia/Kolkata' }).text).toBe('2027-06-01T06:15:00+05:30');
    expect(effectiveOf({ ...JUNE, time: '09:30:45' }).text).toBe('2027-06-01T09:30:00+01:00');
  });

  it('carries its offset at midnight in a zone Filby does not read as a calendar zone', () => {
    expect(effectiveOf({ ...JUNE, zone: 'Japan' })).toEqual({ instant: new Date('2027-05-31T15:00:00Z'), text: '2027-06-01T00:00:00+09:00' });
  });

  it('is the moment itself where the clocks skip or repeat midnight, so that it is the moment the rows were loaded for', () => {
    const skipped = effectiveOf({ ...JUNE, date: '2027-03-14', zone: 'America/Havana' });
    const repeated = effectiveOf({ ...JUNE, date: '2027-11-07', zone: 'America/Havana' });
    expect([skipped.text, repeated.text].map((text) => text.length)).toEqual([25, 25]);
    expect([skipped, repeated].map(({ instant, text }) => new Date(text).getTime() - instant.getTime())).toEqual([0, 0]);
    expect(effectiveOf({ ...JUNE, date: '2027-03-15', zone: 'America/Havana' }).text).toBe('2027-03-15');
  });

  it('is the calendar date alone on a day when the clocks change after midnight', () => {
    expect(effectiveOf({ ...JUNE, date: '2027-03-28' })).toEqual({ instant: new Date('2027-03-28T00:00:00Z'), text: '2027-03-28' });
    expect(effectiveOf({ ...JUNE, date: '2027-10-31' })).toEqual({ instant: new Date('2027-10-30T23:00:00Z'), text: '2027-10-31' });
  });

  it('is one moment in the hour the clocks repeat', () => {
    const { instant, text } = effectiveOf({ ...JUNE, date: '2027-10-31', time: '01:30' });
    expect(new Date(text)).toEqual(instant);
    expect(text.slice(0, 19)).toBe('2027-10-31T01:30:00');
  });

  it('is refused for a date or a zone that cannot be read', () => {
    expect(() => effectiveOf({ ...JUNE, date: '' })).toThrow(' 00:00 is not a date and time in Europe/London');
    expect(() => effectiveOf({ ...JUNE, zone: 'Mars/Olympus_Mons' })).toThrow('2027-06-01 00:00 is not a date and time in Mars/Olympus_Mons');
  });
});

describe('the files written for a change set', () => {
  it('are one migration with one change set, and one CSV file for each entity', () => {
    const park = parks();
    park.edit([{ row: 0, column: 1, value: 'Devon Cliffs Resort' }]);
    park.deleteRows([1]);
    added(park, 2, { 0: 'SB', 1: 'Saltwick Bay' });
    const beach = sheetOf('Beach Hut', [field('code', 'TEXT', true), field('name', 'TEXT')], [{ code: 'B1', name: 'Hut 1' }], 2);
    beach.edit([{ row: 0, column: 1, value: 'Hut One' }]);
    expect(writeChangeSet(JUNE, [frame(park), frame(beach)])).toEqual({
      title: '2027 prices',
      comment: 'Effective 2027-06-01 00:00 Europe/London. Park: 1 added, 1 changed, 1 deleted. Beach Hut v2: 1 changed.',
      migration: {
        name: '2027-prices.yaml',
        content: ['- operation: ADD_CHANGE_SET', '  description: "2027 prices"', '  effective: 2027-06-01', '  timezone: Europe/London', '  changes:', '    - entity: "Park@1"', '      source: "./2027-prices.park.csv"', '    - entity: "Beach Hut@2"', '      source: "./2027-prices.beach-hut-v2.csv"', ''].join('\n'),
      },
      files: [
        { name: '2027-prices.park.csv', content: 'fby_action,code,name,opened\nSET,DC,Devon Cliffs Resort,1955-05-28\nSET,SB,Saltwick Bay,\nDELETE,GA,,\n' },
        { name: '2027-prices.beach-hut-v2.csv', content: 'fby_action,code,name\nSET,B1,Hut One\n' },
      ],
    });
  });

  it('writes the time and its offset when the change set does not take effect at midnight', () => {
    const park = parks();
    park.deleteRows([0]);
    const { comment, migration } = writeChangeSet({ ...JUNE, time: '09:30' }, [frame(park)]);
    expect(migration.content).toContain('\n  effective: 2027-06-01T09:30:00+01:00\n  timezone: Europe/London\n');
    expect(comment).toBe('Effective 2027-06-01 09:30 Europe/London. Park: 1 deleted.');
  });

  it('trims the description, and quotes it so that YAML reads it as text', () => {
    const park = parks();
    park.deleteRows([0]);
    for (const [description, written] of [
      ['  2027  ', '"2027"'],
      ['true', '"true"'],
      ['Prices: "summer" #1', '"Prices: \\"summer\\" #1"'],
      ['- a\\b', '"- a\\\\b"'],
    ]) {
      const { title, migration } = writeChangeSet({ ...JUNE, description: description as string }, [frame(park)]);
      expect(title).toBe((description as string).trim());
      expect(migration.content.split('\n')[1]).toBe(`  description: ${written}`);
    }
  });

  it('names the files change-set when the description has no letter or digit', () => {
    const park = parks();
    park.deleteRows([0]);
    const { migration, files } = writeChangeSet({ ...JUNE, description: '!!!' }, [frame(park)]);
    expect([migration.name, ...files.map(({ name }) => name)]).toEqual(['change-set.yaml', 'change-set.park.csv']);
  });

  it('gives each entity a file name of its own', () => {
    const frames = [sheetOf('Park Type', [field('code', 'TEXT', true)], [{ code: 'A' }]), sheetOf('Park-Type', [field('code', 'TEXT', true)], [{ code: 'A' }]), sheetOf('Park Type', [field('code', 'TEXT', true)], [{ code: 'A' }], 2), sheetOf('日本', [field('code', 'TEXT', true)], [{ code: 'A' }])].map((sheet) => {
      sheet.deleteRows([0]);
      return frame(sheet);
    });
    expect(writeChangeSet(JUNE, frames).files.map(({ name }) => name)).toEqual(['2027-prices.park-type.csv', '2027-prices.park-type-2.csv', '2027-prices.park-type-v2.csv', '2027-prices.entity.csv']);
  });

  it('writes a blank cell as an empty value, and quotes a value that holds a comma, a quote, a line break or a space at either end', () => {
    const sheet = sheetOf('Note', [field('code', 'TEXT', true), field('text', 'TEXT'), field('more', 'TEXT')], [{ code: 'A', text: 'kept', more: 'gone' }]);
    sheet.edit([{ row: 0, column: 2, value: null }]);
    added(sheet, 0, { 0: 'B', 1: 'one, two', 2: 'say "hello"' });
    added(sheet, 0, { 0: 'C', 1: 'line one\nline two', 2: ' padded ' });
    added(sheet, 0, { 0: 'D', 1: "it's", 2: 'a;b|c\td' });
    expect(writeChangeSet(JUNE, [frame(sheet)]).files[0]?.content).toBe(['fby_action,code,text,more', 'SET,A,kept,', 'SET,D,it\'s,a;b|c\td', 'SET,C,"line one\nline two"," padded "', 'SET,B,"one, two","say ""hello"""', ''].join('\n'));
  });

  it('quotes a field name that holds a comma or a quote', () => {
    const sheet = sheetOf('Odd', [field('code', 'TEXT', true), field('first, last', 'TEXT'), field('the "one"', 'TEXT')], [{ code: 'A' }]);
    sheet.deleteRows([0]);
    expect(writeChangeSet(JUNE, [frame(sheet)]).files[0]?.content).toBe('fby_action,code,"first, last","the ""one"""\nDELETE,A,,\n');
  });

  it('writes a list as a PostgreSQL array, a number and a boolean as typed, and a value with a time zone completed', () => {
    const sheet = sheetOf('Stay', [field('code', 'TEXT', true), field('grades', 'grade[]'), field('price', 'NUMERIC(7,2)'), field('open', 'BOOLEAN'), field('from', 'TIMESTAMPTZ'), field('at', 'TIMETZ'), field('tags', 'TEXT[]')], []);
    added(sheet, null, { 0: 'A', 1: '{A,C}', 2: '1.50', 3: 'yes', 4: '2027-06-01 09:00', 5: '09:00', 6: '{"sea view, \\"quiet\\"",b,"",NULL}' });
    expect(writeChangeSet(JUNE, [frame(sheet)]).files[0]?.content).toBe('fby_action,code,grades,price,open,from,at,tags\nSET,A,"{A,C}",1.50,yes,2027-06-01 09:00 Europe/London,09:00 +01:00,"{""sea view, \\""quiet\\"""",b,"""",NULL}"\n');
  });

  it('writes an empty list apart from NULL', () => {
    const sheet = sheetOf('Stay', [field('code', 'TEXT', true), field('grades', 'grade[]'), field('tags', 'TEXT[]')], [{ code: 'A', grades: ['A'], tags: [] }]);
    sheet.edit([{ row: 0, column: 1, value: '{}' }]);
    added(sheet, 0, { 0: 'B' });
    expect(writeChangeSet(JUNE, [frame(sheet)]).files[0]?.content).toBe('fby_action,code,grades,tags\nSET,A,{},{}\nSET,B,,\n');
  });

  it('writes every key field of a deleted row and nothing else', () => {
    const sheet = loadedSheet();
    const named = new Sheet({ entity: { name: 'Pitch', version: 1, fields: sheet.columns.map(({ field: each }) => each) }, enums: ENUMS });
    named.append([{ Code: 'DC', Season: 2026, Name: 'Devon Cliffs', Grade: 'A', Price: '10.50', Open: true, Details: null, Tags: ['sea'] }]);
    named.finish();
    named.deleteRows([0]);
    expect(writeChangeSet(JUNE, [frame(named)]).files[0]?.content).toBe('fby_action,Code,Season,Name,Grade,Price,Open,Details,Tags\nDELETE,DC,2026,,,,,,\n');
  });
});

describe('a row that holds JSON', () => {
  const pitches = () => sheetOf('Pitch', [field('code', 'TEXT', true), field('name', 'TEXT'), field('details', 'JSONB'), field('marker', 'JSON')], [
    { code: 'A1', name: 'Sea view', details: { hookup: true, note: 'by the "gate", north' }, marker: [1, 'two', null] },
    { code: 'B2', name: 'Hill', details: 'a string', marker: 12 },
    { code: 'C3', name: 'Orchard', details: null, marker: false },
  ]);

  it('is written with each JSON value as JSON text, and a blank as NULL', () => {
    const sheet = pitches();
    sheet.edit([{ row: 0, column: 1, value: 'Sea View' }, { row: 1, column: 1, value: 'Hillside' }, { row: 2, column: 1, value: 'Old orchard' }]);
    expect(writeChangeSet(JUNE, [frame(sheet)]).files[0]?.content).toBe(['fby_action,code,name,details,marker', 'SET,A1,Sea View,"{""hookup"":true,""note"":""by the \\""gate\\"", north""}","[1,""two"",null]"', 'SET,B2,Hillside,"""a string""",12', 'SET,C3,Old orchard,,false', ''].join('\n'));
  });

  it('is written with the JSON she wrote', () => {
    const sheet = pitches();
    sheet.edit([{ row: 2, column: 2, value: '{ "hookup": false }' }]);
    expect(writeChangeSet(JUNE, [frame(sheet)]).files[0]?.content).toBe('fby_action,code,name,details,marker\nSET,C3,Orchard,"{""hookup"":false}",false\n');
  });
});

describe('an empty string in force', () => {
  const nicknamed = () => sheetOf('Park', [field('code', 'TEXT', true), field('name', 'TEXT'), field('nickname', 'TEXT'), field('tags', 'TEXT[]')], [
    { code: 'PR', name: 'Primrose', nickname: '', tags: ['coastal'] },
    { code: 'KP', name: 'Kiln Park', nickname: null, tags: [] },
    { code: 'DC', name: 'Devon Cliffs', nickname: '', tags: [] },
  ]);

  it('is written as a quoted empty value in a changed row, and NULL as nothing', () => {
    const sheet = nicknamed();
    sheet.edit([{ row: 0, column: 1, value: 'Primrose Valley' }]);
    sheet.edit([{ row: 1, column: 1, value: 'Kiln' }]);
    expect(frame(sheet).set).toEqual([['PR', 'Primrose Valley', '', '{coastal}'], ['KP', 'Kiln', null, '{}']]);
    expect(writeChangeSet(JUNE, [frame(sheet)]).files[0]?.content).toBe('fby_action,code,name,nickname,tags\nSET,PR,Primrose Valley,"",{coastal}\nSET,KP,Kiln,,{}\n');
  });

  it('is written as the value she typed over it', () => {
    const sheet = nicknamed();
    sheet.edit([{ row: 2, column: 1, value: 'Devon' }, { row: 2, column: 2, value: 'The Cliffs' }, { row: 2, column: 3, value: '{coastal}' }]);
    expect(writeChangeSet(JUNE, [frame(sheet)]).files[0]?.content).toBe('fby_action,code,name,nickname,tags\nSET,DC,Devon,The Cliffs,{coastal}\n');
  });

  it('is written as it was once she reverts what she typed over it', () => {
    const sheet = nicknamed();
    sheet.edit([{ row: 0, column: 1, value: 'Primrose Valley' }, { row: 0, column: 2, value: 'Prim' }]);
    sheet.edit([{ row: 0, column: 2, value: null }]);
    expect(writeChangeSet(JUNE, [frame(sheet)]).files[0]?.content).toBe('fby_action,code,name,nickname,tags\nSET,PR,Primrose Valley,"",{coastal}\n');
  });

  it('is written in the key of a row she deletes or changes', () => {
    const sheet = sheetOf('Zone', [field('park', 'TEXT', true), field('zone', 'TEXT', true), field('name', 'TEXT')], [
      { park: 'DC', zone: '', name: 'Whole park' },
      { park: '', zone: '', name: 'Everywhere' },
    ]);
    sheet.edit([{ row: 0, column: 2, value: 'All of Devon Cliffs' }]);
    sheet.deleteRows([1]);
    expect(writeChangeSet(JUNE, [frame(sheet)]).files[0]?.content).toBe('fby_action,park,zone,name\nSET,DC,"",All of Devon Cliffs\nDELETE,"","",\n');
  });

  it('is sent to be checked as an empty string', () => {
    const sheet = nicknamed();
    sheet.edit([{ row: 0, column: 1, value: 'Primrose Valley' }]);
    expect(requestOf(sheet, { zone: 'Europe/London', effective: new Date('2027-06-01T00:00:00Z') }).body.rows).toEqual([['PR', 'Primrose Valley', '', '{coastal}']]);
  });
});

describe('the frame that reverses a frame', () => {
  it('deletes each added row, and sets each changed or deleted row whole as it was in force', () => {
    const sheet = parks();
    sheet.edit([{ row: 0, column: 1, value: 'Devon Cliffs Resort' }]);
    sheet.deleteRows([1]);
    added(sheet, 2, { 0: 'SB', 1: 'Saltwick Bay' });
    expect(reversed(frame(sheet))).toMatchObject({ entity: { name: 'Park', version: 1 }, set: [['DC', 'Devon Cliffs', '1955-05-28'], ['GA', 'Greenacres', null]], deleted: [['SB']], counts: { added: 1, changed: 1, deleted: 1 } });
  });

  it('counts a row for each row of the frame, with added and deleted exchanged', () => {
    const sheet = parks();
    sheet.deleteRows([0, 1]);
    sheet.edit([{ row: 2, column: 1, value: 'Kiln' }]);
    expect(frame(sheet).counts).toEqual({ added: 0, changed: 1, deleted: 2 });
    expect(reversed(frame(sheet)).counts).toEqual({ added: 2, changed: 1, deleted: 0 });
  });

  it('is reversed by the frame itself', () => {
    const sheet = parks();
    sheet.edit([{ row: 0, column: 1, value: 'Devon Cliffs Resort' }]);
    added(sheet, 2, { 0: 'SB', 1: 'Saltwick Bay' });
    expect(reversed(reversed(frame(sheet)))).toEqual(frame(sheet));
  });

  it('puts back the JSON and the empty strings in force, even one she has typed over or deleted', () => {
    const sheet = sheetOf('Pitch', [field('code', 'TEXT', true), field('name', 'TEXT'), field('notes', 'TEXT'), field('details', 'JSONB')], [
      { code: 'A1', name: 'Sea view', notes: '', details: { hookup: true } },
      { code: 'B2', name: 'Hill', notes: '', details: null },
      { code: 'C3', name: 'Orchard', notes: null, details: [1, 2] },
    ]);
    sheet.edit([{ row: 0, column: 2, value: 'Faces west' }, { row: 0, column: 3, value: null }]);
    sheet.deleteRows([1]);
    sheet.edit([{ row: 2, column: 1, value: 'Old orchard' }]);
    added(sheet, 2, { 0: 'D4' });
    const [starts, ends] = writeChangeSet({ ...JUNE, endDate: '2027-09-01', endTime: '00:00' }, [frame(sheet)]).files.map(({ content }) => content);
    expect(starts).toBe('fby_action,code,name,notes,details\nSET,A1,Sea view,Faces west,\nSET,C3,Old orchard,,"[1,2]"\nSET,D4,,,\nDELETE,B2,,,\n');
    expect(ends).toBe('fby_action,code,name,notes,details\nSET,A1,Sea view,"","{""hookup"":true}"\nSET,B2,Hill,"",\nSET,C3,Orchard,,"[1,2]"\nDELETE,D4,,,\n');
  });
});

describe('the end of a change', () => {
  it('is its date and time, in the zone of the workbook', () => {
    expect(endOf({ ...JUNE, endDate: '2027-09-01', endTime: '09:30' })).toEqual({ date: '2027-09-01', time: '09:30', zone: 'Europe/London' });
  });

  it('is at midnight when no time is given', () => {
    expect(endOf({ ...JUNE, endDate: '2027-09-01' })).toEqual({ date: '2027-09-01', time: '00:00', zone: 'Europe/London' });
    expect(endOf({ ...JUNE, endDate: '2027-09-01', endTime: '' })).toEqual({ date: '2027-09-01', time: '00:00', zone: 'Europe/London' });
  });

  it('is none when no date is given, whatever the time', () => {
    expect(endOf(JUNE)).toBeUndefined();
    expect(endOf({ ...JUNE, endDate: '', endTime: '09:30' })).toBeUndefined();
  });
});

describe('the files written for a change that ends', () => {
  const SUMMER = { ...JUNE, endDate: '2027-09-01', endTime: '00:00' };

  function worked() {
    const park = parks();
    park.edit([{ row: 0, column: 1, value: 'Devon Cliffs Resort' }]);
    park.deleteRows([1]);
    added(park, 2, { 0: 'SB', 1: 'Saltwick Bay' });
    const beach = sheetOf('Beach Hut', [field('code', 'TEXT', true), field('name', 'TEXT')], [{ code: 'B1', name: 'Hut 1' }], 2);
    beach.edit([{ row: 0, column: 1, value: 'Hut One' }]);
    return [frame(park), frame(beach)];
  }

  it('are one migration with two change sets, and two CSV files for each entity', () => {
    expect(writeChangeSet(SUMMER, worked())).toEqual({
      title: '2027 prices',
      comment: 'Effective 2027-06-01 00:00 until 2027-09-01 00:00 Europe/London. Park: 1 added, 1 changed, 1 deleted. Beach Hut v2: 1 changed.',
      migration: {
        name: '2027-prices.yaml',
        content: [
          '- operation: ADD_CHANGE_SET',
          '  description: "2027 prices"',
          '  effective: 2027-06-01',
          '  timezone: Europe/London',
          '  changes:',
          '    - entity: "Park@1"',
          '      source: "./2027-prices.park.csv"',
          '    - entity: "Beach Hut@2"',
          '      source: "./2027-prices.beach-hut-v2.csv"',
          '',
          '- operation: ADD_CHANGE_SET',
          '  description: "2027 prices ends"',
          '  effective: 2027-09-01',
          '  timezone: Europe/London',
          '  changes:',
          '    - entity: "Park@1"',
          '      source: "./2027-prices.park.ends.csv"',
          '    - entity: "Beach Hut@2"',
          '      source: "./2027-prices.beach-hut-v2.ends.csv"',
          '',
        ].join('\n'),
      },
      files: [
        { name: '2027-prices.park.csv', content: 'fby_action,code,name,opened\nSET,DC,Devon Cliffs Resort,1955-05-28\nSET,SB,Saltwick Bay,\nDELETE,GA,,\n' },
        { name: '2027-prices.beach-hut-v2.csv', content: 'fby_action,code,name\nSET,B1,Hut One\n' },
        { name: '2027-prices.park.ends.csv', content: 'fby_action,code,name,opened\nSET,DC,Devon Cliffs,1955-05-28\nSET,GA,Greenacres,\nDELETE,SB,,\n' },
        { name: '2027-prices.beach-hut-v2.ends.csv', content: 'fby_action,code,name\nSET,B1,Hut 1\n' },
      ],
    });
  });

  it('writes the first change set and its files as it does for a change that does not end', () => {
    const [once, twice] = [writeChangeSet(JUNE, worked()), writeChangeSet(SUMMER, worked())];
    expect(twice.migration.content.startsWith(`${once.migration.content}\n`)).toBe(true);
    expect(twice.files.slice(0, 2)).toEqual(once.files);
    expect(writeChangeSet({ ...JUNE, endDate: '', endTime: '09:30' }, worked())).toEqual(once);
  });

  it('writes the time of the end and its offset when the change does not end at midnight', () => {
    const { comment, migration } = writeChangeSet({ ...JUNE, time: '09:30', endDate: '2027-12-01', endTime: '17:45' }, worked());
    expect(migration.content).toContain('\n  effective: 2027-06-01T09:30:00+01:00\n  timezone: Europe/London\n');
    expect(migration.content).toContain('\n  description: "2027 prices ends"\n  effective: 2027-12-01T17:45:00+00:00\n  timezone: Europe/London\n');
    expect(comment).toBe('Effective 2027-06-01 09:30 until 2027-12-01 17:45 Europe/London. Park: 1 added, 1 changed, 1 deleted. Beach Hut v2: 1 changed.');
  });

  it('gives no file a name that holds the name of another, whatever the description and the entities are called', () => {
    const sheets = ['Ends', 'A', 'Data', 'Park', 'Park Ends', 'S'].map((name) => sheetOf(name, [field('code', 'TEXT', true)], [{ code: 'A' }]));
    for (const sheet of sheets) sheet.deleteRows([0]);
    for (const description of ['Ends', 'A', 'S', 'Park', 'ends ends', 'a.ends']) {
      const { migration, files } = writeChangeSet({ ...SUMMER, description }, sheets.map(frame));
      const names = files.map(({ name }) => name);
      expect(new Set(names).size).toBe(12);
      expect(names.filter((name) => names.some((other) => other !== name && other.includes(name)))).toEqual([]);
      for (const name of names) expect(migration.content.split(`"./${name}"`).length).toBe(2);
    }
  });

  it('keeps the name of an entity called Ends when the change does not end', () => {
    const sheet = sheetOf('Ends', [field('code', 'TEXT', true)], [{ code: 'A' }]);
    sheet.deleteRows([0]);
    expect(writeChangeSet(JUNE, [frame(sheet)]).files.map(({ name }) => name)).toEqual(['2027-prices.ends.csv']);
    expect(writeChangeSet(SUMMER, [frame(sheet)]).files.map(({ name }) => name)).toEqual(['2027-prices.ends-2.csv', '2027-prices.ends-2.ends.csv']);
  });

  it('completes a typed time of day with the offset of the zone when its own change set takes effect', () => {
    const sheet = sheetOf('Opening', [field('code', 'TEXT', true), field('opens', 'TIME WITH TIME ZONE')], [{ code: 'A', opens: '09:00:00+01' }]);
    sheet.edit([{ row: 0, column: 1, value: '10:00' }]);
    const { files } = writeChangeSet({ ...JUNE, endDate: '2027-12-01' }, [frame(sheet)]);
    expect(files.map(({ content }) => content)).toEqual(['fby_action,code,opens\nSET,A,10:00 +01:00\n', 'fby_action,code,opens\nSET,A,09:00:00+01\n']);
  });
});
