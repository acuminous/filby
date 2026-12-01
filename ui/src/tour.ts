import { signal } from '@preact/signals';
import type { Driver } from 'driver.js';

import { basePath } from './base';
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
  const start = ++starts;
  const { driver } = await import('./tourDriver');
  if (start !== starts) return;
  let shown = 0;
  let moving = false;
  const show = (index: number) => {
    const step = steps[index];
    if (moving || index < 0) return;
    if (!step) return stopTour();
    shown = index;
    moving = true;
    const address = `${basePath()}/${encodeURIComponent(server.id)}${step.path}`;
    if (`${location.pathname}${location.search}` !== address) route(address);
    tour.isActive() ? tour.moveTo(index) : tour.drive(index);
  };
  const tour = driver({
    steps: steps.map(toDriveStep),
    animate: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    showProgress: true,
    progressText: '{{current}} of {{total}}',
    prevBtnText: 'Back',
    disableActiveInteraction: true,
    overlayOpacity: 0.45,
    stagePadding: 6,
    stageRadius: 6,
    onNextClick: () => show(shown + 1),
    onPrevClick: () => show(shown - 1),
    overlayClickBehavior: 'none',
    onHighlighted: () => {
      moving = false;
    },
    onDestroyed: () => {
      removeEventListener('popstate', stopTour);
      removeEventListener('keydown', leave, true);
      if (running === tour) running = undefined;
      document.querySelector<HTMLElement>('.tour-start')?.focus();
    },
  });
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

function toDriveStep({ target, title, text }: TourStep) {
  return { ...(target && { element: target, waitForElement: WAIT }), popover: { title: plain(title), description: plain(text) } };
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
