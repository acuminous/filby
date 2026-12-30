import { effect, signal } from '@preact/signals';
import type { DriveStep, Driver } from 'driver.js';

import type { User } from './api/drivers';
import { basePath } from './base';
import { collapseMenu, isCollapsed } from './menu';
import { openSignIn, userOf } from './session';
import type { Server, TourStep } from './types';

const WAIT = 5000;

const answered = signal<Record<string, boolean>>({});
let running: Driver | undefined;
let starts = 0;

export function isOffered(server: Server) {
  return Boolean(server.tour) && !answered.value[server.id] && read(server.id) === null;
}

export function declineTour(server: Server) {
  answered.value = { ...answered.value, [server.id]: true };
  write(server.id);
}

export async function startTour(server: Server, route: (url: string) => void) {
  const steps = server.tour?.steps ?? [];
  declineTour(server);
  stopTour();
  if (isCollapsed()) collapseMenu(false);
  const start = ++starts;
  const { driver } = await import('./tourDriver');
  if (start !== starts) return;
  let shown = 0;
  let moving = false;
  const user = () => userOf(server.driver);
  const gateOf = (index: number) => steps.findLastIndex((step, at) => at <= index && step.signIn !== undefined);
  const admits = (index: number) => {
    const gate = gateOf(index);
    return gate === -1 || user()?.id === steps[gate]?.signIn;
  };
  const waiting = () => steps[shown]?.signIn !== undefined && !admits(shown);
  const show = (index: number) => {
    if (moving || index < 0) return;
    if (index >= steps.length) return stopTour();
    if (steps[index]?.signIn !== undefined && admits(index)) return show(index < shown ? index - 1 : index + 1);
    const at = admits(index) ? index : gateOf(index);
    const step = steps[at] as TourStep;
    shown = at;
    moving = true;
    if (step.signIn !== undefined) openSignIn();
    const address = `${basePath()}/${encodeURIComponent(step.server ?? server.id)}${step.path}`;
    if (`${location.pathname}${location.search}` !== address) route(address);
    tour.isActive() ? tour.moveTo(at) : tour.drive(at);
  };
  const tour = driver({
    steps: steps.map((each, position) => toDriveStep(each, progressOf(steps, position), user)),
    animate: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    showProgress: true,
    prevBtnText: 'Back',
    disableActiveInteraction: true,
    overlayOpacity: 0.45,
    stagePadding: 6,
    stageRadius: 6,
    onNextClick: () => {
      if (!typing() && !waiting()) show(shown + 1);
    },
    onPrevClick: () => {
      if (!typing()) show(shown - 1);
    },
    overlayClickBehavior: 'none',
    onHighlighted: (element) => {
      moving = false;
      element?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      tour.refresh();
    },
    onDestroyed: () => {
      unwatch();
      removeEventListener('popstate', stopTour);
      removeEventListener('keydown', leave, true);
      if (running === tour) running = undefined;
      document.querySelector<HTMLElement>('.tour-start')?.focus();
    },
  });
  let watched = false;
  const unwatch = effect(() => {
    user();
    if (!watched) return;
    if (steps[shown]?.signIn !== undefined || !admits(shown)) settle(() => !moving, () => running === tour && show(shown));
  });
  watched = true;
  running = tour;
  addEventListener('popstate', stopTour);
  addEventListener('keydown', leave, true);
  show(0);
}

export function stopTour() {
  running?.destroy();
}

// Escape closes the tour and goes no further, so that it does not also leave the page.
function leave(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  event.stopPropagation();
  stopTour();
}

export function reset() {
  stopTour();
  answered.value = {};
}

function toDriveStep({ target, title, text, signIn }: TourStep, progressText: string, user: () => User | null | undefined): DriveStep {
  if (signIn === undefined) return { ...(target && { element: target, waitForElement: WAIT }), popover: { title: plain(title), description: plain(text), progressText } };
  const other = () => {
    const found = user();
    return found && found.id !== signIn ? found : undefined;
  };
  return {
    element: () => document.querySelector(other() ? '.sidebar .account' : '.sign-in-banner') as Element,
    waitForElement: WAIT,
    disableActiveInteraction: false,
    popover: {
      title: plain(title),
      description: plain(text),
      showProgress: false,
      disableButtons: ['next'],
      onPopoverRender: ({ description }) => {
        const signedIn = other();
        if (signedIn) description.textContent = `${signedIn.name} is signed in. Sign out first. ${text}`;
      },
    },
  };
}

function progressOf(steps: TourStep[], index: number) {
  const counted = (list: TourStep[]) => list.filter(({ signIn }) => signIn === undefined).length;
  return `${counted(steps.slice(0, index + 1))} of ${counted(steps)}`;
}

function typing() {
  return document.activeElement instanceof HTMLInputElement;
}

function settle(ready: () => boolean, act: () => void, tries = 50) {
  if (ready()) return act();
  if (tries > 0) setTimeout(() => settle(ready, act, tries - 1), 100);
}

function plain(text: string) {
  return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

function key(id: string) {
  return `filby-ui:tour:${id}`;
}

function read(id: string) {
  try {
    return localStorage.getItem(key(id));
  } catch {
    return null;
  }
}

function write(id: string) {
  try {
    localStorage.setItem(key(id), 'offered');
  } catch {}
}
