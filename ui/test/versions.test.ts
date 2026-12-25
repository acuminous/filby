import { describe, expect, it } from 'vitest';

import { versionRange } from '../src/versions';

describe('versionRange', () => {
  it('is nothing when no instance reports a version', () => {
    expect(versionRange([])).toBeUndefined();
    expect(versionRange([null, null])).toBeUndefined();
  });

  it('is the version when every instance that reports one reports the same', () => {
    expect(versionRange(['1.5.0'])).toBe('1.5.0');
    expect(versionRange(['1.5.0', null, '1.5.0'])).toBe('1.5.0');
  });

  it('is the lowest then the highest when they differ', () => {
    expect(versionRange(['1.5.0', '1.4.2'])).toBe('1.4.2 – 1.5.0');
    expect(versionRange(['1.5.0', '1.4.2', '1.4.9', '2.0.0', '1.4.2'])).toBe('1.4.2 – 2.0.0');
  });

  it('compares each part as a number', () => {
    expect(versionRange(['1.10.0', '1.9.0'])).toBe('1.9.0 – 1.10.0');
    expect(versionRange(['10.0.0', '9.9.9'])).toBe('9.9.9 – 10.0.0');
    expect(versionRange(['1.0.10', '1.0.9'])).toBe('1.0.9 – 1.0.10');
  });

  it('puts a prerelease below its release, and orders prereleases as semantic versions do', () => {
    expect(versionRange(['1.5.0', '1.5.0-rc.1'])).toBe('1.5.0-rc.1 – 1.5.0');
    expect(versionRange(['1.5.0-rc.10', '1.5.0-rc.9'])).toBe('1.5.0-rc.9 – 1.5.0-rc.10');
    expect(versionRange(['1.5.0-beta', '1.5.0-alpha.1', '1.5.0-alpha'])).toBe('1.5.0-alpha – 1.5.0-beta');
    expect(versionRange(['1.5.0-alpha', '1.5.0-1'])).toBe('1.5.0-1 – 1.5.0-alpha');
  });

  it('ignores build metadata when ordering', () => {
    expect(versionRange(['1.5.0+build.9', '1.4.0+build.10'])).toBe('1.4.0+build.10 – 1.5.0+build.9');
  });

  it('shows a version that is not a semantic version as it was reported', () => {
    expect(versionRange(['2026-12-25'])).toBe('2026-12-25');
  });

  it('puts a version that is not a semantic version below every one that is, in text order', () => {
    expect(versionRange(['1.5.0', 'nightly'])).toBe('nightly – 1.5.0');
    expect(versionRange(['nightly', 'canary', '1.5.0', '1.4.0'])).toBe('canary – 1.5.0');
    expect(versionRange(['nightly', 'canary'])).toBe('canary – nightly');
  });
});
