import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FAQS } from '../src/faqs.js';
import { GITHUB, ORIGIN, PAGES } from '../src/site.js';
import { page, read, text } from './dist.js';

const meta = (html, name) => text(html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1] ?? '');
const data = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((match) => JSON.parse(match[1])['@graph']);
const NOT_FOUND = read('404.html').toString();

describe('metadata', () => {
  for (const { path, title, description } of PAGES) {
    it(`describes ${path}`, () => {
      const html = page(path);
      assert.equal(meta(html, 'description'), description);
      assert.equal(meta(html, 'og:title'), title);
      assert.equal(meta(html, 'og:description'), description);
      assert.equal(meta(html, 'og:url'), `${ORIGIN}${path}`);
      assert.equal(meta(html, 'og:image'), `${ORIGIN}/link-preview.jpg`);
      assert.equal(meta(html, 'og:image:alt'), 'Filby. Distributed product data that understands time.');
      assert.equal(meta(html, 'twitter:card'), 'summary_large_image');
      assert.equal(meta(html, 'robots'), '');
    });
  }

  it('describes the software and the questions on Home only', () => {
    const [software, questions] = data(page('/'));
    assert.equal(software['@type'], 'SoftwareApplication');
    assert.equal(software.name, 'Filby');
    assert.equal(software.applicationCategory, 'BusinessApplication');
    assert.equal(software.offers.price, '0');
    assert.match(software.license, /ISC/);
    assert.equal(questions['@type'], 'FAQPage');
    assert.deepEqual(
      questions.mainEntity.map(({ name, acceptedAnswer }) => [name, acceptedAnswer.text]),
      FAQS.map(({ question, answer }) => [question, answer.replace(/<[^>]+>/g, '')]),
    );
    for (const { path } of PAGES.slice(1)) assert.deepEqual(data(page(path)), []);
  });

  it('lists the four pages for crawlers and allows them all', () => {
    const locations = [...read('sitemap.xml').toString().matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
    assert.deepEqual(locations, PAGES.map(({ path }) => ORIGIN + path));
    assert.equal(read('robots.txt').toString(), `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
  });

  it('summarises Filby for assistants', () => {
    const summary = read('llms.txt').toString();
    assert.ok(summary.startsWith('# Filby\n\n> Filby is an open source PIM (product information management system) for organisations where many systems use the same product data. It stores every version of the data in PostgreSQL and serves it over HTTP for any point in time, past or future.\n'));
    for (const { path, description } of PAGES) assert.ok(summary.includes(`(${ORIGIN}${path}): ${description}`));
    assert.ok(summary.includes(GITHUB));
  });

  it('keeps the 404 page out of search', () => {
    assert.equal(meta(NOT_FOUND, 'robots'), 'noindex');
    assert.doesNotMatch(NOT_FOUND, /rel="canonical"/);
  });

  it('has a link preview and icons of the right size', () => {
    const size = (file) => [read(file).readUInt32BE(16), read(file).readUInt32BE(20)];
    const preview = read('link-preview.jpg');
    const frame = preview.indexOf(Buffer.from([0xff, 0xc0]));
    assert.deepEqual([preview.readUInt16BE(frame + 7), preview.readUInt16BE(frame + 5)], [1200, 630]);
    assert.ok(preview.length < 300_000);
    assert.deepEqual(size('apple-touch-icon.png'), [180, 180]);
    assert.deepEqual(size('favicon-32.png'), [32, 32]);
    for (const { path } of PAGES) for (const file of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png']) assert.ok(page(path).includes(`href="/${file}"`));
  });
});
