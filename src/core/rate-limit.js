// Serialises calls and starts each at least minIntervalMs after the previous start.
export function createRateLimiter(
  minIntervalMs,
  { now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {},
) {
  let tail = Promise.resolve();
  let lastStart = null;
  return (fn) => {
    const run = tail.then(async () => {
      if (lastStart !== null) {
        const wait = lastStart + minIntervalMs - now();
        if (wait > 0) await sleep(wait);
      }
      lastStart = now();
      return fn();
    });
    tail = run.catch(() => {});
    return run;
  };
}
