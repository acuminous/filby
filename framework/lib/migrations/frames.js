import path from 'node:path';

import { canonicalise, v } from '../naming.js';
import { csvBlocks } from './csv-reader.js';

const CHUNK_SIZE = 1000;

function frameChunks(frame, directory) {
  return frame.source ? csvChunks(frame, path.resolve(directory, frame.source)) : dataChunks(frame);
}

function* dataChunks(frame) {
  for (let i = 0; i < frame.data.length; i += CHUNK_SIZE) {
    yield toChunk(frame, frame.data.slice(i, i + CHUNK_SIZE).map((data, index) => ({ action: frame.action, data: emptyAsNull(data), location: i + index })));
  }
}

function* csvChunks(frame, csvPath) {
  const toRow = rowReader(frame, csvPath);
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

function rowReader(frame, csvPath) {
  const { fields, actionColumn, fault, unspecified } = inspectCsv(frame, csvPath);
  if (fault) throw new Error(`Error parsing ${csvPath}:${fault.row} - ${fault.message}`);
  const hasActionColumn = actionColumn !== undefined;
  if (frame.action !== undefined && hasActionColumn) throw new Error(`Frame for entity '${frame.entity} ${v(frame.version)}' specifies action '${frame.action}' but ${csvPath} also has an fby_action column`);
  if (frame.action === undefined && !hasActionColumn) throw new Error(`Frame for entity '${frame.entity} ${v(frame.version)}' does not specify an action and ${csvPath} has no fby_action column`);
  if (unspecified !== undefined) throw new Error(`Error parsing ${csvPath}:${unspecified} - Missing action`);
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
        if (values[actionIndex] === '') first.unspecified ??= row;
      }
    }
  }
  const fields = header?.values ?? [];
  return { fields, actionColumn, fault: first.unparsed ?? duplicateError(fields, header?.row) ?? first.misshapen, unspecified: first.unspecified };
}

function duplicateError(fields, row) {
  const duplicate = fields.find((field, index) => fields.indexOf(field) !== index);
  return duplicate === undefined ? undefined : { message: `Duplicate column '${duplicate}'`, row };
}

function shapeError(fields, values, row) {
  if (values.length < fields.length) return { message: `Too few fields: expected ${fields.length} fields but parsed ${values.length}`, row };
  if (values.length > fields.length) return { message: `Too many fields: expected ${fields.length} fields but parsed ${values.length}`, row };
  return undefined;
}

function findActionColumn(frame, fields) {
  const column = fields.find((field) => canonicalise(field) === 'fby_action');
  if (column !== undefined || frame.action !== undefined) return column;
  return fields.slice(0, 1).find((field) => canonicalise(field) === 'action');
}

export { frameChunks };
