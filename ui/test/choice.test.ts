import { describe, expect, it } from 'vitest';

import { type Choice, choicesIn, hasNests, labelled, listed, narrow, refuses, settled, withChoice } from '../src/choice';
import { type Level, structure } from '../src/structure';
import { entity, field } from './fixtures';
import { carried, declaration, lookup, nest } from './projectionFixtures';

const MANUFACTURER = entity({ name: 'Manufacturer', fields: [field('code', 'TEXT', { key: true }), field('name'), field('country')] });
const MODEL = entity({ name: 'Model', fields: [field('manufacturer_code', 'TEXT', { key: true }), field('code', 'TEXT', { key: true }), field('name'), field('berths', 'INTEGER')] });
const PRICE = entity({ name: 'Price', fields: [field('model_code', 'TEXT', { key: true }), field('year', 'INTEGER', { key: true }), field('amount', 'NUMERIC')] });
const ACCESSORY = entity({ name: 'Accessory', fields: [field('model_code', 'TEXT', { key: true }), field('code', 'TEXT', { key: true }), field('name')] });
const GRADE = entity({ name: 'Grade', fields: [field('code', 'TEXT', { key: true }), field('name')] });

// A manufacturer nests its models, and a model nests its prices and accessories and looks up its grade, which serves its name alone.
const CATALOGUE = declaration({
  name: 'Catalogue',
  root: { name: 'Manufacturer', version: 1 },
  nests: [
    nest(
      'models',
      'Model',
      { manufacturer_code: 'code' },
      {
        nests: [nest('prices', 'Price', { model_code: 'code' }), nest('accessories', 'Accessory', { model_code: 'code' }), lookup('grade', 'Grade', { code: 'code' }, { fields: [carried('name')] })],
      },
    ),
  ],
});

const ROOT = structure(CATALOGUE, [MANUFACTURER, MODEL, PRICE, ACCESSORY, GRADE]) as Level;

function query(text: string) {
  return new URLSearchParams(text);
}

function include(...names: string[]): Choice[] {
  return [{ kind: 'include', names }];
}

function exclude(...names: string[]): Choice[] {
  return [{ kind: 'exclude', names }];
}

function paths(level: Level, path: string[] = []): string[] {
  return [...level.fields.map(({ name }) => [...path, name].join('.')), ...level.levels.flatMap((child) => [[...path, child.name].join('.'), ...paths(child, [...path, child.name ?? ''])])];
}

describe('choice', () => {
  describe('address', () => {
    it('reads the kinds the address names, each with its names in the order of the address', () => {
      expect(choicesIn(query('code=DC'))).toEqual([]);
      expect(choicesIn(query('fby_exclude=models&code=DC&fby_exclude=name'))).toEqual([{ kind: 'exclude', names: ['models', 'name'] }]);
      expect(choicesIn(query('fby_exclude=name&fby_include=models'))).toEqual([
        { kind: 'include', names: ['models'] },
        { kind: 'exclude', names: ['name'] },
      ]);
    });

    it('replaces the names of one kind, and removes the kind when no name is left', () => {
      expect(String(withChoice(query('code=DC&fby_exclude=name'), 'exclude', ['models', 'country']))).toBe('code=DC&fby_exclude=models&fby_exclude=country');
      expect(String(withChoice(query('code=DC&fby_exclude=name'), 'exclude', []))).toBe('code=DC');
      expect(String(withChoice(query('fby_include=name&fby_exclude=country'), 'include', []))).toBe('fby_exclude=country');
    });
  });

  describe('names', () => {
    it('lists fby_shallow first and the fby_shallow of a relation straight after the relation', () => {
      expect(listed(['code', 'name', 'models', 'models.code', 'models.prices', 'models.prices.year', 'fby_shallow', 'models.fby_shallow', 'models.prices.fby_shallow'])).toEqual(['fby_shallow', 'code', 'name', 'models', 'models.fby_shallow', 'models.code', 'models.prices', 'models.prices.fby_shallow', 'models.prices.year']);
    });

    it('leaves the names of one kind without fby_shallow as they are', () => {
      expect(listed(['name', 'models', 'models.name'])).toEqual(['name', 'models', 'models.name']);
    });

    it('labels the fby_shallow of a relation with its path and the word in brackets, and that of the root with the name of the projection', () => {
      expect(['fby_shallow', 'seasons.fby_shallow', 'models.offers.fby_shallow', 'seasons', 'seasons.opens'].map((name) => labelled(name, 'Parks'))).toEqual(['Parks (shallow)', 'seasons (shallow)', 'models.offers (shallow)', 'seasons', 'seasons.opens']);
      expect(labelled('fby_shallow', 'VAT Rates')).toBe('VAT Rates (shallow)');
    });

    it('drops a name beneath a relation that is named whole', () => {
      expect(settled(['models', 'models.name', 'models.fby_shallow', 'models.prices.year', 'name'])).toEqual(['models', 'name']);
      expect(settled(['models.fby_shallow', 'models.prices', 'fby_shallow', 'name'])).toEqual(['models.fby_shallow', 'models.prices', 'fby_shallow', 'name']);
    });
  });

  describe('narrowing', () => {
    it('leaves the tree as it is with no choice, and with both kinds, which Filby refuses', () => {
      expect(narrow(ROOT, [])).toBe(ROOT);
      expect(narrow(ROOT, [...include('name'), ...exclude('country')])).toBe(ROOT);
    });

    it('includes only the fields that are named, and the key fields', () => {
      expect(paths(narrow(ROOT, include('name')))).toEqual(['code', 'name']);
    });

    it('includes a relation that is named whole, with everything beneath it', () => {
      expect(paths(narrow(ROOT, include('models')))).toEqual(['code', 'models', 'models.code', 'models.name', 'models.berths', 'models.prices', 'models.prices.year', 'models.prices.amount', 'models.accessories', 'models.accessories.code', 'models.accessories.name', 'models.grade', 'models.grade.name']);
    });

    it('includes the parents of a name with their key fields alone', () => {
      expect(paths(narrow(ROOT, include('models.prices.amount')))).toEqual(['code', 'models', 'models.code', 'models.prices', 'models.prices.year', 'models.prices.amount']);
    });

    it('includes a relation whole when a path inside it is named as well', () => {
      expect(paths(narrow(ROOT, include('models.prices', 'models.prices.amount', 'models.prices.fby_shallow')))).toEqual(['code', 'models', 'models.code', 'models.prices', 'models.prices.year', 'models.prices.amount']);
    });

    it('includes every field of the root and none of its relations for fby_shallow', () => {
      expect(paths(narrow(ROOT, include('fby_shallow')))).toEqual(['code', 'name', 'country']);
    });

    it('includes every field of a relation and nothing beneath it for its fby_shallow', () => {
      expect(paths(narrow(ROOT, include('models.fby_shallow')))).toEqual(['code', 'models', 'models.code', 'models.name', 'models.berths']);
      expect(paths(narrow(ROOT, include('fby_shallow', 'models.fby_shallow')))).toEqual(['code', 'name', 'country', 'models', 'models.code', 'models.name', 'models.berths']);
      expect(paths(narrow(ROOT, include('models.fby_shallow', 'models.prices')))).toEqual(['code', 'models', 'models.code', 'models.name', 'models.berths', 'models.prices', 'models.prices.year', 'models.prices.amount']);
    });

    it('includes a level that serves none of its key with the fields that are named', () => {
      expect(paths(narrow(ROOT, include('models.grade.name')))).toEqual(['code', 'models', 'models.code', 'models.grade', 'models.grade.name']);
    });

    it('excludes the fields that are named', () => {
      expect(paths(narrow(ROOT, exclude('name', 'models.berths', 'models.prices.amount')))).toEqual(['code', 'country', 'models', 'models.code', 'models.name', 'models.prices', 'models.prices.year', 'models.accessories', 'models.accessories.code', 'models.accessories.name', 'models.grade', 'models.grade.name']);
    });

    it('excludes a relation that is named, with everything beneath it', () => {
      expect(paths(narrow(ROOT, exclude('models.prices', 'models.grade')))).toEqual(['code', 'name', 'country', 'models', 'models.code', 'models.name', 'models.berths', 'models.accessories', 'models.accessories.code', 'models.accessories.name']);
      expect(paths(narrow(ROOT, exclude('models', 'models.name')))).toEqual(['code', 'name', 'country']);
    });

    it('keeps everything else about a level', () => {
      const narrowed = narrow(ROOT, exclude('name'));
      expect({ ...narrowed, fields: [], levels: [] }).toEqual({ ...ROOT, fields: [], levels: [] });
      expect(narrowed.fields.map(({ name, key }) => [name, key])).toEqual([
        ['code', true],
        ['country', false],
      ]);
    });
  });

  describe('refusals', () => {
    const PARK = entity({ name: 'Park', fields: [field('code', 'TEXT', { key: true }), field('name')] });
    const LINK = entity({ name: 'Park Model', fields: [field('park_code', 'TEXT', { key: true }), field('model_code', 'TEXT', { key: true })] });
    const PIN = entity({ name: 'Pin', fields: [field('park_code', 'TEXT', { key: true }), field('marker'), field('zoom', 'INTEGER')] });
    const PARKS = declaration({
      nests: [nest('models', 'Park Model', { park_code: 'code' }, { fields: [], nests: [lookup('model', 'Model', { code: 'model_code' })] }), lookup('pin', 'Pin', { park_code: 'code' }, { fields: [carried('marker'), carried('zoom')] }), nest('bare', 'Pin', { park_code: 'code' }, { fields: [] })],
    });
    const PARK_ROOT = structure(PARKS, [PARK, LINK, PIN, MODEL]) as Level;

    it('refuses nothing that leaves something at every level', () => {
      expect(refuses(PARK_ROOT, [])).toBe(false);
      expect(refuses(PARK_ROOT, exclude('name', 'pin.marker', 'models'))).toBe(false);
      expect(refuses(PARK_ROOT, include('pin.fby_shallow'))).toBe(false);
      expect(refuses(PARK_ROOT, include('models.fby_shallow', 'models.model'))).toBe(false);
    });

    it('refuses to exclude everything a level holds', () => {
      expect(refuses(PARK_ROOT, exclude('pin.marker', 'pin.zoom'))).toBe(true);
      expect(refuses(PARK_ROOT, exclude('models.model'))).toBe(true);
    });

    it('refuses to include the fby_shallow alone of a relation that has no fields', () => {
      expect(refuses(PARK_ROOT, include('models.fby_shallow'))).toBe(true);
    });

    it('does not refuse a relation that holds nothing to begin with', () => {
      expect(refuses(PARK_ROOT, include('bare'))).toBe(false);
      expect(refuses(PARK_ROOT, exclude('name'))).toBe(false);
    });
  });

  describe('nests', () => {
    it('finds a nest at any depth, and takes a lookup for none', () => {
      expect(hasNests(ROOT)).toBe(true);
      expect(hasNests(narrow(ROOT, exclude('models')))).toBe(false);
      expect(hasNests(narrow(ROOT, include('models.grade')))).toBe(true);
      const beneath = structure(declaration({ nests: [lookup('maker', 'Manufacturer', { code: 'code' }, { nests: [nest('models', 'Model', { manufacturer_code: 'code' })] })] }), [MANUFACTURER, MODEL]) as Level;
      expect(hasNests(beneath)).toBe(true);
      expect(hasNests(narrow(beneath, exclude('maker.models')))).toBe(false);
      expect(hasNests(narrow(beneath, include('maker.name')))).toBe(false);
    });
  });
});
