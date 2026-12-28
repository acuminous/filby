export function createFetch(timeout) {
  return (url, { signal, ...init } = {}) => {
    const deadline = AbortSignal.timeout(timeout);
    return fetch(url, { ...init, signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
  };
}

export function twice(send) {
  return async (url, init = {}) => {
    try {
      const response = await send(url, init);
      if (response.status < 500) return response;
      await response.body?.cancel().catch(() => undefined);
    } catch (err) {
      if (err.name === 'TimeoutError' || init.signal?.aborted) throw err;
    }
    return send(url, init);
  };
}
