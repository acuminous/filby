import Yadda from 'yadda';

import { PEOPLE, SERVERS } from './holidayPark.js';

const { converters } = Yadda;

export type Versioned = { name: string; version: number };
export type FieldValue = { field: string; value: string };
export type Request = { verb: string; path: string; query: [string, string][] };
export type Row = Record<string, string>;

const VERSIONED = /(\S.*?) v(\d+)/;
const BLOCK = /([\s\S]*)/;
const ACTION = '(?:Propose|Approve|Reject|Merge|Withdraw)';
const COLUMNS = { name: 'Projection', description: 'Description', 'number of change sets': 'Change sets' };

const TERMS: Record<string, [RegExp, Yadda.Converter?]> = {
  Person: [oneOf(PEOPLE.flatMap(({ name, firstName }) => [name, firstName])), async (text: string) => PEOPLE.find(({ name, firstName }) => text === name || text === firstName)],
  Server: [oneOf(SERVERS.map(({ name }) => name)), async (text: string) => SERVERS.find(({ name }) => text === name)],
  Projection: [VERSIONED, versioned],
  Projections: [BLOCK, converters.table],
  ProjectionNames: [BLOCK, converters.list],
  ProjectionPart: [oneOf(Object.keys(COLUMNS)), async (text: string) => COLUMNS[text as keyof typeof COLUMNS]],
  Documents: [BLOCK, converters.table],
  Request: [/([A-Z]+) (\/[^\s?]*)(?:\?(\S+))?/, async (verb: string, path: string, query: string): Promise<Request> => ({ verb, path, query: sorted(new URLSearchParams(query)) })],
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
  Actions: [new RegExp(`(do nothing with|${ACTION}(?: or ${ACTION})*)`), async (text: string) => (text === 'do nothing with' ? [] : text.split(' or '))],
  Count: [/(\d+)/, converters.integer],
};

export default Object.entries(TERMS).reduce((dictionary, [term, [pattern, converter]]) => dictionary.define(term, pattern, converter), new Yadda.Dictionary());

export function isTerm(name: string) {
  return name in TERMS;
}

export function sorted(query: URLSearchParams) {
  return [...query].sort(([a], [b]) => a.localeCompare(b));
}

async function versioned(name: string, version: string): Promise<Versioned> {
  return { name, version: Number(version) };
}

function oneOf(alternatives: string[]) {
  const longestFirst = [...alternatives].sort((a, b) => b.length - a.length);
  return new RegExp(`(${longestFirst.map((each) => each.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`);
}
