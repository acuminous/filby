import path from 'node:path';
import { interfaceVersion } from '@filby/driver-interface';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createUi } from '../lib/index.js';
import { browse, emptyFilby } from './browser';
import { mountUnder, serverRoutes, stubApi, stubClipboard } from './fixtures';
import { renderAt } from './render';
import { ADA, AUTHORIZE_LINK, CODE, DEVICE_LINK, type Method, PASSWORD, REJECTION, type StubDriver, stubDriver } from './stubDriver';

const DIST = path.resolve(import.meta.dirname, 'fixtures/dist');
const SIGN_IN = 'Sign in to Example Repository';
const PENDING = 'filby-ui:sign-in::example-repository';

function open(method: Method = 'PASSWORD', url = '/parks-production/entities', basePath = '', expiresAt?: string) {
  const driver = stubDriver(interfaceVersion, method, 'Example Repository', expiresAt);
  const source = { driver: '@example/repository' };
  const spaces = [{ name: 'Parks', source, environments: [{ name: 'Staging', filby: emptyFilby() }, { name: 'Production', filby: emptyFilby() }] }];
  const browser = browse(createUi({ dist: DIST, basePath, spaces, drivers: { '@example/repository': driver } }));
  renderAt(url);
  return { driver, ...browser };
}

function banner() {
  return within(screen.getByRole('region', { name: 'Sign in' }));
}

function menu() {
  return within(screen.getByRole('complementary'));
}

function type(label: string, value: string) {
  fireEvent.input(banner().getByLabelText(label), { target: { value } });
}

async function signInWith(password: string) {
  fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
  type('User name', ADA.id);
  type('Password', password);
  fireEvent.click(banner().getByRole('button', { name: 'Sign in' }));
}

function calls(driver: StubDriver, operation: string) {
  return driver.calls.filter((call) => call.operation === operation).map(({ request }) => request);
}

describe('Signing in', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('the banner', () => {
    it('is on every page while a driver is configured and nobody is signed in, and names the system', async () => {
      open('PASSWORD', '/parks-production/entities');
      expect(await screen.findByRole('button', { name: SIGN_IN })).toBeTruthy();
      fireEvent.click(menu().getByRole('button', { name: 'Staging' }));
      fireEvent.click(await within(await menu().findByRole('list', { name: 'Staging' })).findByRole('link', { name: /Hooks/ }));
      await waitFor(() => expect(location.pathname).toBe('/parks-staging/hooks'));
      expect(banner().getByRole('button', { name: SIGN_IN })).toBeTruthy();
      expect(menu().queryByText(ADA.name)).toBeNull();
    });

    describe('closed by a visitor', () => {
      const close = async () => fireEvent.click(within(await screen.findByRole('region', { name: 'Sign in' })).getByRole('button', { name: 'Close' }));
      const go = async (environment: string, link: RegExp, path: string) => {
        if (!menu().queryByRole('list', { name: environment })) fireEvent.click(menu().getByRole('button', { name: new RegExp(`^${environment}`) }));
        fireEvent.click(await within(await menu().findByRole('list', { name: environment })).findByRole('link', { name: link }));
        await waitFor(() => expect(location.pathname).toBe(path));
      };
      const gone = () => waitFor(() => expect(screen.queryByRole('region', { name: 'Sign in' })).toBeNull());

      it('stays away on the next page, and the menu offers Sign in, which brings it back without starting a sign-in', async () => {
        const { driver } = open('PASSWORD', '/parks-production/entities');
        await screen.findByRole('button', { name: SIGN_IN });
        expect(menu().queryByRole('button', { name: 'Sign in' })).toBeNull();
        await close();
        await gone();
        await go('Production', /Hooks/, '/parks-production/hooks');
        expect(screen.queryByRole('region', { name: 'Sign in' })).toBeNull();
        fireEvent.click(menu().getByRole('button', { name: 'Sign in' }));
        expect(banner().getByRole('button', { name: SIGN_IN })).toBeTruthy();
        expect(banner().queryByLabelText('User name')).toBeNull();
        expect(menu().queryByRole('button', { name: 'Sign in' })).toBeNull();
        expect(calls(driver, 'signIn')).toEqual([]);
      });

      it('comes back on a Releases page, and can be closed there until the next Releases page is opened', async () => {
        open('PASSWORD', '/parks-production/entities');
        await close();
        await gone();
        await go('Production', /Releases/, '/parks-production/releases');
        expect(await screen.findByRole('button', { name: SIGN_IN })).toBeTruthy();
        await close();
        await gone();
        await go('Staging', /Releases/, '/parks-staging/releases');
        expect(await screen.findByRole('button', { name: SIGN_IN })).toBeTruthy();
      });

      it('is remembered nowhere in the browser, so that loading the page again shows it', async () => {
        open('PASSWORD', '/parks-production/entities');
        await close();
        await gone();
        expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, '']);
      });

      it('ends a sign-in that had been started', async () => {
        open('PASSWORD', '/parks-production/entities');
        fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
        type('User name', ADA.id);
        await close();
        await gone();
        fireEvent.click(menu().getByRole('button', { name: 'Sign in' }));
        expect(banner().getByRole('button', { name: SIGN_IN })).toBeTruthy();
        expect(banner().queryByLabelText('User name')).toBeNull();
      });

      it('comes back when a user who had closed it signs out', async () => {
        open('PASSWORD', '/parks-production/entities');
        await close();
        await gone();
        fireEvent.click(menu().getByRole('button', { name: 'Sign in' }));
        await signInWith(PASSWORD);
        fireEvent.click(await menu().findByRole('button', { name: 'Sign out' }));
        expect(await screen.findByRole('button', { name: SIGN_IN })).toBeTruthy();
        expect(menu().queryByRole('button', { name: 'Sign in' })).toBeNull();
      });
    });

    it('is absent, and nothing is asked of a driver, when no server has a source', async () => {
      const requests = stubApi({ ...serverRoutes('production'), ...serverRoutes('staging') });
      renderAt('/production/entities');
      await menu().findByRole('link', { name: /Hooks/ });
      expect(screen.queryByRole('region', { name: 'Sign in' })).toBeNull();
      expect(menu().queryByRole('button', { name: 'Sign out' })).toBeNull();
      expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/drivers/') || pathname.endsWith('/access'))).toEqual([]);
    });

    it('is absent when the user is already signed in, and the menu says who that is', async () => {
      const driver = stubDriver(interfaceVersion);
      const browser = browse(createUi({ dist: DIST, spaces: [{ name: 'Parks', source: { driver: '@example/repository' }, environments: [{ name: 'Production', filby: emptyFilby() }] }], drivers: { '@example/repository': driver } }));
      await fetch('/drivers/example-repository/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: ADA.id, password: PASSWORD }) });
      expect([...browser.cookies.keys()]).toEqual(['filby-ui-session-example-repository']);
      renderAt('/parks-production/entities');
      expect(await menu().findByText(ADA.name)).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'Sign in' })).toBeNull();
    });

    it('prompts for each driver that has nobody signed in', async () => {
      const first = stubDriver(interfaceVersion);
      const second = stubDriver(interfaceVersion, 'PASSWORD', 'Other Repository');
      const spaces = [
        { name: 'Parks', source: { driver: '@example/repository' }, environments: [{ name: 'Production', filby: emptyFilby() }] },
        { name: 'Offers', source: { driver: 'other-driver' }, environments: [{ name: 'Preview', filby: emptyFilby() }] },
      ];
      browse(createUi({ dist: DIST, spaces, drivers: { '@example/repository': first, 'other-driver': second } }));
      renderAt('/parks-production/entities');
      expect(await screen.findByRole('button', { name: 'Sign in to Other Repository' })).toBeTruthy();
      await signInWith(PASSWORD);
      const account = within(await menu().findByRole('group', { name: 'Signed in' }));
      expect(screen.queryByRole('button', { name: SIGN_IN })).toBeNull();
      expect(banner().getByRole('button', { name: 'Sign in to Other Repository' })).toBeTruthy();
      expect(account.getByText(ADA.name)).toBeTruthy();

      fireEvent.click(banner().getByRole('button', { name: 'Sign in to Other Repository' }));
      type('User name', ADA.id);
      type('Password', PASSWORD);
      fireEvent.click(banner().getByRole('button', { name: 'Sign in' }));
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Sign in' })).toBeNull());
      expect(within(menu().getByRole('group', { name: 'Signed in, Example Repository' })).getByText('Example Repository')).toBeTruthy();
      expect(within(menu().getByRole('group', { name: 'Signed in, Other Repository' })).getByText('Other Repository')).toBeTruthy();
    });

    it('reports a driver that fails in place of its prompt', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const failing = { ...stubDriver(interfaceVersion), capabilities: () => Promise.reject(new Error('unreachable')) };
      browse(createUi({ dist: DIST, spaces: [{ name: 'Parks', source: { driver: '@example/repository' }, environments: [{ name: 'Production', filby: emptyFilby() }] }], drivers: { '@example/repository': failing } }));
      renderAt('/parks-production/entities');
      expect((await screen.findByRole('alert')).textContent).toBe("The driver '@example/repository' failed");
      expect(banner().getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Close']);
    });
  });

  describe('a driver that failed as the page loaded', () => {
    const CAPABILITIES = '/drivers/example-repository/capabilities';

    async function go(environment: string, link: RegExp, path: string) {
      if (!menu().queryByRole('list', { name: environment })) fireEvent.click(menu().getByRole('button', { name: new RegExp(`^${environment}`) }));
      fireEvent.click(await within(await menu().findByRole('list', { name: environment })).findByRole('link', { name: link }));
      await waitFor(() => expect(location.pathname).toBe(path));
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    function failing() {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const state = { down: true };
      const made = stubDriver(interfaceVersion);
      const driver = { ...made, capabilities: async () => (state.down ? Promise.reject(new Error('unreachable')) : made.capabilities()) };
      const source = { driver: '@example/repository' };
      const spaces = [{ name: 'Parks', source, environments: [{ name: 'Staging', filby: emptyFilby() }, { name: 'Production', filby: emptyFilby() }] }];
      const { sent } = browse(createUi({ dist: DIST, spaces, drivers: { '@example/repository': driver } }));
      renderAt('/parks-production/entities');
      return { state, asked: () => sent.filter(({ path }) => path === CAPABILITIES).length };
    }

    it('is asked once more by each Releases page that is opened, and by nothing else', async () => {
      const { asked } = failing();
      expect((await screen.findByRole('alert')).textContent).toBe("The driver '@example/repository' failed");
      expect(asked()).toBe(1);
      await go('Production', /Hooks/, '/parks-production/hooks');
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(asked()).toBe(1);
      await go('Production', /Releases/, '/parks-production/releases');
      await waitFor(() => expect(asked()).toBe(2));
      await go('Staging', /Releases/, '/parks-staging/releases');
      await waitFor(() => expect(asked()).toBe(3));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(asked()).toBe(3);
      expect(banner().getByRole('alert').textContent).toBe("The driver '@example/repository' failed");
    });

    it('prompts for a sign-in once the driver answers a Releases page', async () => {
      const { state, asked } = failing();
      await screen.findByRole('alert');
      state.down = false;
      await go('Production', /Releases/, '/parks-production/releases');
      expect(await banner().findByRole('button', { name: SIGN_IN })).toBeTruthy();
      expect(banner().queryByRole('alert')).toBeNull();
      await go('Staging', /Releases/, '/parks-staging/releases');
      expect(asked()).toBe(2);
    });
  });

  describe('the links a driver gives', () => {
    const SCRIPT = 'javascript:alert(1)';

    function signedInAs(link: string) {
      const driver = { ...stubDriver(interfaceVersion), whoAmI: async () => ({ ok: true as const, value: { ...ADA, link } }) };
      browse(createUi({ dist: DIST, spaces: [{ name: 'Parks', source: { driver: '@example/repository' }, environments: [{ name: 'Production', filby: emptyFilby() }] }], drivers: { '@example/repository': driver } }));
      renderAt('/parks-production/entities');
    }

    function answering(method: Method, answer: unknown) {
      const driver = { ...stubDriver(interfaceVersion, method), signIn: async () => answer as never };
      browse(createUi({ dist: DIST, spaces: [{ name: 'Parks', source: { driver: '@example/repository' }, environments: [{ name: 'Production', filby: emptyFilby() }] }], drivers: { '@example/repository': driver } }));
      renderAt('/parks-production/entities');
    }

    it('opens the page of the signed-in user in a new tab', async () => {
      signedInAs('https://repository.example.com/ada');
      const link = await menu().findByRole('link', { name: ADA.name });
      expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')]).toEqual(['https://repository.example.com/ada', '_blank', 'noreferrer']);
    });

    it('names the signed-in user without a link when the link is not a web address', async () => {
      signedInAs(SCRIPT);
      expect(await menu().findByText(ADA.name)).toBeTruthy();
      expect(menu().queryByRole('link', { name: ADA.name })).toBeNull();
      expect(document.body.innerHTML).not.toContain('href="javascript');
    });

    it('shows where to enter a code as text when it is not a web address', async () => {
      answering('DEVICE', { ok: true, value: { status: 'AWAITING_CODE', attempt: 'attempt-1', code: CODE, link: SCRIPT, expiresAt: '2099-01-01T00:00:00.000Z', retryAfterSeconds: 60 } });
      fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
      const step = within(await banner().findByRole('group', { name: SIGN_IN }));
      expect(step.getByText(SCRIPT).tagName).toBe('SPAN');
      expect(step.queryByRole('link')).toBeNull();
    });

    it('offers no help link with a refusal whose link is not a web address', async () => {
      answering('DEVICE', { ok: false, refusal: { reason: 'OTHER', message: 'Sign-in is closed', link: SCRIPT } });
      fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
      expect((await banner().findByRole('alert')).textContent).toBe('Sign-in is closed');
      expect(banner().queryByRole('link')).toBeNull();
    });

    it('does not leave for a sign-in address that is not a web address, and says so', async () => {
      const assign = vi.spyOn(location, 'assign').mockImplementation(() => {});
      answering('REDIRECT', { ok: true, value: { status: 'AWAITING_RETURN', attempt: 'attempt-1', link: SCRIPT } });
      fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
      expect((await banner().findByRole('alert')).textContent).toBe('The sign-in address is not a web address');
      expect(assign).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(PENDING)).toBeNull();
    });
  });

  describe('with a password', () => {
    it('asks for a user name and a password, and shows who is signed in with a way to sign out', async () => {
      const { driver, posted, cookies } = open();
      await signInWith(PASSWORD);
      expect(await menu().findByText(ADA.name)).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'Sign in' })).toBeNull();
      expect(menu().getByRole('button', { name: 'Sign out' })).toBeTruthy();
      expect(posted()).toEqual([{ method: 'POST', path: '/drivers/example-repository/sign-in', body: { userName: ADA.id, password: PASSWORD } }]);
      expect(calls(driver, 'signIn')).toEqual([{ method: 'PASSWORD', userName: ADA.id, password: PASSWORD }]);
      expect([...cookies.keys()]).toEqual(['filby-ui-session-example-repository']);
      expect(document.cookie).toBe('');
      expect(document.body.innerHTML).not.toContain(PASSWORD);
    });

    it('shows why a sign-in was refused, with its link, and keeps the form open with the password cleared', async () => {
      const { cookies } = open();
      await signInWith('wrong horse');
      const alert = await banner().findByRole('alert');
      expect(alert.textContent).toBe(`${REJECTION.message}Help`);
      expect(within(alert).getByRole('link', { name: 'Help' }).getAttribute('href')).toBe(REJECTION.link);
      expect((banner().getByLabelText('Password') as HTMLInputElement).value).toBe('');
      expect((banner().getByLabelText('User name') as HTMLInputElement).value).toBe(ADA.id);
      expect(cookies.size).toBe(0);

      type('Password', PASSWORD);
      fireEvent.click(banner().getByRole('button', { name: 'Sign in' }));
      expect(await menu().findByText(ADA.name)).toBeTruthy();
    });

    it('closes the form on Cancel without asking the driver anything', async () => {
      const { posted } = open();
      fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
      type('Password', PASSWORD);
      fireEvent.click(banner().getByRole('button', { name: 'Cancel' }));
      expect(banner().queryByLabelText('Password')).toBeNull();
      expect(banner().getByRole('button', { name: SIGN_IN })).toBeTruthy();
      expect(posted()).toEqual([]);
    });

    it('signs out, and prompts again', async () => {
      const { driver, posted, cookies } = open();
      await signInWith(PASSWORD);
      fireEvent.click(await menu().findByRole('button', { name: 'Sign out' }));
      expect(await screen.findByRole('button', { name: SIGN_IN })).toBeTruthy();
      expect(menu().queryByText(ADA.name)).toBeNull();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/drivers/example-repository/sign-out', body: {} });
      expect(calls(driver, 'signOut')).toEqual([{ session: 'session 1;=' }]);
      expect(cookies.size).toBe(0);
    });

    it('says why a sign-out failed, keeps the user signed in, and signs out when it is tried again', async () => {
      open();
      await signInWith(PASSWORD);
      const real = fetch;
      vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => {
        if (!String(input).endsWith('/sign-out')) return real(input, init);
        vi.stubGlobal('fetch', real);
        return Promise.resolve(Response.json({ error: 'The repository is not answering' }, { status: 502 }));
      });
      fireEvent.click(await menu().findByRole('button', { name: 'Sign out' }));
      expect((await menu().findByRole('alert')).textContent).toBe('The repository is not answering');
      expect(menu().getByText(ADA.name)).toBeTruthy();
      expect(screen.queryByRole('region', { name: 'Sign in' })).toBeNull();

      fireEvent.click(menu().getByRole('button', { name: 'Sign out' }));
      expect(await screen.findByRole('button', { name: SIGN_IN })).toBeTruthy();
      expect(menu().queryByRole('alert')).toBeNull();
    });
  });

  describe('on another device', () => {
    const continued = { method: 'POST', path: '/drivers/example-repository/sign-in/continue', body: { attempt: 'attempt-1' } };

    async function start(expiresAt?: string) {
      const opened = open('DEVICE', '/parks-production/entities', '', expiresAt);
      const button = await screen.findByRole('button', { name: SIGN_IN });
      vi.useFakeTimers({ now: new Date('2026-07-01T01:00:00.000Z'), toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      fireEvent.click(button);
      await pass(0);
      return opened;
    }

    function pass(milliseconds: number) {
      return act(async () => {
        await vi.advanceTimersByTimeAsync(milliseconds);
      });
    }

    it('shows the code and the link, and asks again as often as the driver says until the user is signed in', async () => {
      const { driver, posted } = await start();
      const step = within(banner().getByRole('group', { name: SIGN_IN }));
      expect(step.getByText(CODE)).toBeTruthy();
      expect(step.getByRole('link', { name: DEVICE_LINK }).getAttribute('href')).toBe(DEVICE_LINK);
      expect(posted()).toEqual([{ method: 'POST', path: '/drivers/example-repository/sign-in', body: {} }]);

      await pass(4999);
      expect(posted()).toHaveLength(1);
      await pass(1);
      expect(posted()).toEqual([expect.anything(), continued]);
      await pass(5000);
      expect(posted()).toEqual([expect.anything(), continued, continued]);
      expect(banner().getByText(CODE)).toBeTruthy();

      driver.approve();
      await pass(5000);
      expect(screen.queryByRole('region', { name: 'Sign in' })).toBeNull();
      expect(menu().getByText(ADA.name)).toBeTruthy();
      await pass(60000);
      expect(posted()).toHaveLength(4);
    });

    it('copies the code', async () => {
      const copied = stubClipboard();
      await start();
      fireEvent.click(banner().getByRole('button', { name: 'Copy code' }));
      await pass(0);
      expect(copied).toHaveBeenCalledWith(CODE);
    });

    it('stops asking when the code expires, and offers to start again', async () => {
      const { posted } = await start('2026-07-01T01:00:12.000Z');
      await pass(5000);
      await pass(5000);
      expect(posted()).toHaveLength(3);
      await pass(5000);
      expect(banner().getByRole('alert').textContent).toBe('The code expired');
      expect(banner().queryByText(CODE)).toBeNull();
      expect(banner().getByRole('button', { name: SIGN_IN })).toBeTruthy();
      await pass(60000);
      expect(posted()).toHaveLength(3);
    });

    it('stops asking on Cancel', async () => {
      const { posted } = await start();
      fireEvent.click(banner().getByRole('button', { name: 'Cancel' }));
      await pass(60000);
      expect(posted()).toHaveLength(1);
      expect(banner().getByRole('button', { name: SIGN_IN })).toBeTruthy();
    });

    it('stops asking when the page is closed', async () => {
      const { posted } = await start();
      cleanup();
      await pass(60000);
      expect(posted()).toHaveLength(1);
    });

    it('stops asking and shows the reason when the driver refuses to continue', async () => {
      const { driver, posted } = await start();
      vi.spyOn(driver, 'continueSignIn').mockResolvedValue({ ok: false, refusal: { reason: 'CREDENTIALS_REJECTED', message: 'The code was declined' } });
      await pass(5000);
      expect(banner().getByRole('alert').textContent).toBe('The code was declined');
      await pass(60000);
      expect(posted()).toHaveLength(2);
    });
  });

  describe('by redirect', () => {
    it('sends the browser to the link, with an address of the UI to return to', async () => {
      const assign = vi.spyOn(location, 'assign').mockImplementation(() => {});
      const { driver } = open('REDIRECT', '/parks-production/entities?name=Park');
      fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
      const returnTo = `${location.origin}/?fby_sign_in=example-repository`;
      await waitFor(() => expect(assign).toHaveBeenCalledWith(`${AUTHORIZE_LINK}?return=${encodeURIComponent(returnTo)}`));
      expect(calls(driver, 'signIn')).toEqual([{ method: 'REDIRECT', returnTo }]);
      expect(JSON.parse(sessionStorage.getItem(PENDING) ?? '')).toEqual({ attempt: 'attempt-1', from: '/parks-production/entities?name=Park' });
    });

    it('returns to an address under the base path', async () => {
      const assign = vi.spyOn(location, 'assign').mockImplementation(() => {});
      mountUnder('/filby/');
      const { driver } = open('REDIRECT', '/filby/parks-production/entities', '/filby');
      fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
      await waitFor(() => expect(assign).toHaveBeenCalled());
      expect(calls(driver, 'signIn')).toEqual([{ method: 'REDIRECT', returnTo: `${location.origin}/filby/?fby_sign_in=example-repository` }]);
      expect(JSON.parse(sessionStorage.getItem('filby-ui:sign-in:/filby:example-repository') ?? '')).toEqual({ attempt: 'attempt-1', from: '/filby/parks-production/entities' });
    });

    it('finishes the sign-in when the user returns, and goes back to the page they left', async () => {
      const assign = vi.spyOn(location, 'assign').mockImplementation(() => {});
      const { driver } = open('REDIRECT', '/parks-staging/hooks?name=sns');
      fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
      await waitFor(() => expect(assign).toHaveBeenCalled());
      cleanup();

      renderAt('/?fby_sign_in=example-repository&code=granted&state=abc');
      expect(await menu().findByText(ADA.name)).toBeTruthy();
      expect(calls(driver, 'continueSignIn')).toEqual([{ attempt: 'attempt-1', returned: { code: 'granted', state: 'abc' } }]);
      expect(`${location.pathname}${location.search}`).toBe('/parks-staging/hooks?name=sns');
      expect(sessionStorage.getItem(PENDING)).toBeNull();
      expect(screen.queryByRole('region', { name: 'Sign in' })).toBeNull();
    });

    it('shows why the sign-in was refused when the user returns without it', async () => {
      const assign = vi.spyOn(location, 'assign').mockImplementation(() => {});
      open('REDIRECT', '/parks-staging/hooks');
      fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
      await waitFor(() => expect(assign).toHaveBeenCalled());
      cleanup();

      renderAt('/?fby_sign_in=example-repository&error=access_denied');
      expect((await banner().findByRole('alert')).textContent).toBe('The sign-in was declined');
      expect(`${location.pathname}${location.search}`).toBe('/parks-staging/hooks');
      expect(banner().getByRole('button', { name: SIGN_IN })).toBeTruthy();
    });

    it('asks the driver nothing when the user returns to an address with no sign-in under way', async () => {
      const { driver } = open('REDIRECT', '/?fby_sign_in=example-repository&code=granted');
      expect(await screen.findByRole('button', { name: SIGN_IN })).toBeTruthy();
      await waitFor(() => expect(location.search).toBe(''));
      expect(calls(driver, 'continueSignIn')).toEqual([]);
    });
  });
});
