import { describe, it, expect } from 'vitest';
import { createBatcher, makePlaceholder, settled, hasUnfinished } from '../../src/core/progressive.js';
import { canDragPin } from '../../src/ui/pins.js';
import { needsLargerHead, INITIAL_HEAD_BYTES, HEAD_BYTES } from '../../src/core/photo-meta.js';

function fakeClock() {
  let t = 1000;
  const timers = [];
  return {
    now: () => t,
    schedule(cb, delay) {
      const timer = { at: t + delay, cb, live: true };
      timers.push(timer);
      return () => { timer.live = false; };
    },
    advance(ms) {
      t += ms;
      for (const timer of timers) if (timer.live && timer.at <= t) { timer.live = false; timer.cb(); }
    },
  };
}

describe('createBatcher', () => {
  it('fires the first request at once and coalesces the rest to one per interval', () => {
    const c = fakeClock();
    let calls = 0;
    const b = createBatcher(() => calls++, 100, c);
    b.request();
    expect(calls).toBe(1);
    b.request(); b.request(); b.request();
    expect(calls).toBe(1);
    c.advance(99);
    expect(calls).toBe(1);
    c.advance(1);
    expect(calls).toBe(2);
    c.advance(500);
    expect(calls).toBe(2); // nothing pending
  });

  it('flush runs a pending update immediately and cancels the timer', () => {
    const c = fakeClock();
    let calls = 0;
    const b = createBatcher(() => calls++, 100, c);
    b.request(); b.request();
    expect(calls).toBe(1);
    b.flush();
    expect(calls).toBe(2);
    c.advance(1000);
    expect(calls).toBe(2);
  });

  it('flush with nothing pending does nothing; cancel drops a pending update', () => {
    const c = fakeClock();
    let calls = 0;
    const b = createBatcher(() => calls++, 100, c);
    b.flush();
    expect(calls).toBe(0);
    b.request(); b.request();
    b.cancel();
    c.advance(1000);
    expect(calls).toBe(1);
  });
});

describe('makePlaceholder', () => {
  it('builds a loading photo with every field empty', () => {
    expect(makePlaceholder('C:\\a', 'x.jpg')).toEqual({
      path: 'C:\\a\\x.jpg', name: 'x.jpg', size: null, mtimeMs: null, wallMs: null,
      offsetMin: null, gps: null, thumbUrl: null, loading: true,
    });
  });
});

describe('needsLargerHead', () => {
  it('is false only when both a date and a thumbnail were found', () => {
    expect(needsLargerHead({ wallMs: 1, thumbnail: new Uint8Array(1) })).toBe(false);
    expect(needsLargerHead({ wallMs: null, thumbnail: new Uint8Array(1) })).toBe(true);
    expect(needsLargerHead({ wallMs: 1, thumbnail: null })).toBe(true);
  });
  it('first read is 64 KB, the retry is the full head', () => {
    expect(INITIAL_HEAD_BYTES).toBe(64 * 1024);
    expect(HEAD_BYTES).toBe(256 * 1024);
  });
});

describe('unfinished photos', () => {
  const photos = [{ path: 'a', loading: true, gps: null }, { path: 'b', loading: false, gps: { lat: 1, lon: 2 } }];
  it('settled drops loading photos; hasUnfinished detects them', () => {
    expect(settled(photos).map(p => p.path)).toEqual(['b']);
    expect(hasUnfinished(photos)).toBe(true);
    expect(hasUnfinished(settled(photos))).toBe(false);
  });
  it('a loading photo cannot be pin-dragged', () => {
    const base = { busy: false, tagging: false };
    expect(canDragPin([{ path: 'a', loading: true, gps: { lat: 1, lon: 2 } }], { ...base, selected: new Set(['a']) })).toBe(false);
    expect(canDragPin(photos, { ...base, selected: new Set(['b']) })).toBe(true);
  });
});
