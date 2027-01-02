import path from 'node:path';

import { canonicalise, v } from '../naming.js';
import { csvBlocks } from './csv-reader.js';

const CHUNK_SIZE = 1000;

const ACTIONS = ['SET', 'DELETE', 'POST'];
const UNPARSED = { MissingQuotes: 'A quoted value is never closed.', InvalidQuotes: 'A quoted value has text after its closing quote.' };

function frameChunks(frame, { directory, filename }) {
  return frame.source ? csvChunks(frame, path.resolve(directory, frame.source), filename) : dataChunks(frame);
}

function* dataChunks(frame) {
  for (let i = 0; i < frame.data.length; i += CHUNK_SIZE) {
    yield toChunk(frame, frame.data.slice(i, i + CHUNK_SIZE).map((data, index) => ({ action: frame.action, data: emptyAsNull(data), location: i + index })));
  }
}

function* csvChunks(frame, csvPath, filename) {
  const toRow = rowReader(frame, csvPath, filename);
  let rows = [];
  for (const record of bodyRecords(csvPath)) {
    rows.push(toRow(record));
    if (rows.length < CHUNK_SIZE) continue;
    yield toChunk(frame, rows);
    rows = [];
  }
  if (rows.length > 0) yield toChunk(frame, rows);
}

function* bodyRecords(csvPath) {
  let header = true;
  for (const { records } of csvBlocks(csvPath)) {
    yield* header ? records.slice(1) : records;
    header &&= records.length === 0;
  }
}

function emptyAsNull(data) {
  return Object.fromEntries(Object.entries(data).map(([field, value]) => [field, value === '' ? null : nonFiniteAsText(value)]));
}

function nonFiniteAsText(value) {
  if (Array.isArray(value)) return value.map(nonFiniteAsText);
  return typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;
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

function rowReader(frame, csvPath, filename) {
  const { fields, actionColumn, fault, unspecified } = inspectCsv(frame, csvPath);
  const unreadable = ({ row, message }) => new Error(`${filename}: ${frame.source}:${row} (${frame.entity} ${v(frame.version)}) - ${message}`);
  if (fault) throw unreadable(fault);
  const hasActionColumn = actionColumn !== undefined;
  if (frame.action !== undefined && hasActionColumn) throw new Error(`Frame for entity '${frame.entity} ${v(frame.version)}' specifies action '${frame.action}' but ${csvPath} also has an fby_action column`);
  if (frame.action === undefined && !hasActionColumn) throw new Error(`Frame for entity '${frame.entity} ${v(frame.version)}' does not specify an action and ${csvPath} has no fby_action column`);
  if (unspecified) throw unreadable(unspecified);
  const toData = ({ values }) => Object.fromEntries(fields.map((field, index) => [field, values[index] === '' ? null : values[index]]));
  if (frame.action !== undefined) return (record) => ({ action: frame.action, data: toData(record), location: record.row });
  return (record) => {
    const { [actionColumn]: action, ...data } = toData(record);
    return { action, data, location: record.row };
  };
}

function inspectCsv(frame, csvPath) {
  let header;
  let actionColumn;
  let actionIndex = -1;
  const first = {};
  for (const { records, errors } of csvBlocks(csvPath)) {
    first.unparsed ??= errors[0];
    for (const { values, row } of records) {
      if (header === undefined) {
        header = { values, row };
        actionColumn = findActionColumn(frame, values);
        actionIndex = values.indexOf(actionColumn);
      } else {
        first.misshapen ??= shapeError(header.values, values, row);
        first.unspecified ??= actionError(actionColumn, values[actionIndex], row);
      }
    }
  }
  const fields = header?.values ?? [];
  return { fields, actionColumn, fault: unparsedError(first.unparsed) ?? duplicateError(fields, header?.row) ?? first.misshapen, unspecified: first.unspecified };
}

function unparsedError(error) {
  return error && { message: UNPARSED[error.code] ?? error.message, row: error.row };
}

function duplicateError(fields, row) {
  const duplicate = fields.find((field, index) => fields.indexOf(field) !== index);
  return duplicate === undefined ? undefined : { message: `The column '${duplicate}' appears more than once.`, row };
}

function shapeError(fields, values, row) {
  if (values.length === fields.length) return undefined;
  return { message: `This row has ${counted(values.length, 'value')}, but the header has ${counted(fields.length, 'column')}.`, row };
}

function actionError(column, action, row) {
  if (action === undefined || ACTIONS.includes(action.toUpperCase())) return undefined;
  return { message: action === '' ? `${column} is empty. It must be SET or DELETE.` : `${column} '${action}' is not SET or DELETE.`, row };
}

function counted(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function findActionColumn(frame, fields) {
  const column = fields.find((field) => canonicalise(field) === 'fby_action');
  if (column !== undefined || frame.action !== undefined) return column;
  return fields.slice(0, 1).find((field) => canonicalise(field) === 'action');
}

export { frameChunks };
