import papaparse from 'papaparse';

import { loadProjections } from '../../documents/projection-tree.js';
import { chooseProperties } from '../../documents/relations.js';
import { HttpError, stringify } from '../handler.js';
import { carriedFields } from '../../documents/carried-fields.js';

const NEWLINE = '\r\n';

async function getColumns(tx, projection, changeSetId, relations) {
  const [declared] = await loadProjections(tx, projection.id);
  const choice = chooseProperties(projection, declared, relations);
  const declaration = without(declared, choice.relations);
  if (hasNests(declaration)) throw new HttpError(400, `Projection '${projection.key}' cannot be served as CSV because it has nests`);
  const known = ({ since }) => since === null || since <= changeSetId;
  const kept = (level, prefix) => ({ name }) => !choice.fields.get(prefix.length ? level.id : null)?.has(name);
  const fields = (level, prefix) => carriedFields(level).filter(known).filter(kept(level, prefix)).map(({ name }) => ({ name: [...prefix, name].join('.'), path: [...prefix, name] }));
  const columns = (level, prefix = []) => [...fields(level, prefix), ...level.nests.filter(known).flatMap((lookup) => columns(lookup, [...prefix, lookup.name]))];
  return columns(declaration);
}

function without(level, omitted) {
  return { ...level, nests: level.nests.filter(({ id }) => !omitted.has(id)).map((nest) => without(nest, omitted)) };
}

function hasNests({ nests }) {
  return nests.some((nest) => !nest.lookup || hasNests(nest));
}

function csv(documents, headers, columns = firstRowColumns(documents)) {
  const rows = documents.map((document, index) => columns.map(({ path }) => toCell(path.reduce((value, property) => value?.[property], document), [index, ...path])));
  const body = columns.length ? `${papaparse.unparse([columns.map(({ name }) => name), ...rows], { newline: NEWLINE })}${NEWLINE}` : '';
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', ...headers } });
}

function firstRowColumns([row = {}]) {
  return Object.keys(row).map((name) => ({ name, path: [name] }));
}

function toCell(value, path) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'object' ? stringify(value, path) : String(value);
}

export { getColumns, csv };
