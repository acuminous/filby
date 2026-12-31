import { strictEqual as eq, match, rejects } from 'node:assert';
import { describe, it } from 'node:test';
import { EventEmitter } from 'node:events';

import { until, once } from './until.js';

describe('until', () => {

  it('should return as soon as the condition is met', async () => {
    let checks = 0;
    await until(() => ++checks === 3);
    eq(checks, 3);
  });

  it('should say how long it waited and what the report saw when it gives up', async () => {
    await rejects(until(() => false, { timeout: 200, report: () => 'The kettle was cold' }), (error) => {
      match(error.message, /^Condition not met within 200ms\nWaited from \S+ to \S+ by the host's clock\. The process ran for \d+ms and stalled for \d+ms\. The longest gap between checks of the time was \d+ms\.\nThe kettle was cold$/);
      return true;
    });
  });

  it('should still give up when the report fails', async () => {
    const report = async () => {
      throw new Error('No kettle');
    };
    await rejects(until(() => false, { timeout: 200, report }), /Condition not met within 200ms\n.*\nThe report failed: No kettle$/);
  });

  it('should still give up when the report does not answer', async () => {
    const report = () => new Promise(() => {});
    await rejects(until(() => false, { timeout: 200, report }), /Condition not met within 200ms\n.*\nThe report did not answer within 2000ms$/);
  });

  it('should not count time in which the process could not run', async () => {
    let checks = 0;
    const predicate = () => {
      if (++checks === 1) stall(1500);
      return checks === 3;
    };
    await until(predicate, { timeout: 1200 });
    eq(checks, 3);
  });

  it('should say which event did not arrive and what the report saw', async () => {
    const emitter = new EventEmitter();
    const filby = { subscribe: (event, handler) => emitter.once(event, handler) };
    await rejects(once(filby, 'Kettle Boiled', { timeout: 200, report: () => 'The kettle was cold' }), /Kettle Boiled not received within 200ms\nWaited from .*\nThe kettle was cold$/);
  });

  it('should resolve with the payload of the event', async () => {
    const emitter = new EventEmitter();
    const filby = { subscribe: (event, handler) => emitter.once(event, handler) };
    const boiled = once(filby, 'Kettle Boiled');
    emitter.emit('Kettle Boiled', { litres: 1 });
    eq((await boiled).litres, 1);
  });
});

function stall(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
