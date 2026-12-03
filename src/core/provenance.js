// Records how each photo got its location, keyed by path|size|mtime.

export function fileKey({ path, size, mtimeMs }) {
  return `${path}|${size}|${mtimeMs}`;
}

export class Provenance {
  constructor(data = {}) {
    this.entries = new Map(Object.entries(data));
  }

  get(file) {
    return this.entries.get(fileKey(file));
  }

  set(file, patch) {
    const key = fileKey(file);
    const next = { ...this.entries.get(key), ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    if (Object.keys(next).length) this.entries.set(key, next);
    else this.entries.delete(key);
  }

  delete(file) {
    this.entries.delete(fileKey(file));
  }

  rekey(oldFile, newFile) {
    const oldKey = fileKey(oldFile);
    const entry = this.entries.get(oldKey);
    if (entry === undefined) return;
    this.entries.delete(oldKey);
    this.entries.set(fileKey(newFile), entry);
  }

  toJSON() {
    return Object.fromEntries(this.entries);
  }
}

export function locationSource(photo, entry) {
  const source = entry?.source;
  if (photo.gps) return source === 'timeline' || source === 'manual' ? source : 'pre-existing';
  return source === 'removed' ? 'removed' : 'none';
}

export function statusColor(source) {
  switch (source) {
    case 'timeline':
    case 'pre-existing': return 'green';
    case 'manual': return 'blue';
    case 'removed': return 'red';
    default: return 'grey';
  }
}
