import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

const TICK = 1000;

type Load<T> = (previous: T | undefined, asked: boolean, wanted: () => boolean) => Promise<T>;

export function useRefreshing<T>(load: Load<T>, key: string, delayOf: (data: T) => number | undefined) {
  const read = useSignal<{ key: string; data: T } | undefined>(undefined);
  const busy = useSignal(false);
  const now = useSignal(Date.now());
  const due = useSignal<number | undefined>(undefined);
  const refresh = useRef(() => {});

  useEffect(() => {
    let current = true;
    let running = false;
    let queued = false;
    const start = (asked: boolean) => {
      queued = running;
      if (running) return;
      running = true;
      busy.value = true;
      const wanted = () => current && !queued;
      load(read.value?.key === key ? read.value.data : undefined, asked, wanted)
        .then((data) => {
          if (!wanted()) return;
          const delay = delayOf(data);
          now.value = Date.now();
          due.value = delay === undefined ? undefined : now.value + delay;
          read.value = { key, data };
        })
        .finally(() => {
          running = false;
          if (current && queued) start(true);
          else if (current) busy.value = false;
        });
    };
    const tick = () => {
      now.value = Date.now();
      if (document.visibilityState !== 'hidden' && !busy.value && due.value !== undefined && now.value >= due.value) start(false);
    };
    refresh.current = () => start(true);
    start(false);
    const timer = setInterval(tick, TICK);
    document.addEventListener('visibilitychange', tick);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [key]);

  return {
    data: read.value?.key === key ? read.value.data : undefined,
    busy: busy.value,
    now: now.value,
    seconds: due.value === undefined ? undefined : Math.max(0, Math.ceil((due.value - now.value) / TICK)),
    refresh: () => refresh.current(),
  };
}
