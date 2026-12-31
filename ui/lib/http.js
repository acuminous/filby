export function createFetch(timeout) {
  return (url, { signal, ...init } = {}) => {
    const deadline = AbortSignal.timeout(timeout);
    return fetch(url, { ...init, signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
  };
}

export function twice(send, asking = () => undefined) {
  return async (url, init = {}) => {
    const started = Date.now();
    try {
      const response = await send(url, init);
      if (response.status < 500) return response;
      await response.body?.cancel().catch(() => undefined);
      asking({ status: response.status, elapsed: Date.now() - started });
    } catch (err) {
      if (err.name === 'TimeoutError' || init.signal?.aborted) throw err;
      asking({ err, elapsed: Date.now() - started });
    }
    return send(url, init);
  };
}
