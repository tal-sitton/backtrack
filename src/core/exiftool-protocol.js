// ExifTool `-stay_open` protocol and GPS-only argument builders.
// Pure: talks only to an injected Transport
// { write(text), onStdout(cb(line)), onStderr(cb(line)), onExit?(cb(reason)), kill() }.

const COMMON = ['-charset', 'filename=utf8', '-overwrite_original', '-P'];

const validCoord = (v, max) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;

// The EXIF group is named explicitly so XMP (or other) GPS tags are never touched.
// Throws on an out-of-range or non-numeric location: ExifTool would otherwise write half of it.
export function gpsWriteArgs(path, lat, lon) {
  if (!validCoord(lat, 90) || !validCoord(lon, 180)) throw new Error(`Invalid location (${lat}, ${lon})`);
  return [...COMMON,
    `-EXIF:GPSLatitude=${Math.abs(lat)}`, `-EXIF:GPSLatitudeRef=${lat < 0 ? 'S' : 'N'}`,
    `-EXIF:GPSLongitude=${Math.abs(lon)}`, `-EXIF:GPSLongitudeRef=${lon < 0 ? 'W' : 'E'}`,
    '-EXIF:GPSMapDatum=WGS-84', path];
}

export function gpsRemoveArgs(path) {
  return [...COMMON,
    '-EXIF:GPSLatitude=', '-EXIF:GPSLatitudeRef=', '-EXIF:GPSLongitude=', '-EXIF:GPSLongitudeRef=',
    '-EXIF:GPSMapDatum=', path];
}

export const writeSucceeded = ({ stdout }) => /\b1 image files updated\b/.test(stdout);

export class ExifTool {
  constructor(transport, { closeTimeoutMs = 3000 } = {}) {
    this.transport = transport;
    this.closeTimeoutMs = closeTimeoutMs;
    this.seq = 0;
    this.chain = Promise.resolve();
    this.current = null; // { n, stdout, stderr, gotReady, gotErrDone, resolve, reject }
    this.dead = null;    // Error once the process has exited or close() was called
    this.exited = false;
    this.exitWaiters = [];
    transport.onStdout(line => this.#onStdout(line));
    transport.onStderr(line => this.#onStderr(line));
    transport.onExit?.(reason => this.#onExit(reason));
  }

  #finishIfDone() {
    const c = this.current;
    if (c && c.gotReady && c.gotErrDone) {
      this.current = null;
      c.resolve({ stdout: c.stdout.join('\n'), stderr: c.stderr.join('\n') });
    }
  }

  #onStdout(line) {
    const c = this.current;
    if (!c) return;
    if (line === `{ready${c.n}}`) c.gotReady = true; else c.stdout.push(line);
    this.#finishIfDone();
  }

  #onStderr(line) {
    const c = this.current;
    if (!c) return;
    if (line === `{errdone${c.n}}`) c.gotErrDone = true; else c.stderr.push(line);
    this.#finishIfDone();
  }

  #onExit(reason) {
    this.exited = true;
    this.dead ??= new Error(`ExifTool exited (${reason})`);
    const c = this.current;
    this.current = null;
    c?.reject(new Error(`ExifTool exited during command (${reason})`));
    this.exitWaiters.splice(0).forEach(f => f());
  }

  run(args) {
    if (this.dead) return Promise.reject(this.dead);
    const job = () => new Promise((resolve, reject) => {
      if (this.dead) return reject(this.dead);
      const n = ++this.seq;
      this.current = { n, stdout: [], stderr: [], gotReady: false, gotErrDone: false, resolve, reject };
      try {
        this.transport.write([...args, '-echo4', `{errdone${n}}`].join('\n') + `\n-execute${n}\n`);
      } catch (e) { this.current = null; reject(e); }
    });
    const p = this.chain.then(job);
    this.chain = p.catch(() => {});
    return p;
  }

  async close() {
    this.dead ??= new Error('ExifTool is closed');
    await this.chain;
    if (this.exited) return;
    const exit = new Promise(r => this.exitWaiters.push(r));
    this.transport.write('-stay_open\nFalse\n');
    let timer;
    const timeout = new Promise(r => { timer = setTimeout(() => r('timeout'), this.closeTimeoutMs); });
    const result = await Promise.race([exit, timeout]);
    clearTimeout(timer);
    if (result === 'timeout') this.transport.kill();
  }
}
