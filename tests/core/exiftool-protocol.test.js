import { describe, test, expect } from 'vitest';
import { ExifTool, gpsWriteArgs } from '../../src/core/exiftool-protocol.js';

function fakeTransport() {
  const t = { written: [], out: [], err: [], exit: [], killed: false };
  t.write = text => t.written.push(text);
  t.onStdout = cb => t.out.push(cb);
  t.onStderr = cb => t.err.push(cb);
  t.onExit = cb => t.exit.push(cb);
  t.kill = () => { t.killed = true; };
  t.stdout = l => t.out.forEach(cb => cb(l));
  t.stderr = l => t.err.forEach(cb => cb(l));
  t.die = reason => t.exit.forEach(cb => cb(reason));
  return t;
}

const tick = () => new Promise(r => setTimeout(r, 0));

describe('ExifTool protocol (fake transport)', () => {
  test('sends args, -echo4 marker and -execute; resolves only after both ready markers', async () => {
    const t = fakeTransport(); const et = new ExifTool(t);
    let done = false;
    const p = et.run(['-a', 'f.jpg']).then(r => { done = true; return r; });
    await tick();
    expect(t.written[0]).toBe('-a\nf.jpg\n-echo4\n{errdone1}\n-execute1\n');
    t.stdout('hello'); t.stdout('{ready1}');
    await tick();
    expect(done).toBe(false);
    t.stderr('warn'); t.stderr('{errdone1}');
    expect(await p).toEqual({ stdout: 'hello', stderr: 'warn' });
  });

  test('stderr markers may arrive before the stdout ready line', async () => {
    const t = fakeTransport(); const et = new ExifTool(t);
    const p = et.run(['x']);
    await tick();
    t.stderr('e1'); t.stderr('{errdone1}'); t.stdout('o'); t.stdout('{ready1}');
    expect(await p).toEqual({ stdout: 'o', stderr: 'e1' });
  });

  test('exit mid-command rejects it and later runs reject immediately', async () => {
    const t = fakeTransport(); const et = new ExifTool(t);
    const p1 = et.run(['a']);
    const p2 = et.run(['b']);
    await tick();
    t.die('exit code 1');
    await expect(p1).rejects.toThrow(/exit code 1/);
    await expect(p2).rejects.toThrow(/exited/);
    await expect(et.run(['c'])).rejects.toThrow(/exited/);
    await et.close();
  });

  test('run after close rejects; close waits for exit', async () => {
    const t = fakeTransport(); const et = new ExifTool(t);
    const c = et.close();
    await tick();
    expect(t.written.at(-1)).toBe('-stay_open\nFalse\n');
    expect(t.killed).toBe(false);
    t.die('exit code 0');
    await c;
    expect(t.killed).toBe(false);
    await expect(et.run(['a'])).rejects.toThrow(/closed/);
  });

  test('close kills if the process does not exit in time', async () => {
    const t = fakeTransport(); const et = new ExifTool(t, { closeTimeoutMs: 20 });
    await et.close();
    expect(t.killed).toBe(true);
  });
});

describe('gpsWriteArgs', () => {
  test('builds EXIF-only GPS args with hemisphere refs', () => {
    const a = gpsWriteArgs('f.jpg', -33.5, -70.25);
    expect(a).toContain('-EXIF:GPSLatitude=33.5');
    expect(a).toContain('-EXIF:GPSLatitudeRef=S');
    expect(a).toContain('-EXIF:GPSLongitude=70.25');
    expect(a).toContain('-EXIF:GPSLongitudeRef=W');
    expect(a[a.length - 1]).toBe('f.jpg');
  });
  test('accepts the limits', () => {
    expect(() => gpsWriteArgs('f.jpg', 90, 180)).not.toThrow();
    expect(() => gpsWriteArgs('f.jpg', -90, -180)).not.toThrow();
  });
  test.each([
    [NaN, 0], [0, NaN], [Infinity, 0], [0, -Infinity], [200, 0], [-90.0001, 0], [0, 180.5], [undefined, 0], ['12', 0], [null, 0],
  ])('rejects lat=%s lon=%s', (lat, lon) => {
    expect(() => gpsWriteArgs('f.jpg', lat, lon)).toThrow(/Invalid location/);
  });
});
