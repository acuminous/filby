export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const EMPTY = [101, 204, 205, 304];

export class TimedOut extends Error {}

export function twice(send: Fetch): Fetch {
  return async (url, init) => {
    try {
      const response = await send(url, init);
      if (response.status < 500) return response;
    } catch (error) {
      if (error instanceof TimedOut) throw error;
    }
    return send(url, init);
  };
}

export function createFetch(timeout: number): Fetch {
  return async (url, init = {}) => {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
      const body = await response.arrayBuffer();
      return new Response(EMPTY.includes(response.status) ? null : body, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (error) {
      if ((error as Error).name !== 'TimeoutError') throw error;
      throw new TimedOut(`GitHub did not answer a request to ${new URL(url).pathname} within ${timeout / 1000}s`);
    }
  };
}
