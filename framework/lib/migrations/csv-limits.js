import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_CSV_ROW_LIMIT = 2000000;
const DEFAULT_CSV_BYTE_LIMIT = 128 * 1024 * 1024;
const BUFFER_SIZE = 1024 * 1024;
const BYTE_ORDER_MARK = Buffer.from([0xef, 0xbb, 0xbf]);
const QUOTE = 0x22;
const LF = 0x0a;
const CR = 0x0d;

function resolveCsvLimits({ csv: { rowLimit = DEFAULT_CSV_ROW_LIMIT, byteLimit = DEFAULT_CSV_BYTE_LIMIT } = {} } = {}) {
  return { rowLimit, byteLimit };
}

function checkCsvLimits({ filename, directory }, script, limits) {
  const { rowLimit, byteLimit } = resolveCsvLimits(limits);
  const sources = script.flatMap(({ frames = [] }) => frames).map(({ source }) => source).filter(Boolean);
  for (const source of sources) {
    const csvPath = path.resolve(directory, source);
    const { size } = fs.statSync(csvPath);
    if (size > byteLimit) throw new Error(`${filename}: ${source} is ${size} bytes. The limit is ${byteLimit} (csv.byteLimit)`);
    const rows = countCsvRows(csvPath);
    if (rows > rowLimit) throw new Error(`${filename}: ${source} has ${rows} rows. The limit is ${rowLimit} (csv.rowLimit)`);
  }
}

function csvDelimiter(csvPath) {
  return path.extname(csvPath).toLowerCase() === '.tsv' ? '\t' : ',';
}

function countCsvRows(csvPath) {
  const counter = recordCounter(csvDelimiter(csvPath).charCodeAt(0));
  const buffer = Buffer.alloc(BUFFER_SIZE);
  const fd = fs.openSync(csvPath, 'r');
  try {
    let length = fs.readSync(fd, buffer);
    counter.scan(buffer, buffer.subarray(0, 3).equals(BYTE_ORDER_MARK) ? 3 : 0, length);
    while (length > 0) {
      length = fs.readSync(fd, buffer);
      counter.scan(buffer, 0, length);
    }
  } finally {
    fs.closeSync(fd);
  }
  return Math.max(counter.end() - 1, 0);
}

function recordCounter(delimiter) {
  let records = 0;
  let blank = true;
  let fieldStart = true;
  let quoted = false;
  let closing = false;
  let lineBreak;
  let undecided = false;

  function endRecord() {
    if (!blank) records++;
    blank = true;
    fieldStart = true;
  }

  function scan(buffer, start, end) {
    for (let i = start; i < end; i++) {
      const byte = buffer[i];
      if (undecided) {
        undecided = false;
        lineBreak = byte === LF ? LF : CR;
        if (byte === LF) continue;
      }
      if (quoted && !closing) {
        if (byte === QUOTE) closing = true;
        else blank = false;
      } else if (closing && byte === QUOTE) {
        closing = false;
        blank = false;
      } else {
        quoted = false;
        closing = false;
        if (byte === QUOTE && fieldStart) {
          quoted = true;
          fieldStart = false;
        } else if (byte === delimiter) {
          blank = false;
          fieldStart = true;
        } else if (byte === LF && lineBreak !== CR) {
          lineBreak = LF;
          endRecord();
        } else if (byte === CR && lineBreak !== LF) {
          undecided = lineBreak === undefined;
          endRecord();
        } else if (byte !== CR) {
          blank = false;
          fieldStart = false;
        }
      }
    }
  }

  function end() {
    endRecord();
    return records;
  }

  return { scan, end };
}

export { checkCsvLimits, csvDelimiter, resolveCsvLimits };
