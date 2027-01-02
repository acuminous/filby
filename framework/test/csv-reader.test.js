import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deepStrictEqual as deq, strictEqual as eq } from 'node:assert';
import { describe, it, before, after } from 'node:test';

import papaparse from 'papaparse';

import { BLOCK_SIZE, csvBlocks } from '../lib/migrations/csv-reader.js';

const PIECES = ['a', 'bc', '', ' ', '"', '""', ',', ',', '\n', '\n', '\r\n', '\r', '\t', 'é', '€', '😀', '"x,y"', '"line\nbreak"', '"cr\r\nlf"', '"q""q"', '$$', "'", '\\', '" ', '"\r', 'SET', 'DELETE'];

describe('CSV reader, which relies on papaparse.Parser resuming a file where the last block stopped', () => {

  let directory;

  before(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'filby-csv-reader-'));
  });

  after(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  function write(content) {
    const file = path.join(directory, 'rows.csv');
    fs.writeFileSync(file, content);
    return file;
  }

  function readWhole(file) {
    const { data, errors } = papaparse.parse(fs.readFileSync(file, 'utf8'), { delimiter: ',', dynamicTyping: false });
    return {
      records: data.map((values, index) => ({ values, row: index + 1 })).filter(({ values }) => values.length > 1 || values[0] !== ''),
      errors: errors.map(({ code, message, row }) => ({ code, message, row: row + 1 })),
    };
  }

  function readBlocks(file) {
    const read = { records: [], errors: [], blocks: 0 };
    for (const { records, errors } of csvBlocks(file)) {
      read.records.push(...records);
      read.errors.push(...errors);
      read.blocks++;
    }
    return read;
  }

  function sameAsWhole(content, blocks) {
    const file = write(content);
    const actual = readBlocks(file);
    const expected = readWhole(file);
    const differs = (index) => JSON.stringify(actual.records[index]) !== JSON.stringify(expected.records[index]);
    const first = Array.from({ length: Math.max(actual.records.length, expected.records.length) }, (_, index) => index).find(differs) ?? 0;
    deq(actual.records.slice(first, first + 3), expected.records.slice(first, first + 3));
    eq(actual.records.length, expected.records.length);
    deq(actual.errors.slice(0, 20), expected.errors.slice(0, 20));
    eq(actual.errors.length, expected.errors.length);
    eq(actual.blocks, blocks);
  }

  function acrossBlocks({ lead, before: last, after: first, eol = '\n' }) {
    const lines = [];
    let size = 0;
    while (size + 400 < BLOCK_SIZE) {
      const line = `SET,filler-${lines.length},${'x'.repeat(100)}${eol}`;
      lines.push(line);
      size += line.length;
    }
    const padding = 'p'.repeat(BLOCK_SIZE - size - Buffer.byteLength(lead) - last.length);
    return Buffer.concat([Buffer.from(`${lines.join('')}${lead}${padding}`), last, first]);
  }

  function bytes(text, start, end) {
    return Buffer.from(text).subarray(start, end);
  }

  function random(seed) {
    let state = seed;
    return (limit) => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state % limit;
    };
  }

  it('should read a block that ends between a closing quote and a carriage return and line feed', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,"', before: bytes('x"'), after: bytes('\r\nSET,last\r\n'), eol: '\r\n' }), 3);
  });

  it('should report no fault for a block that ends between the carriage return and the line feed after a closing quote', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,"', before: bytes('x"\r'), after: bytes('\nSET,last\r\n'), eol: '\r\n' }), 3);
  });

  it('should read a block that ends inside a quoted field', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,"', before: bytes('left,\n'), after: bytes('\n,right"\nSET,last\n') }), 3);
  });

  it('should read a block that ends inside an escaped quote', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,"', before: bytes('x"'), after: bytes('"y"\nSET,last\n') }), 3);
  });

  it('should read a block that ends between a carriage return and a line feed', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,', before: bytes('x\r'), after: bytes('\nSET,last\r\n'), eol: '\r\n' }), 3);
  });

  it('should read a block that ends inside a character of several bytes', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,', before: bytes('€', 0, 1), after: Buffer.concat([bytes('€', 1), bytes('uro\nSET,😀\n')]) }), 3);
    sameAsWhole(acrossBlocks({ lead: 'SET,', before: bytes('😀', 0, 3), after: Buffer.concat([bytes('😀', 3), bytes('\nSET,last\n')]) }), 3);
  });

  it('should read a block that ends inside a malformed quote', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,"', before: bytes('bad"q'), after: bytes('uote"\nSET,last\n') }), 3);
  });

  it('should read a file with an empty last line', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,', before: bytes('x\n'), after: bytes('SET,last\n\n') }), 3);
    sameAsWhole(acrossBlocks({ lead: 'SET,', before: bytes('x\n'), after: bytes('\n') }), 3);
  });

  it('should read a file with no final line break', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,', before: bytes('x\n'), after: bytes('SET,last') }), 3);
    sameAsWhole(acrossBlocks({ lead: 'SET,"', before: bytes('x'), after: bytes('y"') }), 3);
  });

  it('should read a file that ends where a block ends', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,', before: bytes('x\n'), after: bytes('') }), 2);
    sameAsWhole(acrossBlocks({ lead: 'SET,', before: bytes('x'), after: bytes('') }), 2);
  });

  it('should read a file with a quote that is never closed', () => {
    sameAsWhole(acrossBlocks({ lead: 'SET,"', before: bytes('x\n'), after: bytes('SET,last\n') }), 3);
  });

  it('should read files of random cells, quotes and line endings as papaparse reads them whole', () => {
    const next = random(729);
    for (let file = 0; file < 8; file++) {
      const pieces = [];
      for (let size = 0; size < BLOCK_SIZE * 2.5; size += 3) pieces.push(PIECES[next(PIECES.length)]);
      sameAsWhole(pieces.join(''), Math.ceil(Buffer.byteLength(pieces.join('')) / BLOCK_SIZE) + 1);
    }
  });
});
