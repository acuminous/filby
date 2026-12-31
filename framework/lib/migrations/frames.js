import fs from 'node:fs';
import path from 'node:path';

import papaparse from 'papaparse';

import { canonicalise, v } from '../naming.js';
import { csvDelimiter } from './csv-limits.js';

const CHUNK_SIZE = 1000;

function frameChunks(frame, options) {
  return frame.source ? csvChunks(frame, loadCsv(frame, options)) : dataChunks(frame);
}

function* dataChunks(frame) {
  for (let i = 0; i < frame.data.length; i += CHUNK_SIZE) {
    yield toChunk(frame, frame.data.slice(i, i + CHUNK_SIZE).map((data, index) => ({ action: frame.action, data: emptyAsNull(data), location: i + index })));
  }
}

function* csvChunks(frame, { records, toRow }) {
  for (let i = 0; i < records.length; i += CHUNK_SIZE) {
    yield toChunk(frame, records.slice(i, i + CHUNK_SIZE).map(toRow));
    records.fill(undefined, i, i + CHUNK_SIZE);
  }
}

function emptyAsNull(data) {
  return Object.fromEntries(Object.entries(data).map(([field, value]) => [field, value === '' ? null : value]));
}

function toChunk(frame, rows) {
  const fields = new Map();
  for (const key of rows.flatMap(({ data }) => Object.keys(data))) if (!fields.has(canonicalise(key))) fields.set(canonicalise(key), key);
  const prefix = frame.source ? `${frame.source}:` : `${frame.pointer}/data/`;
  return { fields: [...fields.keys()], given: [...fields.values()], rows: rows.map(({ action, data, location }) => ({ action: frameAction(action), data: canonicalKeys(frame, data), location })), prefix, csv: Boolean(frame.source) };
}

function canonicalKeys(frame, data) {
  const keys = new Map();
  for (const key of Object.keys(data)) {
    const other = keys.get(canonicalise(key));
    if (other !== undefined) throw new Error(`Frame for entity '${frame.entity} ${v(frame.version)}' cannot set both '${other}' and '${key}', because both become '${canonicalise(key)}'`);
    keys.set(canonicalise(key), key);
  }
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [canonicalise(key), value]));
}

function frameAction(action) {
  const canonicalAction = action.toUpperCase();
  return canonicalAction === 'POST' ? 'SET' : canonicalAction;
}

function loadCsv(frame, options) {
  const csvPath = path.resolve(options.data.directory, frame.source);
  const { records, fields, errors } = parseCsv(csvPath);
  if (errors[0]) throw new Error(`Error parsing ${csvPath}:${errors[0].row} - ${errors[0].message}`);
  const actionColumn = findActionColumn(frame, fields);
  const hasActionColumn = actionColumn !== undefined;
  if (frame.action !== undefined && hasActionColumn) throw new Error(`Frame for entity '${frame.entity} ${v(frame.version)}' specifies action '${frame.action}' but ${csvPath} also has an fby_action column`);
  if (frame.action === undefined && !hasActionColumn) throw new Error(`Frame for entity '${frame.entity} ${v(frame.version)}' does not specify an action and ${csvPath} has no fby_action column`);
  const toData = ({ values }) => Object.fromEntries(fields.map((field, index) => [field, values[index] === '' ? null : values[index]]));
  if (frame.action !== undefined) return { records, toRow: (record) => ({ action: frame.action, data: toData(record), location: record.row }) };
  const actionIndex = fields.indexOf(actionColumn);
  const unspecified = records.find(({ values }) => values[actionIndex] === '');
  if (unspecified) throw new Error(`Error parsing ${csvPath}:${unspecified.row} - Missing action`);
  return {
    records,
    toRow: (record) => {
      const { [actionColumn]: action, ...data } = toData(record);
      return { action, data, location: record.row };
    },
  };
}

function findActionColumn(frame, fields) {
  const column = fields.find((field) => canonicalise(field) === 'fby_action');
  if (column !== undefined || frame.action !== undefined) return column;
  return fields.slice(0, 1).find((field) => canonicalise(field) === 'action');
}

function parseCsv(csvPath) {
  const { data, errors } = papaparse.parse(fs.readFileSync(csvPath, 'utf8'), {
    delimiter: csvDelimiter(csvPath),
    dynamicTyping: false,
  });
  const [header = { values: [] }, ...records] = data.map((values, index) => ({ values, row: index + 1 })).filter(({ values }) => values.length > 1 || values[0] !== '');
  return {
    records,
    fields: header.values,
    errors: errors.map(({ message, row }) => ({ message, row: row + 1 })).concat(csvShapeErrors(header, records)),
  };
}

function csvShapeErrors(header, body) {
  const fields = header.values;
  const duplicate = fields.find((field, index) => fields.indexOf(field) !== index);
  const errors = duplicate === undefined ? [] : [{ message: `Duplicate column '${duplicate}'`, row: header.row }];
  for (const { values, row } of body) {
    if (values.length < fields.length) errors.push({ message: `Too few fields: expected ${fields.length} fields but parsed ${values.length}`, row });
    if (values.length > fields.length) errors.push({ message: `Too many fields: expected ${fields.length} fields but parsed ${values.length}`, row });
  }
  return errors;
}

export { frameChunks };
