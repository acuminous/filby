import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Access, ChangeListing, DraftState, RefusalReason, ReleaseState, SignInMethod, SignInStatus } from '../src/index.js';

const constants: Record<string, Record<string, string>> = { Access, ChangeListing, DraftState, RefusalReason, ReleaseState, SignInMethod, SignInStatus };

describe('The constants', () => {
  for (const [name, constant] of Object.entries(constants)) {
    it(`${name} has keys that equal its values, in upper case with underscores`, () => {
      assert.ok(Object.keys(constant).length > 0);
      for (const [key, value] of Object.entries(constant)) {
        assert.equal(value, key);
        assert.match(key, /^[A-Z]+(_[A-Z]+)*$/);
      }
    });
  }
});
