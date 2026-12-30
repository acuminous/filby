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
// To record the responses again, run the example and its UI (npm run example:holiday-park and npm run example:ui), then:
// FILBY_UI_RECORD=http://localhost:4000 npm test --workspace ui -- holidayParkTour
const CONFIG = path.resolve(import.meta.dirname, '../../examples/holiday-park/filby-ui.json');
const RECORDING = path.resolve(import.meta.dirname, 'fixtures/holiday-park.json');
const KEPT = ['content-type', 'x-total-count', 'link'];

const [space] = JSON.parse(readFileSync(CONFIG, 'utf8')).spaces as [{ name: string; environments: [{ name: string; tour: Tour }] }];
const [{ name: environment, tour }] = space.environments;
const source = process.env.FILBY_UI_RECORD;
const recorded: Record<string, Recorded> = source ? {} : JSON.parse(readFileSync(RECORDING, 'utf8'));

describe('The holiday park tour', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const url = new URL(String(input), 'http://localhost');
      const key = `${url.pathname}${url.search}`;
      if (url.pathname === '/config.json') return respond({ status: 200, headers: {}, body: { servers: [{ id: 'example', name: `${space.name} (${environment})`, space: space.name, environment, tour }] } });
      if (source && !recorded[key]) recorded[key] = await record(`${source}${key}`);
      return respond(recorded[key] ?? { status: 404, headers: {}, body: { error: `No recorded response for ${key}` } });
    });
  });

  afterAll(() => {
    if (!source) return;
    const sorted = Object.fromEntries(Object.keys(recorded).sort().map((key) => [key, recorded[key]]));
    writeFileSync(RECORDING, `${JSON.stringify(sorted, null, 2)}\n`);
  });

  it.each(tour.steps.map((step, index) => ({ ...step, number: index + 1 })).filter(({ path }) => path !== '/releases'))('step $number, $title, has its target on the page', async ({ path, target }) => {
    renderAt(`/example${path}`);
    await waitFor(() => expect(document.querySelector(target as string), `${target} at ${path}`).toBeTruthy());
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
        resolve({ status: response.statusCode ?? 0, headers, body: JSON.parse(Buffer.concat(chunks).toString()) });
      });
    }).on('error', reject);
  });
}

function respond({ status, headers, body }: Recorded) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}
