import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import ts from 'typescript';
import { constants } from './constants.js';

const root = new URL('../../', import.meta.url);
const reference = readFileSync(new URL('REFERENCE.md', root), 'utf8');
const source = readFileSync(new URL('src/interface.ts', root), 'utf8');

function section(heading: string): string {
  const start = reference.indexOf(`\n## ${heading}\n`);
  assert.notEqual(start, -1, `REFERENCE.md has no "## ${heading}" section`);
  const end = reference.indexOf('\n## ', start + 1);
  return reference.slice(start, end === -1 ? undefined : end);
}

function sorted(values: string[]): string[] {
  return [...values].sort();
}

function duplicates(values: string[]): string[] {
  return sorted([...new Set(values.filter((value, index) => values.indexOf(value) !== index))]);
}

function documentedConstants(): [string, string[]][] {
  const rows = section('Constants')
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .slice(2);
  return rows.map(([, name = '', values = '']) => [name, values.split(',').map((value) => value.trim())]);
}

function documentedOperations(): [string, string | undefined][] {
  const headings = [...reference.matchAll(/^#### ƒ (\S+)[^\n]*\n([\s\S]*?)(?=^#{1,6} |(?![\s\S]))/gm)];
  return headings.map(([, name = '', body = '']) => [name, body.match(/```ts\n([\s\S]*?)```/)?.[1]]);
}

function driverOperations(): [string, string][] {
  const file = ts.createSourceFile('interface.ts', source, ts.ScriptTarget.Latest, true);
  const driver = file.statements.find((statement): statement is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(statement) && statement.name.text === 'Driver');
  assert.ok(driver && ts.isTypeLiteralNode(driver.type), 'src/interface.ts has no Driver type literal');
  return driver.type.members.filter(ts.isMethodSignature).map((member) => [member.name.getText(file), member.getText(file)]);
}

function normalise(signature: string): string {
  return signature
    .replace(/\s+/g, '')
    .replace(/;\}/g, '}')
    .replace(/;$/, '');
}

describe('The Constants table in the reference', () => {
  const documented = documentedConstants();
  const names = documented.map(([name]) => name);

  it('lists every exported constant once, and no other', () => {
    assert.deepEqual(duplicates(names), [], 'Constants listed more than once');
    assert.deepEqual(sorted(names), sorted(Object.keys(constants)));
  });

  for (const [name, constant] of Object.entries(constants)) {
    it(`lists every value of ${name} once, and no other`, () => {
      const values = documented.find(([documentedName]) => documentedName === name)?.[1] ?? [];
      assert.deepEqual(duplicates(values), [], `Values of ${name} listed more than once`);
      assert.deepEqual(sorted(values), sorted(Object.values(constant)));
    });
  }
});

describe('The operations in the reference', () => {
  const documented = documentedOperations();
  const operations = driverOperations();
  const names = documented.map(([name]) => name);

  it('are found in the Driver type', () => {
    assert.ok(operations.length > 0);
  });

  it('have a heading for every operation of Driver, once, and for no other', () => {
    assert.deepEqual(duplicates(names), [], 'Operations with more than one heading');
    assert.deepEqual(sorted(names), sorted(operations.map(([name]) => name)));
  });

  for (const [name, signature] of operations) {
    it(`give ${name} the signature it has in Driver`, () => {
      const block = documented.find(([documentedName]) => documentedName === name)?.[1];
      assert.ok(block !== undefined, `REFERENCE.md has no ts block under "#### ƒ ${name}"`);
      assert.equal(normalise(block), normalise(signature));
    });
  }
});
