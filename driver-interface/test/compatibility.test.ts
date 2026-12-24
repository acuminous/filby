import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { interfaceVersion, isCompatible } from '../src/index.js';

describe('isCompatible', () => {
  it('accepts the same version', () => {
    assert.equal(isCompatible('1.2.3', '1.2.3'), true);
    assert.equal(isCompatible(interfaceVersion, interfaceVersion), true);
  });

  it('accepts the same major version from 1.0.0, whichever side is newer', () => {
    assert.equal(isCompatible('1.0.0', '1.4.2'), true);
    assert.equal(isCompatible('1.4.2', '1.0.0'), true);
    assert.equal(isCompatible('2.3.0', '2.3.9'), true);
  });

  it('refuses a different major version', () => {
    assert.equal(isCompatible('1.4.2', '2.0.0'), false);
    assert.equal(isCompatible('2.0.0', '1.4.2'), false);
    assert.equal(isCompatible('0.9.0', '1.0.0'), false);
  });

  it('accepts the same minor version under 1.0.0', () => {
    assert.equal(isCompatible('0.1.0', '0.1.7'), true);
    assert.equal(isCompatible('0.1.7', '0.1.0'), true);
  });

  it('refuses a different minor version under 1.0.0', () => {
    assert.equal(isCompatible('0.1.5', '0.2.0'), false);
    assert.equal(isCompatible('0.2.0', '0.1.5'), false);
  });

  it('refuses a different patch version under 0.1.0', () => {
    assert.equal(isCompatible('0.0.1', '0.0.2'), false);
    assert.equal(isCompatible('0.0.2', '0.0.2'), true);
  });

  it('refuses a version that is not a semantic version', () => {
    assert.equal(isCompatible('latest', '1.0.0'), false);
    assert.equal(isCompatible('1.0.0', ''), false);
    assert.equal(isCompatible('1', '1.0.0'), false);
  });
});
