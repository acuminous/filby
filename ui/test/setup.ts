import { cleanup } from '@testing-library/preact';
import { afterEach, vi } from 'vitest';

import { reset } from '../src/store';

process.env.TZ = 'UTC';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  reset();
  history.replaceState(null, '', '/');
  for (const base of document.querySelectorAll('base')) base.remove();
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(document, 'execCommand');
});
