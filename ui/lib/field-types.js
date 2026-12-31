const KINDS = {
  text: [
    'text',
    'character varying',
    'varchar',
    'character',
    'char',
    'bpchar',
    'name',
    'uuid',
    'date',
    'time',
    'time without time zone',
    'timestamp',
    'timestamp without time zone',
    'timestamp with time zone',
    'timestamptz',
    'inet',
    'cidr',
    'macaddr',
    'macaddr8',
    'int4range',
    'int8range',
    'numrange',
    'tsrange',
    'daterange',
    'xml',
    'bit',
    'bit varying',
    'varbit',
    'line',
    'lseg',
    'box',
    'path',
    'polygon',
    'tsvector',
    'tsquery',
  ],
  number: ['smallint', 'int2', 'integer', 'int', 'int4', 'bigint', 'int8', 'numeric', 'decimal', 'dec', 'real', 'float4', 'double precision', 'float8', 'float', 'oid'],
  boolean: ['boolean', 'bool'],
  json: ['json', 'jsonb'],
};

/** @type {Map<string, 'text' | 'number' | 'boolean' | 'json'>} */
const HANDLED = new Map(Object.entries(KINDS).flatMap(([kind, names]) => names.map((name) => [name, /** @type {'text' | 'number' | 'boolean' | 'json'} */ (kind)])));
const UNLISTED = new Set(['box']);

export const REFUSED_TYPES = ['time with time zone', 'timetz', 'bytea', 'interval', 'point', 'circle'];

const ARRAY = /(?:\s+array)?((?:\s*\[\s*\d*\s*\])*)\s*$/i;
const CATALOGUE = /^\s*pg_catalog\s*\.\s*/i;
const MODIFIER = /\s*\([^)]*\)\s*/g;

/** @param {string} type */
export function readType(type) {
  const [suffix = '', brackets = ''] = ARRAY.exec(type) ?? [];
  const dimensions = brackets.split('[').length - 1 || (suffix.trim() === '' ? 0 : 1);
  const name = type.slice(0, type.length - suffix.length).replace(CATALOGUE, '').replace(MODIFIER, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
  return { name, dimensions };
}

/** @param {string} name */
export function kindOf(name) {
  return HANDLED.get(name);
}

/** @param {string} name */
export function listable(name) {
  return !UNLISTED.has(name);
}

/** @param {string} name */
export function isRefused(name) {
  return REFUSED_TYPES.some((refused) => name === refused || name.startsWith(`${refused} `));
}

/** @param {string} type */
export function isTextType(type) {
  const { name, dimensions } = readType(type);
  return name !== '' && dimensions === 0 && !isRefused(name);
}
