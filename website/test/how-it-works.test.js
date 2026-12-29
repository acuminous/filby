import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import Ajv from 'ajv';
import { parse } from 'yaml';

import { effectiveDate, season } from '../src/dates.js';
import { headings, page, text } from './dist.js';

const html = page('/how-it-works/');
const KEYS = ['plan', 'roaming', 'hotspot_data', 'contract'];
const between = (start, end) => html.slice(html.indexOf(start)).split(end)[0];

describe('how it works', () => {
  it('explains the five numbered steps', () => {
    assert.deepEqual(headings(html, 3).slice(0, 5), ['1 Drafts', '2 Change sets', '3 Snapshots', '4 Projections', '5 Notifications']);
  });

  it('describes the diagram in words', () => {
    assert.match(html, /<svg[^>]*role="img"[^>]*aria-label="Drafts \(1\) go from Filby to your source control, and approved change sets \(2\) come back\. Filby keeps snapshots \(3\) in PostgreSQL\. It serves projections \(4\) to your website, billing, partner, analytics and other systems, and sends them notifications \(5\)\."/);
  });

  it('names no particular source control system', () => {
    assert.match(html, /class="t"[^>]*>Source Control<\/text>/);
    assert.doesNotMatch(text(between('<h1', 'class="next"')), /GitHub/);
    assert.doesNotMatch(html.match(/<meta name="description"[^>]*>/)[0], /GitHub/);
  });

  it('shows YAML that Filby accepts', () => {
    const source = readFileSync(new URL('../src/plans.yaml', import.meta.url), 'utf8');
    const schema = JSON.parse(readFileSync(new URL('../../framework/lib/schema.json', import.meta.url)));
    const validate = new Ajv({ strict: false, validateFormats: false }).compile(schema);
    assert.equal(between('<pre class="yaml"', '</pre>').replace(/^[^>]*>/, '').replace(/<[^>]+>/g, '').trim(), source.trim());
    assert.ok(validate(parse(source)), JSON.stringify(validate.errors));
    assert.ok(!validate(parse(source.replace('ADD_ENTITY', 'ADD_ENTITTY'))));
  });

  it('shows the same plans in the spreadsheet and the response', () => {
    const response = JSON.parse(text(between('<pre class="json"', '</pre>')));
    assert.deepEqual(response.map(Object.keys), Array(5).fill(KEYS));
    assert.deepEqual(response.map(({ plan }) => plan), ['Basic', 'Business', 'Family', 'Student', 'Unlimited']);

    const rows = [...between('<tbody', '</tbody>').matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((row) => [...row[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((cell) => text(cell[1])).slice(1));
    const sheet = rows.map((row) => Object.fromEntries(KEYS.map((key, index) => [key, row[index]])));
    assert.deepEqual(sheet.sort((a, b) => a.plan.localeCompare(b.plan)), response);
  });

  it('gives the change set one date, and approves it outside the sheet', () => {
    const date = effectiveDate(new Date());
    assert.ok(text(html).includes(`${season(date)} plans`));
    assert.ok(html.indexOf('Approved by Sarah, in Filby UI') > html.indexOf('</table>'));
  });
});
