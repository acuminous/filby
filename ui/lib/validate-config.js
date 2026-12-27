import addDurationFormats from '@acuminous/ajv-formats-human-duration';
import Ajv from 'ajv';

import fileSchema from '../schema.json' with { type: 'json' };

const { servers, sessions } = fileSchema.properties;

const optionsSchema = {
  ...fileSchema,
  properties: {
    ...fileSchema.properties,
    servers: { ...servers, items: { ...servers.items, properties: { ...servers.items.properties, filby: {} }, required: ['name'] } },
    drivers: { type: 'object' },
    sessions: { ...sessions, properties: { ...sessions.properties, store: {} } },
    dist: { type: 'string' },
  },
};

const ajv = addDurationFormats(new Ajv({ allErrors: true }));

ajv.addFormat('web-address', (value) => URL.canParse(value) && ['http:', 'https:'].includes(new URL(value).protocol));

const validateFile = ajv.compile(fileSchema);
const validateOptions = ajv.compile(optionsSchema);

export function validateConfig(config) {
  check(validateFile, config);
}

export function validateUiOptions(options) {
  check(validateOptions, options);
}

function check(validate, value) {
  if (validate(value)) return;
  const err = new Error(validate.errors.map(getErrorMessage).join('\n'));
  throw Object.assign(err, { details: validate.errors });
}

function getErrorMessage({ keyword, instancePath, params, message }) {
  const location = instancePath || '/';
  switch (keyword) {
    case 'additionalProperties': return `Invalid config: ${location} must NOT have additional property '${params.additionalProperty}'`;
    case 'enum': return `Invalid config: ${location} must be one of ${params.allowedValues.map((value) => `'${value}'`).join(', ')}`;
    case 'format': return `Invalid config: ${location} ${params.format === 'web-address' ? 'must be an http:// or https:// address' : message}`;
    case 'type': return `Invalid config: ${location} must be ${[].concat(params.type).join(' or ')}`;
    default: return `Invalid config: ${location} ${message}`;
  }
}
