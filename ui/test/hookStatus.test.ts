import { describe, expect, it } from 'vitest';

import { forProjection, logged, report, troubled, worst, worstFirst, worstOf } from '../src/hookStatus';
import { delivery, hook, hookStatus, pending, polling } from './fixtures';

const DUE = '2026-07-01T01:00:00.000Z';
const READING = { polling: polling(), readAt: Date.parse('2026-07-01T01:00:30.000Z') };

function later(milliseconds: number) {
  return { ...READING, readAt: Date.parse(DUE) + milliseconds };
}

function failedPoll(at: string, failuresSinceLastSuccess = 1) {
  return { ...READING, polling: polling({ failuresSinceLastSuccess, lastError: { at, message: 'canceling statement due to statement timeout' } }) };
}

describe('report', () => {
  it('reports a hook with no deliveries as idle and never attempted', () => {
    expect(report(hookStatus(), READING)).toEqual({ state: 'idle', lastAttempt: null, notification: undefined, subscribers: 1, maxAttempts: 10 });
  });

  it('reports a hook with no status as idle', () => {
    expect(report(undefined, READING)).toEqual({ state: 'idle', lastAttempt: null, notification: undefined, subscribers: undefined, maxAttempts: undefined });
  });

  it('reports the latest attempt across the deliveries, whether it succeeded or failed', () => {
    const delivered = hookStatus(hook(), [delivery({ lastDelivered: '2026-01-01T00:00:00.000Z' }), delivery({ lastDelivered: '2026-03-01T00:00:00.000Z' }), delivery({ lastDelivered: null })]);
    expect(report(delivered, READING).lastAttempt).toBe('2026-03-01T00:00:00.000Z');
    const failed = hookStatus(hook(), [delivery({ lastDelivered: '2026-03-01T00:00:00.000Z', pending: [pending({ attempts: 2, lastAttempted: '2026-04-01T00:00:00.000Z' }), pending()] })]);
    expect(report(failed, READING).lastAttempt).toBe('2026-04-01T00:00:00.000Z');
  });

  it('reports a notification waiting for its first attempt as scheduled', () => {
    const waiting = pending();
    expect(report(hookStatus(hook(), [delivery({ pending: [waiting] })]), READING)).toMatchObject({ state: 'scheduled', notification: waiting });
  });

  it('reports a first attempt in progress as scheduled, because attempts counts the one in progress', () => {
    expect(report(hookStatus(hook(), [delivery({ pending: [pending({ status: 'CLAIMED', attempts: 1 })] })]), later(3_600_000)).state).toBe('scheduled');
  });

  it('reports a notification waiting for another attempt as failing', () => {
    expect(report(hookStatus(hook(), [delivery({ pending: [pending({ attempts: 1 })] })]), READING).state).toBe('failing');
  });

  it('reports a later attempt in progress as failing', () => {
    expect(report(hookStatus(hook(), [delivery({ pending: [pending({ status: 'CLAIMED', attempts: 2 })] })]), READING).state).toBe('failing');
  });

  it('reports an exhausted notification as given up', () => {
    expect(report(hookStatus(hook(), [delivery({ pending: [pending({ attempts: 10, exhausted: true })] })]), READING).state).toBe('gave-up');
  });

  it('reports a notification that has not failed as overdue once it is more than two minutes late', () => {
    const waiting = hookStatus(hook(), [delivery({ pending: [pending({ scheduledFor: DUE })] })]);
    expect(report(waiting, later(-1)).state).toBe('scheduled');
    expect(report(waiting, later(120_000)).state).toBe('scheduled');
    expect(report(waiting, later(120_001)).state).toBe('overdue');
  });

  it('leaves a failing notification failing however late its next attempt is', () => {
    expect(report(hookStatus(hook(), [delivery({ pending: [pending({ attempts: 3, scheduledFor: DUE })] })]), later(3_600_000)).state).toBe('failing');
  });

  it('reports a notification that was due when the last poll failed as an error', () => {
    const waiting = hookStatus(hook(), [delivery({ pending: [pending({ scheduledFor: DUE })] })]);
    expect(report(waiting, failedPoll('2026-07-01T01:00:00.000Z')).state).toBe('error');
    expect(report(waiting, failedPoll('2026-07-01T00:59:59.999Z')).state).toBe('scheduled');
    expect(report(waiting, { ...failedPoll('2026-07-01T01:00:10.000Z'), readAt: Date.parse(DUE) + 3_600_000 }).state).toBe('error');
  });

  it('does not report an error once a poll has succeeded, or for an instance that is not polling', () => {
    const waiting = hookStatus(hook(), [delivery({ pending: [pending({ scheduledFor: DUE })] })]);
    expect(report(waiting, failedPoll('2026-07-01T01:00:10.000Z', 0)).state).toBe('scheduled');
    const stopped = { ...READING, polling: polling({ started: false, failuresSinceLastSuccess: 2, lastError: { at: '2026-07-01T01:00:10.000Z', message: 'timeout' } }) };
    expect(report(waiting, stopped).state).toBe('scheduled');
  });

  it('reports the worst notification of any delivery', () => {
    const failing = pending({ attempts: 2 });
    const exhausted = pending({ attempts: 10, exhausted: true });
    const status = hookStatus(hook(), [delivery({ pending: [pending(), failing] }), delivery({ pending: [pending(), exhausted] }), delivery()]);
    expect(report(status, READING)).toMatchObject({ state: 'gave-up', notification: exhausted });
  });

  it('counts an overdue notification as worse than one that is scheduled, and a failing one as worse than either', () => {
    const future = pending({ scheduledFor: '2027-01-01T00:00:00.000Z' });
    const late = pending({ scheduledFor: DUE });
    const failing = pending({ attempts: 2 });
    expect(report(hookStatus(hook(), [delivery({ pending: [future, late] })]), later(180_000))).toMatchObject({ state: 'overdue', notification: late });
    expect(report(hookStatus(hook(), [delivery({ pending: [late, failing] })]), later(180_000))).toMatchObject({ state: 'failing', notification: failing });
  });

  it('reports the earliest of the notifications that are equally bad, whichever projection it is for', () => {
    const later = pending({ scheduledFor: '2027-03-01T00:00:00.000Z' });
    const sooner = pending({ scheduledFor: '2027-01-01T00:00:00.000Z' });
    const status = hookStatus(hook(), [delivery({ pending: [later] }), delivery({ projection: { name: 'VAT Rates', version: 1 }, pending: [sooner] })]);
    expect(report(status, READING)).toMatchObject({ state: 'scheduled', notification: sooner });
  });

  it('reports the first of the notifications that are equally bad and due together', () => {
    const first = pending({ attempts: 2 });
    const second = pending({ attempts: 5 });
    expect(report(hookStatus(hook(), [delivery({ pending: [first, second] })]), READING).notification).toBe(first);
  });

});

describe('forProjection', () => {
  const parks = { name: 'Parks', version: 1 };
  const failing = pending({ attempts: 2, lastAttempted: '2026-02-02T00:00:00.000Z' });
  const status = hookStatus(hook(), [
    delivery({ projection: parks, lastDelivered: '2026-01-01T00:00:00.000Z' }),
    delivery({ projection: { name: 'Parks', version: 2 }, lastDelivered: '2026-02-01T00:00:00.000Z', pending: [failing] }),
    delivery({ projection: { name: 'VAT Rates', version: 1 }, lastDelivered: '2026-03-01T00:00:00.000Z', pending: [pending({ attempts: 10, exhausted: true })] }),
  ]);

  it('keeps the deliveries to the projection with that name and version', () => {
    expect(forProjection(status, parks)).toEqual({ ...status, deliveries: [status.deliveries[0]] });
    expect(report(forProjection(status, parks), READING)).toEqual({ state: 'idle', lastAttempt: '2026-01-01T00:00:00.000Z', notification: undefined, subscribers: 1, maxAttempts: 10 });
    expect(report(forProjection(status, { name: 'Parks', version: 2 }), READING)).toEqual({ state: 'failing', lastAttempt: '2026-02-02T00:00:00.000Z', notification: failing, subscribers: 1, maxAttempts: 10 });
  });

  it('keeps no deliveries for a projection the hook has not notified', () => {
    expect(report(forProjection(status, { name: 'Beaches', version: 1 }), READING)).toEqual({ state: 'idle', lastAttempt: null, notification: undefined, subscribers: 1, maxAttempts: 10 });
  });

  it('leaves a hook with no status without one', () => {
    expect(forProjection(undefined, parks)).toBeUndefined();
  });
});

describe('worstOf', () => {
  const working = hookStatus(hook(), [delivery({ pending: [pending()] })]);
  const failing = hookStatus(hook(), [delivery({ pending: [pending({ attempts: 1 })] })]);
  const failed = hookStatus(hook(), [delivery({ pending: [pending({ attempts: 10, exhausted: true })] })]);
  const late = hookStatus(hook(), [delivery({ pending: [pending({ scheduledFor: '2026-07-01T00:50:00.000Z' })] })]);

  it('is nothing while every hook is working', () => {
    expect(worstOf({ hooks: [working], ...READING })).toBeUndefined();
    expect(worstOf({ hooks: [], ...READING })).toBeUndefined();
  });

  it('is the worst state of any hook', () => {
    expect(worstOf({ hooks: [working, failing], ...READING })).toBe('failing');
    expect(worstOf({ hooks: [failing, working, failed], ...READING })).toBe('gave-up');
    expect(worstOf({ hooks: [working, late], ...READING })).toBe('overdue');
    expect(worstOf({ hooks: [late, failing], ...READING })).toBe('failing');
    expect(worstOf({ hooks: [working], ...failedPoll('2026-07-01T01:00:10.000Z') })).toBe('error');
  });
});

describe('worst', () => {
  it('picks the worst of the states that are marked, and nothing when none is', () => {
    expect(worst(['idle', 'overdue', 'scheduled'])).toBe('overdue');
    expect(worst(['overdue', 'failing', 'idle'])).toBe('failing');
    expect(worst(['failing', 'error'])).toBe('error');
    expect(worst(['error', 'gave-up', 'overdue'])).toBe('gave-up');
    expect(worst(['idle', 'scheduled'])).toBeUndefined();
    expect(worst([])).toBeUndefined();
  });
});

describe('troubled', () => {
  it('is true for every state that is marked, and only an overdue hook is left out of the logs', () => {
    const states = ['gave-up', 'error', 'failing', 'overdue', 'scheduled', 'idle'] as const;
    expect(states.filter(troubled)).toEqual(['gave-up', 'error', 'failing', 'overdue']);
    expect(states.filter(logged)).toEqual(['gave-up', 'error', 'failing']);
  });
});

describe('worstFirst', () => {
  it('orders given up, then errors, then failing, then overdue, then the rest as they were', () => {
    const states = ['idle', 'overdue', 'failing', 'scheduled', 'error', 'gave-up', 'idle', 'failing'] as const;
    const rows = states.map((state, index) => ({ state, index }));
    expect(worstFirst(rows).map(({ state, index }) => `${state} ${index}`)).toEqual(['gave-up 5', 'error 4', 'failing 2', 'failing 7', 'overdue 1', 'idle 0', 'scheduled 3', 'idle 6']);
  });
});
