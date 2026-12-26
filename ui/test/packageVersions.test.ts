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

  it('gives the version of each change it asks for, in blocks of the size given', async () => {
    const asked = answering(async (url) => items(Object.fromEntries(new URL(url, 'http://ui.test').searchParams.getAll('change').map((id) => [id, `1.0.${id}`]))));
    expect([...(await readPackageVersions('staging', ['1', '2', '3'], new Map(), 2, 1000))]).toEqual([
      ['1', '1.0.1'],
      ['2', '1.0.2'],
      ['3', '1.0.3'],
    ]);
    expect(asked.map((url) => url.split('?')[1])).toEqual(['change=1&change=2', 'change=3']);
  });

  it('asks only for the changes it holds no version for, and keeps the versions it holds', async () => {
    const asked = answering(async () => items({ 2: '1.0.2', 3: null }));
    const held = new Map<string, string | null>([
      ['1', '1.0.1'],
      ['2', null],
    ]);
    expect([...(await readPackageVersions('staging', ['1', '2', '3'], held, 10, 1000))]).toEqual([
      ['1', '1.0.1'],
      ['2', '1.0.2'],
      ['3', null],
    ]);
    expect(asked.map((url) => url.split('?')[1])).toEqual(['change=2&change=3']);
  });

  it('gives no version for the changes of a request that is not answered in time, and still gives the others', async () => {
    answering((url, signal) => {
      if (!url.includes('change=1')) return Promise.resolve(items({ 3: '1.0.3' }));
      return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
    });
    expect([...(await readPackageVersions('staging', ['1', '2', '3'], new Map(), 2, 20))]).toEqual([
      ['1', null],
      ['2', null],
      ['3', '1.0.3'],
    ]);
  });
});
