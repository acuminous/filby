import { cleanup } from '@testing-library/preact';
import { afterAll, afterEach, vi } from 'vitest';

import { reset as resetMenu } from '../src/menu';
import { reset as resetWorkbooks } from '../src/screens/workbook/store';
import { reset as resetSession } from '../src/session';
import { reset } from '../src/store';
import { reset as resetTour } from '../src/tour';
import { SameThreadWorker } from './support/sameThreadWorker';

process.env.TZ = 'UTC';

Object.defineProperty(globalThis, 'Worker', { value: SameThreadWorker, configurable: true, writable: true });

afterEach(() => {
  cleanup();
  SameThreadWorker.made = [];
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  resetSession();
  resetTour();
  resetMenu();
  resetWorkbooks();
  reset();
  history.replaceState(null, '', '/');
  for (const base of document.querySelectorAll('base')) base.remove();
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(document, 'execCommand');
});

function letTimersFromTheLastTestRun() {
  vi.useRealTimers();
  return new Promise((resolve) => setTimeout(resolve));
}

afterAll(letTimersFromTheLastTestRun);
