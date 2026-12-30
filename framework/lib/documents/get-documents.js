import { escapeIdentifier } from 'pg';

import { canonicalise, aggregate, projectionFunction, projectionArguments, parameterHint } from '../naming.js';
import { MissingFunctionError, RelationError } from '../errors.js';
import { fieldReader, toNumber } from '../database/type-parsers.js';
import { sql } from '../database/sql.js';
import { omittedRelations } from './relations.js';

export async function getDocuments(tx, projection, changeSetId, { parameters = {}, pageOffset, pageSize, include, exclude } = {}) {
  const { rows: [declaration] } = await tx.query(sql.projections.getSelection, [projection.name, projection.version]);
  if (!declaration) throw new Error(`Projection '${projection.key}' does not exist`);

  const { rows: declaredParameters } = await tx.query(sql.projections.listParameters, [declaration.id]);
  const names = declaredParameters.flatMap(projectionArguments).map(({ name }) => name);
  const unknown = Object.keys(parameters).find((name) => !names.includes(name));
  if (unknown) throw new Error(`Projection '${projection.key}' has no parameter '${unknown}'${parameterHint(names)}`);
  if (!declaration.root_entity_id && (include !== undefined || exclude !== undefined)) throw new RelationError(`Projection '${projection.key}' is declared with dependencies, so it has no relations to include or exclude`);
  if (!declaration.root_entity_id) return getRows(tx, projection, changeSetId, pageOffset ?? 0, declaration.page_size ? Math.min(pageSize ?? declaration.page_size, declaration.page_max) : pageSize ?? null);

  const values = [changeSetId, ...names.map((name) => parameters[name] ?? null), pageOffset ?? 0, pageSize ?? declaration.page_size ?? null];
  const root = `${escapeIdentifier(projectionFunction(projection.name, projection.version))}(${['fby_change_set_id', ...names, 'fby_page_offset', 'fby_page_size'].map((name, index) => `${escapeIdentifier(`p_${name}`)} => $${index + 1}`).join(', ')})`;

  const { rows: relations } = await tx.query(sql.nests.list, [declaration.id]);
  const omitted = omittedRelations(projection, relations, { include, exclude });

  const reader = fieldReader(tx);
  const query = async (offset, size) => (await reader.query(`SELECT * FROM ${root}`, [...values.slice(0, -2), offset, size])).rows;
  const { documents, total } = await queryPage(query, values.at(-2), values.at(-1));

  const known = await knownFields(tx, changeSetId);
  const declared = relations.filter(({ id, since }) => !omitted.has(id) && (since === null || since <= changeSetId));
  const nests = [];
  for (const nest of declared) {
    const { rows: on } = await tx.query(sql.nests.listJoins, [nest.id]);
    const { rows: order } = await tx.query(sql.nests.listOrder, [nest.id]);
    const { rows: key } = await tx.query(sql.entities.listKeyFields, [nest.entity_id]);
    nests.push({ ...nest, fields: selection(nest, changeSetId), known: known(nest.entity_id), on, order: [...order, ...key.map(({ field }) => ({ field, direction: 'ASC' }))], source: `${escapeIdentifier(aggregate(nest.entity, nest.version))}($1)` });
  }

  const childNames = (parentNestId) => nests.filter((candidate) => candidate.parent_nest_id === parentNestId).map(({ name }) => name);
  const attachNests = async (parents, parentNestId, lineage) => {
    for (const nest of nests.filter((candidate) => candidate.parent_nest_id === parentNestId)) {
      const alias = `c${lineage.length}`;
      const { rows: children } = await reader.query(`SELECT ${alias}.* FROM ${nest.source} ${alias} WHERE ${semiJoin(lineage, alias, nest.on)} ORDER BY ${nestOrder(alias, nest.order)}`, values);
      await attachNests(children, nest.id, [{ source: nest.source, alias, on: nest.on }, ...lineage]);
      attachChildren(parents, nest, children, childNames(nest.id));
    }
  };
  await attachNests(documents, null, [{ source: root, alias: 'a' }]);

  const level = { fields: selection(declaration, changeSetId, declaration.aliases), on: [], known: known(declaration.root_entity_id) };
  return { documents: documents.map((document) => select(document, level, childNames(null))), total };
}

async function getRows(tx, projection, changeSetId, pageOffset, pageSize) {
  const functionName = projectionFunction(projection.name, projection.version);
  const { rowCount: functionExists } = await tx.query(sql.functions.checkExists, [functionName]);
  if (!functionExists) throw new MissingFunctionError(`Function '${functionName}' does not exist`);
  const query = async (offset, size) => (await tx.query(`SELECT *, COUNT(*) OVER () AS fby_total FROM ${escapeIdentifier(functionName)}($1) LIMIT $2 OFFSET $3`, [changeSetId, size, offset])).rows;
  return queryPage(query, pageOffset, pageSize);
}

function semiJoin([parent, ...ancestors], alias, on) {
  const nested = ancestors.length ? ` AND ${semiJoin(ancestors, parent.alias, parent.on)}` : '';
  return `EXISTS (SELECT 1 FROM ${parent.source} ${parent.alias} WHERE ${nestPredicates(alias, parent.alias, on)}${nested})`;
}

function attachChildren(parents, { name, on, lookup, fields, known }, children, childNames) {
  const index = new Map();
  for (const parent of parents) {
    parent[name] = lookup ? null : [];
    const key = JSON.stringify(on.map(({ parent_field }) => parent[parent_field]));
    index.set(key, [...(index.get(key) ?? []), parent]);
  }
  for (const child of children) {
    const key = JSON.stringify(on.map(({ field }) => child[field]));
    const document = select(child, { fields, on, known }, childNames);
    for (const parent of index.get(key) ?? []) {
      if (lookup) parent[name] = document;
      else parent[name].push(document);
    }
  }
}

function selection({ fields, aliases, fields_since }, changeSetId, columns = fields) {
  return fields?.map((field, index) => ({ field, column: columns[index], as: aliases[index], since: fields_since?.[index] ?? null })).filter(({ since }) => since === null || since <= changeSetId);
}

function select(row, { fields, on, known }, childNames) {
  const carried = fields ?? known.names.filter((field) => !on.some((join) => join.field === field)).map((field) => ({ field, column: field, as: field }));
  const value = ({ field, column }) => (known.numbers.has(field) ? toNumber(row[column]) : row[column]);
  return Object.fromEntries([...carried.map((entry) => [entry.as, value(entry)]), ...childNames.map((name) => [name, row[name]])]);
}

async function knownFields(tx, changeSetId) {
  const { rows } = await tx.query(sql.entities.listKnownFields, [changeSetId]);
  return (entityId) => {
    const fields = rows.filter(({ entity_id }) => entity_id === entityId);
    return { names: fields.map(({ name }) => name), numbers: new Set(fields.filter(({ json }) => json === 'number').map(({ name }) => name)) };
  };
}

async function queryPage(query, offset, size) {
  const rows = await query(offset, size);
  const [first] = rows.length === 0 && offset > 0 ? await query(0, 1) : rows;
  return { documents: rows.map(({ fby_total, ...document }) => document), total: Number(first?.fby_total ?? 0) };
}

function nestOrder(alias, order) {
  return order.map(({ field, direction, nulls }) => `${alias}.${escapeIdentifier(canonicalise(field))} ${direction}${nulls ? ` NULLS ${nulls}` : ''}`).join(', ');
}

function nestPredicates(alias, parentAlias, on) {
  return on.map(({ field, parent_field }) => `${alias}.${escapeIdentifier(canonicalise(field))} = ${parentAlias}.${escapeIdentifier(canonicalise(parent_field))}`).join(' AND ');
}
