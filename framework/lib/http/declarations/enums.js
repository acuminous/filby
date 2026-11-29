import { HttpError, decode } from '../handler.js';
import { STRING, CACHE_CONTROL_HEADERS, object, response, errorResponse } from '../openapi.js';
import { sql } from '../../database/sql.js';

const ENUM_DECLARATION = { $ref: '#/components/schemas/EnumDeclaration' };

const routes = [
  [/^\/enums$/, listEnums],
  [/^\/enums\/([^/]+)$/, getEnum],
];

const paths = {
  '/enums': {
    get: {
      operationId: 'listEnumDeclarations',
      summary: 'Enums',
      description: 'Every enum, ordered by name, with its values in declared order',
      responses: {
        200: response('The enums', { type: 'array', items: ENUM_DECLARATION }, CACHE_CONTROL_HEADERS),
      },
    },
  },
  '/enums/{name}': {
    get: {
      operationId: 'getEnumDeclaration',
      summary: 'Enum declaration',
      description: 'The enum with its values in declared order',
      parameters: [
        { name: 'name', in: 'path', required: true, description: 'The canonical enum name, URL-encoded', schema: STRING },
      ],
      responses: {
        200: response('The enum declaration', ENUM_DECLARATION, CACHE_CONTROL_HEADERS),
        400: errorResponse('An enum name that cannot be URL-decoded'),
        404: errorResponse('The enum does not exist'),
      },
    },
  },
};

const schemas = {
  EnumDeclaration: object({ name: STRING, declaredName: STRING, values: { type: 'array', items: { $ref: '#/components/schemas/EnumValue' } } }),
  EnumValue: object({ value: STRING, since: { type: ['integer', 'null'] } }),
};

async function listEnums(filby) {
  return filby.withTransaction((tx) => loadEnums(tx));
}

async function getEnum(filby, [, encoded]) {
  const name = decode(encoded, 'enum');
  const [declaration] = await filby.withTransaction((tx) => loadEnums(tx, name));
  if (!declaration) throw new HttpError(404, `Enum '${name}' does not exist`);
  return declaration;
}

async function loadEnums(tx, name = null) {
  const { rows } = await tx.query(sql.enums.list, [name]);
  return rows.map(toDeclaration);
}

function toDeclaration({ name, declared_name, values }) {
  return { name, declaredName: declared_name, values };
}

export { routes, paths, schemas };
