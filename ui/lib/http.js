export function createFetch(timeout) {
  return (url, { signal, ...init } = {}) => {
    const deadline = AbortSignal.timeout(timeout);
    return fetch(url, { ...init, signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
  };
}
