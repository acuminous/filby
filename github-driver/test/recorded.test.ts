import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { World } from './ruled.js';
import { createWorld, steps } from './ruled.js';

describe('The GitHub driver, replaying what GitHub answered for two users on branches that a ruleset protects', () => {
  let world: World;

  for (const { name, run } of steps) {
    it(name, async () => {
      world ??= createWorld();
      await run(world);
    });
  }

  it('asked for nothing that was not recorded', () => {
    assert.deepEqual(world.unrecorded(), []);
  });
});
