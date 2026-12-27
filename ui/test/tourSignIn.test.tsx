import path from 'node:path';
import { interfaceVersion } from '@filby/driver-interface';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { createUi } from '../lib/index.js';
import { browse, emptyFilby } from './browser';
import { renderAt } from './render';
import { ADA, PASSWORD, stubDriver } from './stubDriver';

const DIST = path.resolve(import.meta.dirname, 'fixtures/dist');
const SIGN_IN = 'Sign in to Example Repository';
const STEPS = [
  { path: '/entities', title: 'Entities', text: 'Entities hold the records.' },
  { path: '/hooks', signIn: ADA.id, title: 'Sign in', text: 'Sign in as Ada.' },
  { path: '/hooks', target: '.page-header', title: 'Hooks', text: 'Hooks of this server.' },
  { path: '/hooks', environment: 'Production', target: '.page-header', title: 'Production', text: 'Hooks of Production.' },
];

function open(steps: unknown[] = STEPS) {
  const source = { driver: '@example/repository' };
  const servers = [
    { name: 'Parks', environment: 'Staging', filby: emptyFilby(), source, tour: { steps } },
    { name: 'Parks', environment: 'Production', filby: emptyFilby(), source, upstream: 'Staging' },
  ];
  browse(createUi({ dist: DIST, servers, drivers: { '@example/repository': stubDriver(interfaceVersion, 'PASSWORD', 'Example Repository') } } as never));
  renderAt('/parks-staging/entities');
}

function banner() {
  return within(screen.getByRole('region', { name: 'Sign in' }));
}

async function signIn() {
  fireEvent.click(await screen.findByRole('button', { name: SIGN_IN }));
  fireEvent.input(banner().getByLabelText('User name'), { target: { value: ADA.id } });
  fireEvent.input(banner().getByLabelText('Password'), { target: { value: PASSWORD } });
  fireEvent.click(banner().getByRole('button', { name: 'Sign in' }));
}

function popover() {
  return document.querySelector<HTMLElement>('.driver-popover');
}

async function at(title: string) {
  await waitFor(() => {
    expect(popover()?.querySelector('.driver-popover-title')?.textContent).toBe(title);
    expect(popover()?.contains(document.activeElement)).toBe(true);
  });
  return { text: popover()?.querySelector('.driver-popover-description')?.textContent, progress: popover()?.querySelector<HTMLElement>('.driver-popover-progress-text') };
}

// A press is ignored until the step on screen has finished arriving, so it is repeated until the step changes.
async function press(name: string, to: string) {
  await waitFor(() => {
    if (popover()?.querySelector('.driver-popover-title')?.textContent !== to) fireEvent.click(within(popover() as HTMLElement).getByRole('button', { name }));
    expect(popover()?.querySelector('.driver-popover-title')?.textContent).toBe(to);
  });
  return at(to);
}

async function start() {
  fireEvent.click(await within(await screen.findByRole('region', { name: 'Tour' })).findByRole('button', { name: 'Start tour' }));
  return at('Entities');
}

describe('A tour with a step that needs a user', () => {
  it('stops at the sign-in step for a visitor, points at the banner and goes no further until the user has signed in', async () => {
    open();
    expect((await start()).progress?.textContent).toBe('1 of 3');
    const { text, progress } = await press('Next', 'Sign in');
    expect(text).toBe('Sign in as Ada.');
    expect(progress?.style.display).toBe('none');
    await waitFor(() => expect(document.querySelector('.driver-active-element')).toBe(document.querySelector('.sign-in-banner')));
    const next = within(popover() as HTMLElement).getByRole('button', { name: 'Next' });
    expect(next.classList.contains('driver-popover-btn-disabled')).toBe(true);
    fireEvent.click(next);
    fireEvent.keyUp(document.body, { key: 'ArrowRight' });
    await new Promise((resolve) => setTimeout(resolve, 300));
    await at('Sign in');
    await signIn();
    expect((await at('Hooks')).progress?.textContent).toBe('2 of 3');
    expect(location.pathname).toBe('/parks-staging/hooks');
  });

  it('brings back a sign-in banner that the visitor had closed', async () => {
    open();
    await start();
    fireEvent.click(within(await screen.findByRole('region', { name: 'Sign in' })).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Sign in' })).toBeNull());
    await press('Next', 'Sign in');
    await waitFor(() => expect(document.querySelector('.driver-active-element')).toBe(document.querySelector('.sign-in-banner')));
    expect(document.querySelector('.sign-in-banner')).toBeTruthy();
  });

  it('skips the sign-in step in both directions once that user is signed in', async () => {
    open();
    await signIn();
    await screen.findByRole('button', { name: 'Sign out' });
    await start();
    await press('Next', 'Hooks');
    await press('Back', 'Entities');
  });

  it('opens a step for another environment on that server, where the Tour button starts the same tour', async () => {
    open();
    await signIn();
    await screen.findByRole('button', { name: 'Sign out' });
    await start();
    await press('Next', 'Hooks');
    expect((await press('Next', 'Production')).progress?.textContent).toBe('3 of 3');
    expect(location.pathname).toBe('/parks-production/hooks');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(popover()).toBeNull());
    fireEvent.click(within(document.querySelector('.topbar') as HTMLElement).getByRole('button', { name: 'Tour' }));
    await at('Entities');
    expect(location.pathname).toBe('/parks-staging/entities');
  });

  it('asks a different user to sign out first, and returns to the banner when they have', async () => {
    open([STEPS[0], { ...STEPS[1], signIn: 'grace' }, STEPS[2]]);
    await signIn();
    await screen.findByRole('button', { name: 'Sign out' });
    await start();
    const { text } = await press('Next', 'Sign in');
    expect(text).toBe(`${ADA.name} is signed in. Sign out first. Sign in as Ada.`);
    await waitFor(() => expect(document.querySelector('.driver-active-element')).toBe(document.querySelector('.sidebar .account')));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(document.querySelector('.driver-active-element')).toBe(document.querySelector('.sign-in-banner')));
    await waitFor(() => expect(popover()?.querySelector('.driver-popover-description')?.textContent).toBe('Sign in as Ada.'));
  });

  it('returns to the sign-in step when the user signs out part-way through', async () => {
    open();
    await signIn();
    await screen.findByRole('button', { name: 'Sign out' });
    await start();
    await press('Next', 'Hooks');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await at('Sign in');
  });
});
