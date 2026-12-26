import { afterEach, describe, expect, it, vi } from 'vitest';

import { readPackageVersions } from '../src/packageVersions';

describe('readPackageVersions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function answering(answer: (url: string, signal: AbortSignal | undefined) => Promise<Response>) {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => {
      asked.push(String(input));
      return answer(String(input), init?.signal ?? undefined);
    });
    return asked;
  }

  const items = (found: Record<string, string | null>) => new Response(JSON.stringify({ ok: true, value: { items: Object.entries(found).map(([id, version]) => ({ id, version })) } }));

  const named = (url: string) => new URL(url, 'http://ui.test').searchParams.getAll('change');

  it('gives the version of each change it asks for, with one request for each change', async () => {
    const asked = answering(async (url) => items(Object.fromEntries(named(url).map((id) => [id, `1.0.${id}`]))));
    expect([...(await readPackageVersions('staging', ['1', '2', '3', '2'], new Map(), 1000))]).toEqual([
      ['1', '1.0.1'],
      ['2', '1.0.2'],
      ['3', '1.0.3'],
    ]);
    expect(asked.map((url) => url.split('?')[1])).toEqual(['change=1', 'change=2', 'change=3']);
  });

  it('asks only for the changes it holds no version for, and keeps the versions it holds', async () => {
    const asked = answering(async (url) => items({ [named(url)[0] as string]: named(url)[0] === '2' ? '1.0.2' : null }));
    const held = new Map<string, string | null>([
      ['1', '1.0.1'],
      ['2', null],
    ]);
    expect([...(await readPackageVersions('staging', ['1', '2', '3'], held, 1000))]).toEqual([
      ['1', '1.0.1'],
      ['2', '1.0.2'],
      ['3', null],
    ]);
    expect(asked.map((url) => url.split('?')[1])).toEqual(['change=2', 'change=3']);
  });

  it('has no more than 4 requests waiting at once', async () => {
    let [waiting, most] = [0, 0];
    answering(async (url) => {
      most = Math.max(most, ++waiting);
      await new Promise((resolve) => setTimeout(resolve, 5));
      waiting--;
      return items({ [named(url)[0] as string]: '1.0.0' });
    });
    const changes = Array.from({ length: 11 }, (_, index) => String(index));
    expect((await readPackageVersions('staging', changes, new Map(), 1000)).size).toBe(11);
    expect(most).toBe(4);
  });

  it('gives no version for a change that is not answered in time, and still gives every other', async () => {
    answering((url, signal) => {
      if (named(url)[0] !== '2') return Promise.resolve(items({ [named(url)[0] as string]: `1.0.${named(url)[0]}` }));
      return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
    });
    expect([...(await readPackageVersions('staging', ['1', '2', '3', '4', '5', '6'], new Map(), 20))]).toEqual([
      ['1', '1.0.1'],
      ['2', null],
      ['3', '1.0.3'],
      ['4', '1.0.4'],
      ['5', '1.0.5'],
      ['6', '1.0.6'],
    ]);
  });

  it('says what it read for each change as the answer arrives, before the slower ones are answered', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    answering(async (url) => {
      if (named(url)[0] === '1') await gate;
      return items({ [named(url)[0] as string]: `1.0.${named(url)[0]}` });
    });
    const found: [string, string | null][] = [];
    const reading = readPackageVersions('staging', ['1', '2', '3'], new Map(), 1000, (id, version) => found.push([id, version]));
    await vi.waitFor(() => expect(found).toEqual([['2', '1.0.2'], ['3', '1.0.3']]));
    release();
    await reading;
    expect(found.at(-1)).toEqual(['1', '1.0.1']);
  });
});
