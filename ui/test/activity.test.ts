import { fireEvent } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getJson, post } from '../src/api/http';

describe('what the browser tells Filby UI of how long the user has been idle', () => {
  let sent: (string | null)[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    sent = [];
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      sent.push(new Headers(init.headers).get('X-Filby-UI-Idle'));
      return new Response('{}');
    });
    fireEvent.click(document.body);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('grows with every request that a page makes by itself', async () => {
    await getJson('/servers/staging/changes');
    vi.advanceTimersByTime(60_500);
    await getJson('/servers/staging/changes');
    vi.advanceTimersByTime(540_000);
    await post('/drivers/example/sign-in/continue', {});
    expect(sent).toEqual(['0', '60', '600']);
  });

  it('starts again when the user clicks, presses a key or touches the page', async () => {
    for (const use of [() => fireEvent.click(document.body), () => fireEvent.keyDown(document.body, { key: 'Tab' }), () => fireEvent.pointerDown(document.body)]) {
      vi.advanceTimersByTime(300_000);
      await getJson('/servers/staging/changes');
      use();
      await post('/servers/staging/propose-release', {});
    }
    expect(sent).toEqual(['300', '0', '300', '0', '300', '0']);
  });
});
