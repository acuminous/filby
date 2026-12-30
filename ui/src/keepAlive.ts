import { useEffect } from 'preact/hooks';

import { idleSeconds } from './activity';
import { getUser } from './api/drivers';

export function useKeepAlive(driver: string | undefined, interval: number | undefined) {
  useEffect(() => {
    if (!driver || !interval) return;
    const timer = setInterval(() => {
      if (idleSeconds() * 1000 <= interval) getUser(driver).catch(() => {});
    }, interval);
    return () => clearInterval(timer);
  }, [driver, interval]);
}
