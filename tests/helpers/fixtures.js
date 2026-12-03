import sharp from 'sharp';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { runExifToolSync } from './exiftool-node.js';

const solid = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 90, g: 140, b: 200 } } }).jpeg();

export async function makeFixtureJpeg(dir, name, { gps, noDate, xmpGps, orientation } = {}) {
  const path = join(dir, name);
  const thumb = join(dir, `.thumb-${process.pid}-${Math.random().toString(36).slice(2)}.jpg`);
  await solid(320, 240).toFile(path);
  await solid(160, 120).toFile(thumb);
  try {
    runExifToolSync([
      '-Make=TestCam', '-Model=TC-1',
      ...(noDate ? [] : ['-DateTimeOriginal=2024:05:01 11:15:00', '-OffsetTimeOriginal=+01:00']),
      '-ISO=200', '-Artist=Test', '-XMP:Rating=4', '-IPTC:Keywords=lisbon',
      `-ThumbnailImage<=${thumb}`,
      ...(gps ? ['-GPSLatitude=38.6916', '-GPSLatitudeRef=N', '-GPSLongitude=9.216', '-GPSLongitudeRef=W'] : []),
      ...(orientation ? [`-Orientation#=${orientation}`] : []),
      ...(xmpGps ? ['-XMP:GPSLatitude=10.5', '-XMP:GPSLongitude=20.25'] : []),
      '-overwrite_original', path,
    ]);
  } finally { rmSync(thumb, { force: true }); }
  return path;
}
