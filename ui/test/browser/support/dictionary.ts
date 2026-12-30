import Yadda from 'yadda';

import { ENVIRONMENTS, PEOPLE } from './holidayPark.js';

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

const VERSIONED = /(\S.*?) v(\d+)/;
const BLOCK = /([\s\S]*)/;
const ACTION = '(?:Propose|Approve|Reject|Merge|Withdraw)';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const KEYS = { Return: 'Enter', Tab: 'Tab', F2: 'F2', Delete: 'Delete', 'Option with Return': 'Alt+Enter', 'the keys for undo': 'ControlOrMeta+Z', 'the keys for redo': 'ControlOrMeta+Shift+Z' };
const BARS = { 'one bar': 1, 'two bars': 2 };
const COLUMNS = { name: 'Projection', description: 'Description', 'number of change sets': 'Change sets' };

const TERMS: Record<string, [RegExp, Yadda.Converter?]> = {
  Person: [oneOf(PEOPLE.flatMap(({ name, firstName }) => [name, firstName])), async (text: string) => PEOPLE.find(({ name, firstName }) => text === name || text === firstName)],
  Environment: [oneOf(ENVIRONMENTS.map(({ called }) => called)), async (text: string) => ENVIRONMENTS.find(({ called }) => text === called)],
  Projection: [VERSIONED, versioned],
  Projections: [BLOCK, converters.table],
  ProjectionNames: [BLOCK, converters.list],
  ProjectionPart: [oneOf(Object.keys(COLUMNS)), async (text: string) => COLUMNS[text as keyof typeof COLUMNS]],
  Documents: [BLOCK, converters.table],
  Request: [/([A-Z]+) (\/[^\s?]*)(?:\?(\S+))?/, async (verb: string, path: string, query: string): Promise<Request> => ({ verb, path, query })],
  Entity: [VERSIONED, versioned],
  Records: [BLOCK, converters.table],
  FieldValue: [/the (\w+) (\S+)/, async (field: string, value: string): Promise<FieldValue> => ({ field, value })],
  ChangeSet: [/(\d+)/, converters.integer],
  ChangeSets: [BLOCK, converters.table],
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
  TimeZone: [/([A-Z][A-Za-z_]+(?:\/[A-Za-z_]+)+)/],
  Description: [/(.+)/],
  Question: [/(.+[?.])/],
  Answer: [/(Cancel|Discard|Remove)/],
  Field: [/([a-z][a-z_]*)/],
  Fields: [/([a-z][a-z_]*(?:, [a-z][a-z_]*)* and [a-z][a-z_]*)/, async (text: string) => text.split(/, | and /)],
  RowNumber: [/(\d+)/, converters.integer],
  CellText: [/(.+)/],
  Zoom: [/(\d+)%/, converters.integer],
  WindowSize: [/(\d+) by (\d+)/, async (width: string, height: string): Promise<WindowSize> => ({ width: Number(width), height: Number(height) })],
  Side: [/(left|right)/],
  SheetCell: [/the ([a-z][a-z_]*) of ([A-Z][A-Z0-9_]*)/, async (field: string, key: string): Promise<SheetCell> => ({ field, key })],
  RowKey: [/([A-Z][A-Z0-9_]*)/],
  Shade: [/(grey|dark)/],
  RowMark: [/(added|changed|deleted)/],
  Bars: [oneOf(Object.keys(BARS)), async (text: string) => BARS[text as keyof typeof BARS]],
  Key: [oneOf(Object.keys(KEYS)), async (text: string) => KEYS[text as keyof typeof KEYS]],
  EnumValue: [/([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*)*)/],
  EnumValues: [BLOCK, converters.list],
  Lines: [BLOCK, converters.list],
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

async function versioned(name: string, version: string): Promise<Versioned> {
  return { name, version: Number(version) };
}

function oneOf(alternatives: string[]) {
  const longestFirst = [...alternatives].sort((a, b) => b.length - a.length);
  return new RegExp(`(${longestFirst.map((each) => each.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`);
}
