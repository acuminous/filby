import path from 'node:path';

import { normaliseReference, parseMigration } from './render-migration.js';
import { isBareDate } from './template-helpers.js';

const DATE_TIME = /^(\d{4})-(\d\d)-(\d\d)[t\s](\d\d):(\d\d):(\d\d)(?:\.(\d+))?(?:z|([+-])(\d\d)(?::?(\d\d))?)$/i;
const DAY = 24 * 60 * 60 * 1000;
const NAMED_ZONE = /\/|^UTC$/i;

/**
 * @param {string} filename
 * @param {string} content
 * @returns {import('../../index.js').TouchedEntities}
 */
export function getTouchedEntities(filename, content) {
  if (path.extname(filename) === '.sql') return { known: false };
  const operations = parseMigration({ filename, script: content }).flatMap((instruction, index) => toTouch(filename, instruction, index));
  return { known: true, operations };
}

function toTouch(filename, instruction, index) {
  switch (instruction.operation) {
    case 'ADD_CHANGE_SET': return [toChangeSetTouch(instruction, `${filename}: /${index}`)];
    case 'ALTER_ENTITY':
    case 'DROP_ENTITY': return [{ operation: instruction.operation, entities: [{ name: instruction.name, version: instruction.version }] }];
    default: return [];
  }
}

function toChangeSetTouch({ operation, description, effective, timezone, changes, frames }, location) {
  const entities = new Map();
  for (const frame of changes ?? frames) {
    const { entity: name, version } = normaliseReference('entity', frame);
    entities.set(`${name}@${version}`, { name, version });
  }
  return { operation, description, effective: toInstant(effective, timezone, location), entities: [...entities.values()] };
}

function toInstant(effective, timezone, location) {
  if (isBareDate(effective)) return toLocalMidnight(effective, timezone, location);
  const [, year, month, day, hours, minutes, seconds, fraction = '', sign, offsetHours = 0, offsetMinutes = 0] = DATE_TIME.exec(effective);
  const offset = (sign === '-' ? -1 : 1) * (Number(offsetHours) * 60 + Number(offsetMinutes)) * 60 * 1000;
  return new Date(toWallTime(year, month, day, hours, minutes, seconds) + Number(fraction.padEnd(3, '0').slice(0, 3)) - offset);
}

function toLocalMidnight(date, timezone, location) {
  const format = toFormat(timezone, location);
  const [year, month, day] = date.split('-');
  const wallTime = toWallTime(year, month, day);
  const before = getOffset(format, wallTime - DAY);
  const after = getOffset(format, wallTime + DAY);
  return new Date(wallTime - (getOffset(format, wallTime - after) === after ? after : before));
}

function toFormat(timezone, location) {
  try {
    if (!NAMED_ZONE.test(timezone)) throw new RangeError(`Not a named timezone: ${timezone}`);
    return new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  } catch (cause) {
    throw new Error(`${location}/timezone '${timezone}' is not a timezone that can be resolved`, { cause });
  }
}

function getOffset(format, instant) {
  const { era, year, month, day, hour, minute, second } = Object.fromEntries(format.formatToParts(instant).map(({ type, value }) => [type, value]));
  return toWallTime(era === 'BC' ? 1 - year : year, month, day, hour, minute, second) - instant;
}

function toWallTime(year, month, day, hours = 0, minutes = 0, seconds = 0) {
  return new Date(0).setUTCFullYear(year, month - 1, day) + ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000;
}
