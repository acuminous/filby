import { describe, expect, it } from 'vitest';

import { basePath } from '../src/base';
import { mountUnder } from './fixtures';

describe('basePath', () => {
  it('is empty without a base element', () => {
    expect(basePath()).toBe('');
  });

  it('is empty when the base element names the root', () => {
    mountUnder('/');
    expect(basePath()).toBe('');
  });

  it('is the path the base element names', () => {
    mountUnder('/filby/');
    expect(basePath()).toBe('/filby');
  });

  it('is the path of a base element that names a deeper path or a whole address', () => {
    mountUnder('https://example.com/tools/filby/');
    expect(basePath()).toBe('/tools/filby');
  });

  it('does not depend on the page on screen', () => {
    history.replaceState(null, '', '/filby/production/projections/Parks/v1');
    expect(basePath()).toBe('');
    mountUnder('/filby/');
    expect(basePath()).toBe('/filby');
  });
});
