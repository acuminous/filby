import { describe, expect, it } from 'vitest';

import { compareVersions, isSemantic, lowestVersion, versionRange } from '../src/versions';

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

describe('lowestVersion', () => {
  it('is nothing when no instance reports a version', () => {
    expect(lowestVersion([])).toBeUndefined();
    expect(lowestVersion([null])).toBeUndefined();
  });

  it('is the lowest of the versions that are reported, as semantic versions', () => {
    expect(lowestVersion(['1.10.0', null, '1.9.0', '1.9.3'])).toBe('1.9.0');
    expect(lowestVersion(['1.5.0', '1.5.0-rc.1'])).toBe('1.5.0-rc.1');
  });
});

describe('compareVersions', () => {
  it('orders semantic versions by their parts as numbers', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.9.0', '1.10.0')).toBeLessThan(0);
    expect(compareVersions('1.5.0', '1.5.0')).toBe(0);
  });

  it('puts a pre-release below its release', () => {
    expect(compareVersions('1.5.0-rc.1', '1.5.0')).toBeLessThan(0);
  });

  it('takes two versions that differ only in build metadata as the same', () => {
    expect(compareVersions('1.5.0+build.7', '1.5.0')).toBe(0);
  });

  it('puts a version that is not semantic below one that is, and orders two of them as text', () => {
    expect(compareVersions('main', '0.0.1')).toBeLessThan(0);
    expect(compareVersions('b', 'a')).toBeGreaterThan(0);
    expect(compareVersions('a', 'a')).toBe(0);
  });
});

describe('isSemantic', () => {
  it('accepts a semantic version, with or without a prerelease and build metadata', () => {
    for (const version of ['1.5.0', '0.0.0', '1.5.0-rc.1', '1.5.0+build.7', '1.5.0-rc.1+build.7']) expect(isSemantic(version)).toBe(true);
  });

  it('refuses anything else', () => {
    for (const version of ['v1.5.0', '1.5', '1.5.0.123', 'main', '']) expect(isSemantic(version)).toBe(false);
  });
});
