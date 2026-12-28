import { fireEvent, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { delivery, hook, hookStatus, pending } from './fixtures';
import { type Setup, applied, change, menu, migration, open, released, requests } from './pipeline';

const BLUE = ['marker blue', 'Something to act on'];
const AMBER = ['marker amber', 'A release is partially deployed'];
const RED = ['marker red', 'A hook needs attention'];
const SILENT = ['marker silent', 'Releases could not be read, and Filby UI is trying again'];
const FAILED = ['marker failed', 'Releases cannot be read'];
const NONE = [undefined, undefined];

const DEPLOYED = released(15, '2026-11-24T10:30:00.000Z', '2026-11-25T10:30:00.000Z');
const PARTIAL = released(16, '2026-12-05T11:20:00.000Z', '2026-12-11T08:10:00.000Z', { migrations: [migration(16), migration(20)] });
const OFFERED = change(17, '2026-12-08T16:40:00.000Z');
const FAILING = hookStatus(hook(), [delivery({ pending: [pending({ attempts: 3, lastAttempted: '2026-12-11T09:59:00.000Z' })] })]);

const OFFER: Setup = { changes: [DEPLOYED, OFFERED], applied: { development: applied(15, 16, 17, 20), staging: applied(15) }, url: '/parks-staging/projections' };
const PART: Setup = { changes: [DEPLOYED, PARTIAL, OFFERED], applied: { development: applied(15, 16, 17, 20), staging: applied(15, 16) }, url: '/parks-staging/projections' };

function icon(server: string) {
  const button = menu().getByRole('button', { name: new RegExp(`^${server}`) });
  return [button.querySelector('.icon .marker')?.className, button.querySelector('.sr-only')?.textContent ?? undefined];
}

function count(sent: { path: string }[], server: string, route: string) {
  return requests(sent, server).filter((path) => path.startsWith(route)).length;
}

async function asked(sent: { path: string }[], server: string, route: string, from = 0) {
  const found = () => requests(sent.slice(from), server).some((path) => path.startsWith(route));
  for (let tries = 0; tries < 200 && !found(); tries++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(found()).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 20));
}

async function minute(sent: { path: string }[], server: string, route: string) {
  const { length } = sent;
  await vi.advanceTimersByTimeAsync(60000);
  await asked(sent, server, route, length);
}

function setVisibility(state: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('Reading for the markers in the menu', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z'), toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'visibilityState');
  });

  describe('a read that fails', () => {
    it('shows an amber triangle while the server does not answer, in place of its marker, a red one once it has not answered for the retry timeout, and the marker it should have once it answers', async () => {
      const { sent, staging } = await open({ ...PART, user: 'ada' });
      await waitFor(() => expect(icon('Staging')).toEqual(AMBER));
      staging.down = 503;
      await minute(sent, 'parks-staging', 'admin/migrations');
      await waitFor(() => expect(icon('Staging')).toEqual(SILENT));
      await minute(sent, 'parks-staging', 'admin/migrations');
      await waitFor(() => expect(icon('Staging')).toEqual(FAILED));
      staging.down = undefined;
      staging.applied = applied(15, 16, 20);
      await minute(sent, 'parks-staging', 'admin/migrations');
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
    });

    it('shows an amber triangle, and not the blue marker, while the server does not answer', async () => {
      const { sent, staging } = await open({ ...OFFER, user: 'ada' });
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      staging.down = 503;
      await minute(sent, 'parks-staging', 'admin/migrations');
      await waitFor(() => expect(icon('Staging')).toEqual(SILENT));
      staging.down = undefined;
      await minute(sent, 'parks-staging', 'admin/migrations');
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
    });

    it('keeps the blue marker while the driver fails to say what is waiting', async () => {
      const broken = { on: false };
      const alter: Setup['alter'] = (driver) => {
        const waiting = driver.waiting.bind(driver);
        driver.waiting = async (request) => {
          if (broken.on) throw new Error('The repository is not answering');
          return waiting(request);
        };
      };
      const { sent, driver, acting } = await open({ ...OFFER, user: 'ada', alter });
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      broken.on = true;
      await minute(sent, 'parks-staging', 'waiting');
      expect(icon('Staging')).toEqual(BLUE);
      broken.on = false;
      await driver.proposeRelease({ session: await acting('ada'), server: 'parks-staging', upTo: 'change-17' });
      await minute(sent, 'parks-staging', 'waiting');
      await waitFor(() => expect(icon('Staging')).toEqual(NONE));
    });
  });

  describe('a browser tab that is hidden', () => {
    it('reads when the tab is shown, though refreshing is turned off', async () => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      const { sent } = await open({ ...OFFER, user: 'ada', options: { refreshInterval: '0s' } });
      await asked(sent, 'parks-staging', 'admin/status');
      expect([count(sent, 'parks-staging', 'waiting'), count(sent, 'parks-staging', 'changes')]).toEqual([0, 0]);
      setVisibility('visible');
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      setVisibility('hidden');
      setVisibility('visible');
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect([count(sent, 'parks-staging', 'waiting'), count(sent, 'parks-staging', 'changes')]).toEqual([1, 1]);
    });

    it('reads when the tab is shown again, if a reading fell due while it was hidden', async () => {
      const { sent } = await open({ ...OFFER, user: 'ada' });
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(60000);
      expect(count(sent, 'parks-staging', 'waiting')).toBe(1);
      const { length } = sent;
      setVisibility('visible');
      await asked(sent, 'parks-staging', 'waiting', length);
      expect(count(sent, 'parks-staging', 'waiting')).toBe(2);
    });
  });

  describe('hook status', () => {
    it('is read again every 60 seconds, and the last one read is kept while a read fails', async () => {
      const { sent, staging } = await open(OFFER);
      await asked(sent, 'parks-staging', 'admin/status');
      expect(icon('Staging')).toEqual(NONE);
      staging.hooks = [FAILING];
      await vi.advanceTimersByTimeAsync(59000);
      expect(count(sent, 'parks-staging', 'admin/status')).toBe(1);
      await minute(sent, 'parks-staging', 'admin/status');
      await waitFor(() => expect(icon('Staging')).toEqual(RED));
      staging.statusDown = 503;
      await minute(sent, 'parks-staging', 'admin/status');
      expect(icon('Staging')).toEqual(RED);
      staging.statusDown = undefined;
      staging.hooks = [];
      await minute(sent, 'parks-staging', 'admin/status');
      await waitFor(() => expect(icon('Staging')).toEqual(NONE));
    });

    it('counts down to the next read in the Refresh button of the Hooks page, and starts again when Refresh is pressed', async () => {
      const { sent } = await open({ ...OFFER, url: '/parks-staging/hooks' });
      await asked(sent, 'parks-staging', 'admin/status');
      const button = () => screen.getByRole('button', { name: /^Refresh/ }).textContent;
      await waitFor(() => expect(button()).toBe('Refresh60s'));
      await vi.advanceTimersByTimeAsync(25000);
      expect(button()).toBe('Refresh35s');
      const { length } = sent;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await asked(sent, 'parks-staging', 'admin/status', length);
      await waitFor(() => expect(button()).toBe('Refresh60s'));
    });

    it('gives the Refresh button an error state, with no words, when a read fails, and clears it when a read succeeds', async () => {
      const { sent, staging } = await open({ ...OFFER, url: '/parks-staging/hooks' });
      await asked(sent, 'parks-staging', 'admin/status');
      const button = () => screen.getByRole('button', { name: /^Refresh/ });
      const press = async () => {
        const { length } = sent;
        fireEvent.click(button());
        await asked(sent, 'parks-staging', 'admin/status', length);
      };
      await waitFor(() => expect(button().textContent).toBe('Refresh60s'));
      expect([button().className, button().querySelector('.lucide-circle-alert')]).toEqual(['btn btn-sm refresh', null]);
      staging.statusDown = 503;
      await press();
      await waitFor(() => expect(button().className).toBe('btn btn-sm refresh failed'));
      expect(button().querySelector('.lucide-circle-alert')?.getAttribute('aria-hidden')).toBe('true');
      expect(button().textContent).toMatch(/^Refresh\d+s$/);
      expect(screen.queryByRole('alert')).toBeNull();
      staging.statusDown = undefined;
      await press();
      await waitFor(() => expect(button().className).toBe('btn btn-sm refresh'));
      expect(button().querySelector('.lucide-circle-alert')).toBeNull();
    });

    it('gives the Refresh button the same error state when the read it makes by itself fails', async () => {
      const { sent, staging } = await open({ ...OFFER, url: '/parks-staging/hooks' });
      await asked(sent, 'parks-staging', 'admin/status');
      const button = () => screen.getByRole('button', { name: /^Refresh/ });
      staging.statusDown = 503;
      await minute(sent, 'parks-staging', 'admin/status');
      await waitFor(() => expect(button().className).toBe('btn btn-sm refresh failed'));
      staging.statusDown = undefined;
      await minute(sent, 'parks-staging', 'admin/status');
      await waitFor(() => expect(button().className).toBe('btn btn-sm refresh'));
    });

    it('is not read while the browser tab is hidden, and is read when the tab is shown again', async () => {
      const { sent, staging } = await open(OFFER);
      await asked(sent, 'parks-staging', 'admin/status');
      setVisibility('hidden');
      staging.hooks = [FAILING];
      await vi.advanceTimersByTimeAsync(120000);
      expect(count(sent, 'parks-staging', 'admin/status')).toBe(1);
      setVisibility('visible');
      await waitFor(() => expect(icon('Staging')).toEqual(RED));
    });

    it('is not read again by itself when the hooks option turns refreshing off, and the Refresh button has no countdown', async () => {
      const { sent } = await open({ ...OFFER, url: '/parks-staging/hooks', hookOptions: { refreshInterval: '0s' } });
      await asked(sent, 'parks-staging', 'admin/status');
      await vi.advanceTimersByTimeAsync(180000);
      expect(count(sent, 'parks-staging', 'admin/status')).toBe(1);
      expect(screen.getByRole('button', { name: 'Refresh' }).textContent).toBe('Refresh');
    });

    it('is read as often as the hooks option says, whatever the releases option says', async () => {
      const { sent } = await open({ ...OFFER, options: { refreshInterval: '0s' }, hookOptions: { refreshInterval: '20s' } });
      await asked(sent, 'parks-staging', 'admin/status');
      const { length } = sent;
      await vi.advanceTimersByTimeAsync(20000);
      await asked(sent, 'parks-staging', 'admin/status', length);
      expect(count(sent, 'parks-staging', 'admin/status')).toBe(2);
    });
  });

  describe('the lists of a server', () => {
    const LISTS = ['admin/projections', 'admin/entities', 'admin/enums', 'admin/hooks'];
    const reads = (sent: { path: string }[]) => LISTS.map((route) => count(sent, 'parks-staging', route));

    it('are read again, on the page that is open, when the read for the marker finds that the server has applied other migrations', async () => {
      const { sent, staging } = await open(OFFER);
      await asked(sent, 'parks-staging', 'admin/migrations');
      await asked(sent, 'parks-staging', 'admin/hooks');
      await minute(sent, 'parks-staging', 'admin/migrations');
      expect(reads(sent)).toEqual([1, 1, 1, 1]);
      staging.applied = applied(15, 17);
      await minute(sent, 'parks-staging', 'admin/migrations');
      await waitFor(() => expect(reads(sent)).toEqual([2, 2, 2, 2]));
      expect(location.pathname).toBe('/parks-staging/projections');
      await minute(sent, 'parks-staging', 'admin/migrations');
      expect(reads(sent)).toEqual([2, 2, 2, 2]);
    });

    it('are not read again while the read of the applied migrations fails', async () => {
      const { sent, staging } = await open(OFFER);
      await asked(sent, 'parks-staging', 'admin/migrations');
      await asked(sent, 'parks-staging', 'admin/hooks');
      staging.down = 503;
      await minute(sent, 'parks-staging', 'admin/migrations');
      staging.down = undefined;
      await minute(sent, 'parks-staging', 'admin/migrations');
      expect(reads(sent)).toEqual([1, 1, 1, 1]);
    });

    it('are read again when the Releases page of the server finds that it has applied other migrations', async () => {
      const { sent, staging } = await open({ ...OFFER, url: '/parks-staging/releases' });
      await asked(sent, 'parks-staging', 'admin/migrations');
      await asked(sent, 'parks-staging', 'admin/hooks');
      expect(reads(sent)).toEqual([1, 1, 1, 1]);
      staging.applied = applied(15, 17);
      const { length } = sent;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await asked(sent, 'parks-staging', 'admin/migrations', length);
      await waitFor(() => expect(reads(sent)).toEqual([2, 2, 2, 2]));
    });
  });
});
