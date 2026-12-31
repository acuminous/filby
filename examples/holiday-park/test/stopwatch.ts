const TICK = 100;
const STALL = 1000;

export function stopwatch(timeout: number, onExpired: () => void = () => {}) {
  let last = performance.now();
  let ran = 0;

  const expired = () => {
    const now = performance.now();
    const gap = now - last;
    last = now;
    if (gap <= STALL) ran += gap;
    return ran >= timeout;
  };

  const timer = setInterval(() => {
    if (!expired()) return;
    clearInterval(timer);
    onExpired();
  }, TICK);

  return { expired, stop: () => clearInterval(timer) };
}

export function limited<T>(timeout: number, describe: () => string, fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const watch = stopwatch(timeout, () => reject(new Error(`Not finished after running for ${timeout}ms\n${describe()}`)));
    fn()
      .then(resolve, reject)
      .finally(() => watch.stop());
  });
}
