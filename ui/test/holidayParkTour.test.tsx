import { readFileSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import path from 'node:path';

import { waitFor } from '@testing-library/preact';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Tour } from '../src/types';
import { renderAt } from './render';

type Recorded = { status: number; headers: Record<string, string>; body: unknown };

// The holiday park example supplies a tour of its own data. These tests open the page of every step against responses recorded from the example, so a step whose target has left the screen fails here.
// The steps on the Releases page are left out, because that page is drawn from the example's driver and not from the service.
// To record the responses again: npm run record:tour --workspace ui
const CONFIG = path.resolve(import.meta.dirname, '../../examples/holiday-park/filby-ui.json');
const RECORDING = path.resolve(import.meta.dirname, 'fixtures/holiday-park.json');
const SERVER = '/servers/example';
const OPENAPI = [`${SERVER}/admin/openapi.json`, `${SERVER}/api/openapi.json`];
const KEPT = ['content-type', 'x-total-count', 'link'];
const RECORDED_AT = '2027-01-01T00:00:00.000Z';
const STEADY: Record<string, string> = { lastModified: RECORDED_AT, lastDelivered: RECORDED_AT, lastSuccessfulPollAt: RECORDED_AT, entityTag: '00000000000000000000' };

const [space] = JSON.parse(readFileSync(CONFIG, 'utf8')).spaces as [{ name: string; environments: [{ name: string; tour: Tour }] }];
const [{ name: environment, tour }] = space.environments;
const source = process.env.FILBY_UI_RECORD;
const recorded: Record<string, Recorded> = source ? {} : JSON.parse(readFileSync(RECORDING, 'utf8'));
const unanswered: string[] = [];
let pending = 0;

describe('The holiday park tour', () => {
  beforeEach(() => {
    unanswered.length = 0;
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const url = new URL(String(input), 'http://localhost');
      const key = `${url.pathname}${url.search}`;
      if (url.pathname === '/config.json') return respond({ status: 200, headers: {}, body: { servers: [{ id: 'example', name: `${space.name} (${environment})`, space: space.name, environment, tour }] } });
      if (OPENAPI.includes(key)) return respond({ status: 200, headers: {}, body: { paths: {} } });
      pending++;
      try {
        const answer = recorded[key] ?? (source ? await record(`${source}${key.slice(SERVER.length)}`) : { status: 404, headers: {}, body: { error: `No recorded response for ${key}` } });
        if (answer.status === 200) recorded[key] = answer;
        else unanswered.push(key);
        return respond(answer);
      } finally {
        pending--;
      }
    });
  });

  afterAll(() => {
    if (!source) return;
    const sorted = Object.fromEntries(Object.keys(recorded).sort().map((key) => [key, recorded[key]]));
    writeFileSync(RECORDING, `${JSON.stringify(sorted, null, 2)}\n`);
  });

  it.each(tour.steps.map((step, index) => ({ ...step, number: index + 1 })).filter(({ path }) => path !== '/releases'))('step $number, $title, has its target on the page', async ({ path, target }) => {
    renderAt(`/example${path}`);
    await waitFor(() => {
      expect(unanswered, 'requests without a recorded response').toEqual([]);
      expect(document.querySelector(target as string), `${target} at ${path}`).toBeTruthy();
    });
    await waitFor(() => expect(pending).toBe(0));
    expect(unanswered, 'requests without a recorded response').toEqual([]);
  });

  it('points every step at something', () => {
    expect(tour.steps.filter(({ target, signIn }) => !target && signIn === undefined)).toEqual([]);
  });
});

// happy-dom's fetch refuses a request to another origin, so the recording is made with Node's own client.
function record(url: string): Promise<Recorded> {
  return new Promise((resolve, reject) => {
    get(url, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const headers = Object.fromEntries(KEPT.flatMap((header) => (response.headers[header] ? [[header, String(response.headers[header])]] : [])));
        resolve({ status: response.statusCode ?? 0, headers, body: JSON.parse(Buffer.concat(chunks).toString(), (key, value) => (typeof value === 'string' ? (STEADY[key] ?? value) : value)) });
      });
    }).on('error', reject);
  });
}

function respond({ status, headers, body }: Recorded) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}
