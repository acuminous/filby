import { setTimeout as sleep } from 'node:timers/promises';

const TICK = 100;
const STALL = 1000;
const REPORT_TIMEOUT = 2000;

let defaultReport = () => '';

async function until(predicate, { timeout = 5000, interval = 20, report = defaultReport } = {}) {
  const wait = stopwatch(timeout);
  try {
    for (;;) {
      if (await predicate()) return;
      if (wait.expired()) throw new Error(await explain(`Condition not met within ${timeout}ms`, wait, report));
      await sleep(interval);
    }
  } finally {
    wait.stop();
  }
}

function once(filby, event, { timeout = 5000, report = defaultReport } = {}) {
  return new Promise((resolve, reject) => {
    const wait = stopwatch(timeout, async () => reject(new Error(await explain(`${event} not received within ${timeout}ms`, wait, () => report(filby)))));
    filby.subscribe(event, (payload) => {
      wait.stop();
      resolve(payload);
    });
  });
}

function reportNotifications(filby) {
  defaultReport = (instance = filby) => describeNotifications(filby, instance);
}

function stopwatch(timeout, onExpired = () => {}) {
  const started = new Date();
  let last = performance.now();
  let ran = 0;
  let stalled = 0;
  let longest = 0;

  const tick = () => {
    const now = performance.now();
    const gap = now - last;
    last = now;
    longest = Math.max(longest, gap);
    if (gap > STALL) stalled += gap;
    else ran += gap;
  };

  const timer = setInterval(() => {
    tick();
    if (ran < timeout) return;
    clearInterval(timer);
    onExpired();
  }, TICK);

  return {
    expired() {
      tick();
      return ran >= timeout;
    },
    stop() {
      clearInterval(timer);
    },
    summary() {
      return `Waited from ${started.toISOString()} to ${new Date().toISOString()} by the host's clock. The process ran for ${Math.round(ran)}ms and stalled for ${Math.round(stalled)}ms. The longest gap between checks of the time was ${Math.round(longest)}ms.`;
    },
  };
}

async function explain(message, wait, report) {
  const summary = wait.summary();
  const answered = new AbortController();
  const details = await Promise.race([
    Promise.resolve()
      .then(() => report())
      .catch((error) => `The report failed: ${error.message}`),
    sleep(REPORT_TIMEOUT, `The report did not answer within ${REPORT_TIMEOUT}ms`, { signal: answered.signal }).catch(() => {}),
  ]);
  answered.abort();
  return [message, summary, details].filter(Boolean).join('\n');
}

async function describeNotifications(filby, instance) {
  const status = await instance.getNotificationStatus().then(JSON.stringify, (error) => `not available: ${error.message}`);
  const asked = new Date();
  const { time, notifications } = await filby.withTransaction(async (tx) => {
    const { rows: [time] } = await tx.query('SELECT now() AS now, clock_timestamp() AS clock');
    const { rows: notifications } = await tx.query('SELECT n.id, h.name AS hook, n.projection_name, n.projection_version, n.status, n.attempts, n.scheduled_for, n.last_attempted, n.last_error FROM fby_notification n INNER JOIN fby_hook h ON h.id = n.hook_id ORDER BY n.id');
    return { time, notifications };
  });
  return [
    `The host's clock read ${asked.toISOString()} when the database's now() was ${time.now.toISOString()} and its clock_timestamp() was ${time.clock.toISOString()}.`,
    `The host's clock less the database's was ${asked.getTime() - time.clock.getTime()}ms.`,
    notifications.length === 0 ? 'There were no notifications.' : 'The notifications were:',
    ...notifications.map(describeNotification),
    `The notification status of the instance was ${status}`,
  ].join('\n');
}

function describeNotification({ id, hook, projection_name, projection_version, status, attempts, scheduled_for, last_attempted, last_error }) {
  const error = last_error === null ? null : last_error.split('\n')[0];
  return `  id=${id} hook='${hook}' projection='${projection_name} v${projection_version}' status=${status} attempts=${attempts} scheduled_for=${iso(scheduled_for)} last_attempted=${iso(last_attempted)} last_error=${JSON.stringify(error)}`;
}

function iso(date) {
  return date === null ? null : date.toISOString();
}

export { until, once, reportNotifications };
