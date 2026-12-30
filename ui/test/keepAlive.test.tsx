import path from 'node:path';
import { createFilbyDriver } from '@filby/in-memory-driver';
import { fireEvent, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUi } from '../lib/index.js';
import { getUser } from '../src/api/drivers';
import { useKeepAlive } from '../src/keepAlive';
import { browse, emptyFilby } from './browser';

const DIST = path.resolve(import.meta.dirname, 'fixtures/dist');
const PACKAGE = '@filby/in-memory-driver';
const DRIVER = 'filby-in-memory-driver';
const USER_ROUTE = `/drivers/${DRIVER}/user`;
const MINUTE = 60_000;
const SETTINGS = { users: [{ userName: 'ada', name: 'Ada Okafor', password: 'ada' }], access: { nobody: {}, users: { ada: { 'parks-development': ['READ_DRAFTS'] } } }, seed: { changes: [], drafts: [], releases: [] } };

type Ui = ReturnType<typeof createUi>;

function Typing({ interval }: { interval: number | undefined }) {
  useKeepAlive(DRIVER, interval);
  return <textarea aria-label="Cell" />;
}

describe('keeping a session alive from a page that makes no requests', () => {
  let ui: Ui;
  let asked: () => number;

  const sitDown = async (idleTimeout: string) => {
    ui = createUi({ dist: DIST, spaces: [{ name: 'Parks', source: { driver: PACKAGE }, drafts: { migrations: 'migrations' }, environments: [{ name: 'Development', filby: emptyFilby() }] }], drafting: { timezone: 'UTC' }, drivers: { [PACKAGE]: { factory: createFilbyDriver, options: SETTINGS } }, sessions: { idleTimeout } });
    const { sent } = browse(ui);
    asked = () => sent.filter(({ method, path }) => method === 'GET' && path === USER_ROUTE).length;
    await fetch(`/drivers/${DRIVER}/sign-in`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: 'ada', password: 'ada' }) });
    const { drafting } = await (await fetch('/config.json')).json();
    render(<Typing interval={drafting.keepAlive} />);
    sent.length = 0;
  };

  const signedIn = async () => {
    const before = asked();
    const user = await getUser(DRIVER);
    expect(asked()).toBe(before + 1);
    return user !== null;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    fireEvent.keyDown(document.body, { key: 'a' });
  });

  afterEach(async () => {
    await ui.close();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps a user who types signed in for longer than the idle timeout', async () => {
    await sitDown('10m');
    for (let minute = 0; minute < 90; minute++) {
      fireEvent.keyDown(document.body, { key: 'a' });
      await vi.advanceTimersByTimeAsync(MINUTE);
    }
    expect(await signedIn()).toBe(true);
  });

  it('asks once for each tenth of the idle timeout in which the user did something', async () => {
    await sitDown('10m');
    for (let minute = 0; minute < 30; minute++) {
      fireEvent.keyDown(document.body, { key: 'a' });
      await vi.advanceTimersByTimeAsync(MINUTE);
    }
    expect(asked()).toBe(30);
  });

  it('asks once after the last key and then no more, and lets the session end', async () => {
    await sitDown('10m');
    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1000);
    expect(asked()).toBe(1);
    expect(await signedIn()).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await signedIn()).toBe(false);
  });

  it('ends the session the idle timeout after the last key, and not after the page last asked', async () => {
    await sitDown('10m');
    await vi.advanceTimersByTimeAsync(4.5 * MINUTE);
    fireEvent.keyDown(document.body, { key: 'a' });
    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1000);
    expect(asked()).toBe(2);
    expect(await signedIn()).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await signedIn()).toBe(false);
  });

  it('stops asking when the page is left', async () => {
    await sitDown('10m');
    const { unmount } = render(<Typing interval={MINUTE} />);
    unmount();
    document.body.innerHTML = '';
    fireEvent.keyDown(document.body, { key: 'a' });
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(asked()).toBe(1);
  });

  it('asks nothing when the browser was told no interval', async () => {
    await sitDown('10m');
    render(<Typing interval={undefined} />);
    fireEvent.keyDown(document.body, { key: 'a' });
    await vi.advanceTimersByTimeAsync(59_000);
    expect(asked()).toBe(0);
  });
});
