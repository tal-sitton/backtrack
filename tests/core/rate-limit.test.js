import { describe, it, expect } from 'vitest';
import { createRateLimiter } from '../../src/core/rate-limit.js';

function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { t += ms; } };
}

describe('createRateLimiter', () => {
  it('spaces calls 1 s apart', async () => {
    const clock = fakeClock();
    const limit = createRateLimiter(1000, clock);
    const starts = [];
    await Promise.all([1, 2, 3].map(() => limit(async () => { starts.push(clock.now()); })));
    expect(starts).toEqual([0, 1000, 2000]);
  });

  it('returns each call result', async () => {
    const limit = createRateLimiter(1000, fakeClock());
    const out = await Promise.all([limit(async () => 'a'), limit(async () => 'b')]);
    expect(out).toEqual(['a', 'b']);
  });

  it('does not block later calls after a rejection', async () => {
    const clock = fakeClock();
    const limit = createRateLimiter(1000, clock);
    const first = limit(async () => { throw new Error('boom'); });
    const second = limit(async () => clock.now());
    await expect(first).rejects.toThrow('boom');
    await expect(second).resolves.toBe(1000);
  });
});
