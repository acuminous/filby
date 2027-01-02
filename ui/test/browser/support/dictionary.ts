import Yadda from 'yadda';

import { momentOf } from './clock.js';
import { ENVIRONMENTS, PEOPLE, SPACES } from './holidayPark.js';

const { converters } = Yadda;

export type Versioned = { name: string; version: number };
export type FieldValue = { field: string; value: string };
export type Request = { verb: string; path: string; query: string };
export type Row = Record<string, string>;
export type WindowSize = { width: number; height: number };
export type Side = 'left' | 'right';
export type SheetCell = { field: string; key: string };
export type Shade = 'grey' | 'dark';
export type RowMark = 'added' | 'changed' | 'deleted';
export type Cells = string[][];
export type Computer = { platform: string };
export type Direction = 'up' | 'down';

const VERSIONED = /(\S.*?) v(\d+)/;
const BLOCK = /([\s\S]*)/;
const ACTION = '(?:Update|Propose|Approve|Reject|Merge|Withdraw)';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const KEYS = { Return: 'Enter', Tab: 'Tab', F2: 'F2', Delete: 'Delete', 'Option with Return': 'Alt+Enter', 'Shift with Return': 'Shift+Enter', 'the down arrow': 'ArrowDown', 'the up arrow': 'ArrowUp', 'the keys for undo': 'ControlOrMeta+Z', 'the keys for redo': 'ControlOrMeta+Shift+Z', 'the keys for fill down': 'ControlOrMeta+D', 'the keys for done': 'ControlOrMeta+Enter', 'Option with the up arrow': 'Alt+ArrowUp', 'Option with the down arrow': 'Alt+ArrowDown', Space: 'Space', 'Command with /': 'Meta+/', 'Ctrl with /': 'Control+/', 'Option with Delete': 'Alt+Backspace', 'Alt with Delete': 'Alt+Delete', 'Control with R': 'Control+R', 'Alt with R': 'Alt+R' };
const UNWANTED = {
  'with a space at the end': (text: string) => `${text} `,
  'with non-breaking spaces': (text: string) => text.replaceAll(' ', '\u00A0'),
  'in curly quotes': (text: string) => `\u201C${text}\u201D`,
};
const UNWANTED_CLASSES = ['spaces at the start or end', 'invisible characters', 'typographic characters'];
const COMPUTERS = { 'a Mac': { platform: 'MacIntel' }, 'a Windows PC': { platform: 'Win32' } };
const POSITIONS = ['first', 'second', 'third'];
const BARS = { 'one bar': 1, 'two bars': 2 };
const ORDINALS = ['first', 'second'];
const COLUMNS = { name: 'Projection', description: 'Description', 'number of change sets': 'Change sets' };

const TERMS: Record<string, [RegExp, Yadda.Converter?]> = {
  Person: [oneOf(PEOPLE.flatMap(({ name, firstName }) => [name, firstName])), async (text: string) => PEOPLE.find(({ name, firstName }) => text === name || text === firstName)],
  Space: [oneOf(SPACES)],
  Environment: [oneOf(ENVIRONMENTS.map(({ called }) => called)), async (text: string) => ENVIRONMENTS.find(({ called }) => text === called)],
  Projection: [VERSIONED, versioned],
  Projections: [BLOCK, converters.table],
  ProjectionNames: [BLOCK, converters.list],
  ProjectionPart: [oneOf(Object.keys(COLUMNS)), async (text: string) => COLUMNS[text as keyof typeof COLUMNS]],
  Documents: [BLOCK, converters.table],
  Columns: [BLOCK, converters.table],
  Query: [BLOCK],
  Request: [/([A-Z]+) (\/[^\s?]*)(?:\?(\S+))?/, async (verb: string, path: string, query: string): Promise<Request> => ({ verb, path, query })],
  Entity: [VERSIONED, versioned],
  Records: [BLOCK, converters.table],
  References: [BLOCK, converters.table],
  FieldValue: [/the (\w+) (\S+)/, async (field: string, value: string): Promise<FieldValue> => ({ field, value })],
  ChangeSet: [/(\d+)/, converters.integer],
  ChangeSets: [BLOCK, converters.table],
  RecordRange: [/(\d+) to (\d+) of (\d+)/, async (first: string, last: string, total: string) => `${first}–${last} of ${total}`],
  TideTime: [/(\d{1,2} [A-Z][a-z]{2} \d{4}) at (\d\d:\d\d)/, async (date: string, time: string) => new RegExp(`^${date}(?:,| at) ${time}$`)],
  Hook: [/([\w*-]+(?:\/[\w*-]+)+)/],
  Hooks: [BLOCK, converters.table],
  Event: [/([A-Z]+(?:_[A-Z]+)*)/],
  Change: [/(.+)/],
  Status: [/(Draft|Awaiting approval|Awaiting merge|Awaiting deployment|Merged|Deployed)/],
  Actions: [new RegExp(`(no actions|${ACTION}(?: and ${ACTION})*)`), async (text: string) => (text === 'no actions' ? [] : text.split(' and '))],
  Count: [/(\d+)/, converters.integer],
  EntityName: [/([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*)*(?: v\d+)?)/],
  EntityNames: [/([A-Z][A-Za-z ]*(?:, [A-Z][A-Za-z ]*)* and [A-Z][A-Za-z ]*)/, async (text: string) => text.split(/, | and /)],
  Tabs: [BLOCK, converters.list],
  Day: [/(\d{1,2} [A-Z][a-z]+ \d{4})/, day],
  TimeOfDay: [/(\d\d:\d\d)/],
  Moment: [/(\d\d:\d\d) on ([A-Z][a-z]+day) (\d{1,2} [A-Z][a-z]+ \d{4})/, moment],
  TimeZone: [/(UTC|[A-Z][A-Za-z_]+(?:\/[A-Za-z_]+)+)/],
  Description: [/(.+)/],
  Question: [/(.+[?.])/],
  Answer: [/(Cancel|Discard|Remove|Sign out)/],
  Field: [/([a-z][a-z_]*)/],
  FieldType: [/([A-Z][A-Z ]*(?:\[\])*)/],
  NotFinite: [/(NaN|-?Infinity)/],
  Fields: [/([a-z][a-z_]*(?:, [a-z][a-z_]*)* and [a-z][a-z_]*)/, async (text: string) => text.split(/, | and /)],
  Property: [/([a-z][a-z_]*(?:\.[a-z][a-z_]*)*)/],
  Properties: [/([a-z][a-z_]*(?:, [a-z][a-z_]*)* and [a-z][a-z_]*)/, async (text: string) => text.split(/, | and /)],
  RowNumber: [/(\d+)/, converters.integer],
  CellText: [/(.+)/],
  Zoom: [/(\d+)%/, converters.integer],
  WindowSize: [/(\d+) by (\d+)/, async (width: string, height: string): Promise<WindowSize> => ({ width: Number(width), height: Number(height) })],
  Side: [/(left|right)/],
  SheetCell: [/the ([a-z][a-z_]*) of ([A-Z][A-Z0-9_]*)/, async (field: string, key: string): Promise<SheetCell> => ({ field, key })],
  RowKey: [/([A-Z][A-Z0-9_]*)/],
  Beach: [/([A-Z][A-Z_]*)/],
  ShownTime: [/(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d[+-]\d\d:\d\d)/],
  TypedTime: [/(\d{4}-\d\d-\d\d \d\d:\d\d)/],
  Shade: [/(grey|dark)/],
  RowMark: [/(added|changed|deleted)/],
  Bars: [oneOf(Object.keys(BARS)), async (text: string) => BARS[text as keyof typeof BARS]],
  Key: [oneOf(Object.keys(KEYS)), async (text: string) => KEYS[text as keyof typeof KEYS]],
  EnumValue: [/([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*)*)/],
  EnumValues: [BLOCK, converters.list],
  ListValues: [BLOCK, converters.list],
  KnownName: [/(.+)/],
  Json: [BLOCK],
  Position: [oneOf(POSITIONS), async (text: string) => POSITIONS.indexOf(text)],
  Direction: [/(up|down)/],
  Suggestion: [/(.+)/],
  Suggestions: [BLOCK, converters.list],
  LeftOver: [/(\d+ more)/],
  Lines: [BLOCK, converters.list],
  Cells: [BLOCK, async (text: string): Promise<Cells> => text.split('\n').map((line) => line.split('|').map((cell) => cell.trim()))],
  UnwantedText: [new RegExp(`(.+) ${oneOf(Object.keys(UNWANTED)).source}`), async (text: string, how: string) => UNWANTED[how as keyof typeof UNWANTED](text)],
  UnwantedClass: [oneOf(UNWANTED_CLASSES)],
  Sought: [/(.+)/],
  Replacement: [/(.+)/],
  MatchCount: [/(\d+ of \d+)/],
  Refused: [/(pasted|filled|cleared|cut)/],
  FailureNumber: [/(\d+ of \d+)/],
  Reason: [/(.+)/],
  Computer: [oneOf(Object.keys(COMPUTERS)), async (text: string): Promise<Computer> => COMPUTERS[text as keyof typeof COMPUTERS]],
  Shortcuts: [BLOCK, converters.table],
  Migration: [/(\d{4}\.[a-z0-9-]+\.(?:yaml|sql))/],
  RowCounts: [BLOCK, converters.table],
  Reissued: [BLOCK, converters.table],
  Numbering: [/(\d+ of \d+)/],
  Currency: [/(Behind|Overtaken)/],
  Ordinal: [oneOf(ORDINALS), async (text: string) => ORDINALS.indexOf(text)],
};

export default Object.entries(TERMS).reduce((dictionary, [term, [pattern, converter]]) => dictionary.define(term, pattern, converter), new Yadda.Dictionary());

export function isTerm(name: string) {
  return name in TERMS;
}

async function day(text: string) {
  const [date = '', month = '', year = ''] = text.split(' ');
  const index = MONTHS.indexOf(month);
  if (index === -1) throw new Error(`'${text}' is not a date such as 1 June 2027`);
  return `${year}-${String(index + 1).padStart(2, '0')}-${date.padStart(2, '0')}`;
}

async function moment(time: string, weekday: string, date: string) {
  return momentOf(await day(date), time, weekday);
}

async function versioned(name: string, version: string): Promise<Versioned> {
  return { name, version: Number(version) };
}

function oneOf(alternatives: string[]) {
  const longestFirst = [...alternatives].sort((a, b) => b.length - a.length);
  return new RegExp(`(${longestFirst.map((each) => each.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`);
}
