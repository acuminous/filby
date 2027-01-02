import fs from 'node:fs';
import { StringDecoder } from 'node:string_decoder';

import papaparse from 'papaparse';

import { csvDelimiter } from './csv-limits.js';

const BLOCK_SIZE = 256 * 1024;
const SAMPLE_LENGTH = 1024 * 1024;
const SAMPLE_SIZE = 4 * SAMPLE_LENGTH;

function* csvBlocks(csvPath) {
  const delimiter = csvDelimiter(csvPath);
  const newline = guessNewline(csvPath, delimiter);
  const decoder = new StringDecoder('utf8');
  const buffer = Buffer.alloc(BLOCK_SIZE);
  const fd = fs.openSync(csvPath, 'r');
  try {
    let unparsed = '';
    let parsed = 0;
    let finished = false;
    for (let position = 0; !finished; position += BLOCK_SIZE) {
      const length = fs.readSync(fd, buffer);
      finished = length === 0;
      const decoded = finished ? decoder.end() : decoder.write(buffer.subarray(0, length));
      const text = unparsed + (position === 0 ? withoutByteOrderMark(decoded) : decoded);
      const { data, errors, meta } = new papaparse.Parser({ delimiter, newline }).parse(text, 0, !finished);
      const offset = parsed + 1;
      unparsed = text.substring(meta.cursor);
      parsed += data.length;
      yield {
        records: data.map((values, index) => ({ values, row: offset + index })).filter(({ values }) => values.length > 1 || values[0] !== ''),
        errors: errors.filter(({ row }) => row < data.length || finished).map(({ code, message, row }) => ({ code, message, row: offset + row })),
      };
    }
  } finally {
    fs.closeSync(fd);
  }
}

function guessNewline(csvPath, delimiter) {
  const buffer = Buffer.alloc(SAMPLE_SIZE);
  const fd = fs.openSync(csvPath, 'r');
  try {
    const text = withoutByteOrderMark(buffer.toString('utf8', 0, fs.readSync(fd, buffer)));
    return papaparse.parse(text.substring(0, SAMPLE_LENGTH), { delimiter, preview: 1 }).meta.linebreak;
  } finally {
    fs.closeSync(fd);
  }
}

function withoutByteOrderMark(text) {
  return text.replace(/^\ufeff/, '');
}

export { BLOCK_SIZE, csvBlocks };
