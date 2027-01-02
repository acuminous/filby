const STRING = { type: 'string' };
const INTEGER = { type: 'integer' };
const CACHE_CONTROL = { schema: STRING };
const CACHE_CONTROL_HEADERS = { 'Cache-Control': CACHE_CONTROL };

const ERROR = object({ error: STRING });
const UNSERVABLE_VALUE = object({
  error: STRING,
  path: { type: 'array', items: { type: ['string', 'integer'] }, description: 'Where the value is in the body that would have been served' },
  value: STRING,
});
const PROJECTION_REFERENCE = object({ name: STRING, version: INTEGER });
const ENTITY_REFERENCE = object({ name: STRING, version: INTEGER });

function object(properties) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

function response(description, schema, headers) {
  return { description, headers, content: { 'application/json': { schema } } };
}

function errorResponse(description) {
  return { description, headers: CACHE_CONTROL_HEADERS, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
}

function unservableResponse(description = 'A stored value that JSON cannot hold, such as NaN or infinity') {
  return { description, headers: CACHE_CONTROL_HEADERS, content: { 'application/json': { schema: { $ref: '#/components/schemas/UnservableValue' } } } };
}

function document(basePath, info, paths, schemas) {
  return {
    openapi: '3.1.0',
    info,
    ...(basePath ? { servers: [{ url: basePath }] } : {}),
    paths,
    components: { schemas },
  };
}

export { STRING, INTEGER, CACHE_CONTROL, CACHE_CONTROL_HEADERS, ERROR, UNSERVABLE_VALUE, PROJECTION_REFERENCE, ENTITY_REFERENCE, object, response, errorResponse, unservableResponse, document };
