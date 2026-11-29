import { describe, expect, it } from 'vitest';

import { forProjection, inTrouble, report, worstFirst } from '../src/hookStatus';
import { delivery, hook, hookStatus, pending } from './fixtures';

describe('report', () => {
  it('reports a hook with no deliveries as idle and never delivered', () => {
    expect(report(hookStatus())).toEqual({ state: 'idle', lastSuccess: null, notification: undefined, subscribers: 1 });
  });

  it('reports a hook with no status as idle', () => {
    expect(report(undefined)).toEqual({ state: 'idle', lastSuccess: null, notification: undefined, subscribers: undefined });
  });

  it('reports the latest success across the deliveries', () => {
    const status = hookStatus(hook(), [delivery({ lastDelivered: '2026-01-01T00:00:00.000Z' }), delivery({ lastDelivered: '2026-03-01T00:00:00.000Z' }), delivery({ lastDelivered: null })]);
    expect(report(status).lastSuccess).toBe('2026-03-01T00:00:00.000Z');
  });

  it('reports a notification waiting for its first attempt as scheduled', () => {
    const waiting = pending();
    expect(report(hookStatus(hook(), [delivery({ pending: [waiting] })]))).toMatchObject({ state: 'scheduled', notification: waiting });
  });

  it('reports a first attempt in progress as scheduled, because attempts counts the one in progress', () => {
    expect(report(hookStatus(hook(), [delivery({ pending: [pending({ status: 'CLAIMED', attempts: 1 })] })])).state).toBe('scheduled');
  });

  it('reports a notification waiting for another attempt as failing', () => {
    expect(report(hookStatus(hook(), [delivery({ pending: [pending({ attempts: 1 })] })])).state).toBe('failing');
  });

  it('reports a later attempt in progress as failing', () => {
    expect(report(hookStatus(hook(), [delivery({ pending: [pending({ status: 'CLAIMED', attempts: 2 })] })])).state).toBe('failing');
  });

  it('reports an exhausted notification as given up', () => {
    expect(report(hookStatus(hook(), [delivery({ pending: [pending({ attempts: 10, exhausted: true })] })])).state).toBe('gave-up');
  });

  it('reports the worst notification of any delivery', () => {
    const failing = pending({ attempts: 2 });
    const exhausted = pending({ attempts: 10, exhausted: true });
    const status = hookStatus(hook(), [delivery({ pending: [pending(), failing] }), delivery({ pending: [pending(), exhausted] }), delivery()]);
    expect(report(status)).toMatchObject({ state: 'gave-up', notification: exhausted });
  });

  it('reports the first of the notifications that are equally bad', () => {
    const first = pending({ attempts: 2, scheduledFor: '2026-01-01T00:00:00.000Z' });
    const second = pending({ attempts: 5, scheduledFor: '2026-02-01T00:00:00.000Z' });
    expect(report(hookStatus(hook(), [delivery({ pending: [first, second] })])).notification).toBe(first);
  });
});

describe('forProjection', () => {
  const parks = { name: 'Parks', version: 1 };
  const failing = pending({ attempts: 2 });
  const status = hookStatus(hook(), [
    delivery({ projection: parks, lastDelivered: '2026-01-01T00:00:00.000Z' }),
    delivery({ projection: { name: 'Parks', version: 2 }, lastDelivered: '2026-02-01T00:00:00.000Z', pending: [failing] }),
    delivery({ projection: { name: 'VAT Rates', version: 1 }, lastDelivered: '2026-03-01T00:00:00.000Z', pending: [pending({ attempts: 10, exhausted: true })] }),
  ]);

  it('keeps the deliveries to the projection with that name and version', () => {
    expect(forProjection(status, parks)).toEqual({ ...status, deliveries: [status.deliveries[0]] });
    expect(report(forProjection(status, parks))).toEqual({ state: 'idle', lastSuccess: '2026-01-01T00:00:00.000Z', notification: undefined, subscribers: 1 });
    expect(report(forProjection(status, { name: 'Parks', version: 2 }))).toEqual({ state: 'failing', lastSuccess: '2026-02-01T00:00:00.000Z', notification: failing, subscribers: 1 });
  });

  it('keeps no deliveries for a projection the hook has not notified', () => {
    expect(report(forProjection(status, { name: 'Beaches', version: 1 }))).toEqual({ state: 'idle', lastSuccess: null, notification: undefined, subscribers: 1 });
  });

  it('leaves a hook with no status without one', () => {
    expect(forProjection(undefined, parks)).toBeUndefined();
  });
});

describe('inTrouble', () => {
  it('is true while any hook is failing or has given up', () => {
    const working = hookStatus(hook(), [delivery({ pending: [pending()] })]);
    expect(inTrouble([working])).toBe(false);
    expect(inTrouble([working, hookStatus(hook(), [delivery({ pending: [pending({ attempts: 1 })] })])])).toBe(true);
    expect(inTrouble([working, hookStatus(hook(), [delivery({ pending: [pending({ attempts: 10, exhausted: true })] })])])).toBe(true);
    expect(inTrouble([])).toBe(false);
  });
});

describe('worstFirst', () => {
  it('orders given up, then failing, then the rest as they were', () => {
    const states = ['idle', 'failing', 'scheduled', 'gave-up', 'idle', 'failing'] as const;
    const rows = states.map((state, index) => ({ state, index }));
    expect(worstFirst(rows).map(({ state, index }) => `${state} ${index}`)).toEqual(['gave-up 3', 'failing 1', 'failing 5', 'idle 0', 'scheduled 2', 'idle 4']);
  });
});
