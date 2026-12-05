import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ExifTool } from '../../src/core/exiftool-protocol.js';
import exiftoolPath from './exiftool-path.js';

export const exe = () => resolve(exiftoolPath);

export function nodeTransport(exePath = exe()) {
  const child = spawn(exePath, ['-stay_open', 'True', '-@', '-'], { stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.setDefaultEncoding('utf8');
  const exits = []; let exited = false;
  const fire = reason => { if (exited) return; exited = true; exits.forEach(cb => cb(reason)); };
  child.on('exit', (code, signal) => fire(signal ? `signal ${signal}` : `exit code ${code}`));
  child.on('error', e => fire(`process error: ${e.message}`));
  child.stdin.on('error', e => fire(`stdin error: ${e.message}`));
  const out = [], err = [];
  createInterface({ input: child.stdout }).on('line', l => out.forEach(cb => cb(l)));
  createInterface({ input: child.stderr }).on('line', l => err.forEach(cb => cb(l)));
  return {
    write: text => child.stdin.write(text, 'utf8'),
    onStdout: cb => out.push(cb),
    onStderr: cb => err.push(cb),
    onExit: cb => exits.push(cb),
    kill: () => child.kill(),
  };
}

export const createNodeExifTool = exePath => new ExifTool(nodeTransport(exePath));

// Run ExifTool once with args passed via a UTF-8 argument file (argv would lose
// non-ANSI characters in paths on Windows).
export function runExifToolSync(args) {
  const dir = mkdtempSync(join(tmpdir(), 'tt-args-'));
  try {
    const argfile = join(dir, 'args.txt');
    writeFileSync(argfile, ['-charset', 'utf8', '-charset', 'filename=utf8', ...args].join('\n') + '\n', 'utf8');
    return execFileSync(exe(), ['-@', argfile], { maxBuffer: 256 * 1024 * 1024 }).toString('utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const readAllTags = path => JSON.parse(runExifToolSync(['-j', '-a', '-G1', '-b', path]))[0];
