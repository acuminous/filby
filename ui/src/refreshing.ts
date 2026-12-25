import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

export const REFRESH_INTERVAL = 60000;

const TICK = 1000;

export function useRefreshing<T>(load: () => Promise<T>, key: string) {
  const read = useSignal<{ key: string; data: T } | undefined>(undefined);
  const busy = useSignal(false);
  const now = useSignal(Date.now());
  const due = useSignal(Date.now() + REFRESH_INTERVAL);
  const refresh = useRef(() => {});

  useEffect(() => {
    let current = true;
    const start = () => {
      now.value = Date.now();
      due.value = now.value + REFRESH_INTERVAL;
      busy.value = true;
      load()
        .then((data) => {
          if (current) read.value = { key, data };
        })
        .finally(() => {
          if (current) busy.value = false;
        });
    };
    const tick = () => {
      now.value = Date.now();
      if (document.visibilityState !== 'hidden' && !busy.value && now.value >= due.value) start();
    };
    refresh.current = start;
    start();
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
    seconds: Math.max(0, Math.ceil((due.value - now.value) / TICK)),
    refresh: () => refresh.current(),
  };
}
