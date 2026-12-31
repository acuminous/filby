import addDurationFormats from '@acuminous/ajv-formats-human-duration';
import Ajv from 'ajv';

import fileSchema from '../schema.json' with { type: 'json' };
import { isTextType } from './field-types.js';

const { spaces, sessions } = fileSchema.properties;
const { environments } = spaces.items.properties;
const mounted = { ...environments.items, properties: { ...environments.items.properties, filby: {} }, required: ['name'] };

const OLD_SHAPE = [
  "Invalid config: 'servers' is no longer read. Use 'spaces' instead.",
  "A space has the 'name' that its servers shared, their 'source' without the branch, and 'environments'.",
  "List the servers there in the order that releases pass through them, each with its old 'environment' as its 'name' and with its 'branch'.",
  "Remove 'upstream', which that order replaces.",
].join(' ');

const REGION = /^(?!etc\/)[^/]+\//i;
const UTC = /^utc$/i;

const FORMATS = {
  'web-address': 'must be an http:// or https:// address',
  'time-zone': 'must be the IANA name of a time zone, such as Europe/London or UTC',
  'text-type': 'must name a type that the Workbook can edit as text, which no list is, nor TIME WITH TIME ZONE, BYTEA, INTERVAL, POINT or CIRCLE',
  'repository-folder': 'must be a path from the root of the repository, such as db/migrations, with no leading /, no \\ and no . or .. part',
};

const optionsSchema = {
  ...fileSchema,
  properties: {
    ...fileSchema.properties,
    spaces: { ...spaces, items: { ...spaces.items, properties: { ...spaces.items.properties, environments: { ...environments, items: mounted } } } },
    drivers: { type: 'object' },
    sessions: { ...sessions, properties: { ...sessions.properties, store: {} } },
    dist: { type: 'string' },
  },
};

const ajv = addDurationFormats(new Ajv({ allErrors: true }));

ajv.addFormat('web-address', (value) => URL.canParse(value) && ['http:', 'https:'].includes(new URL(value).protocol));

ajv.addFormat('time-zone', isTimeZone);
ajv.addFormat('repository-folder', isRepositoryFolder);
ajv.addFormat('text-type', isTextType);

const validateFile = ajv.compile(fileSchema);
const validateOptions = ajv.compile(optionsSchema);

export function validateConfig(config) {
  check(validateFile, config);
}

export function validateUiOptions(options) {
  check(validateOptions, options);
}

function check(validate, value) {
  if (Object.hasOwn(Object(value), 'servers')) throw new Error(OLD_SHAPE);
  if (validate(value)) return;
  const err = new Error(validate.errors.map(getErrorMessage).join('\n'));
  throw Object.assign(err, { details: validate.errors });
}

function getErrorMessage({ keyword, instancePath, params, message }) {
  const location = instancePath || '/';
  switch (keyword) {
    case 'additionalProperties': return `Invalid config: ${location} must NOT have additional property '${params.additionalProperty}'`;
    case 'enum': return `Invalid config: ${location} must be one of ${params.allowedValues.map((value) => `'${value}'`).join(', ')}`;
    case 'format': return `Invalid config: ${location} ${FORMATS[params.format] ?? message}`;
    case 'type': return `Invalid config: ${location} must be ${[].concat(params.type).join(' or ')}`;
    default: return `Invalid config: ${location} ${message}`;
  }
}

function isTimeZone(value) {
  if (UTC.test(value)) return true;
  if (!REGION.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function isRepositoryFolder(value) {
  return !value.includes('\\') && !/^[A-Za-z]:/.test(value) && value.replace(/\/$/, '').split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}
