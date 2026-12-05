import { Command } from '@tauri-apps/plugin-shell';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ExifTool } from '../core/exiftool-protocol.js';
import { createLineSplitter } from '../core/line-splitter.js';

const CLOSE_TIMEOUT_MS = 3000;

async function spawnTransport() {
  const cmd = Command.sidecar('binaries/backtrack-exiftool', ['-stay_open', 'True', '-@', '-'], { encoding: 'utf-8' });
  const out = [], err = [], exits = [];
  let exited = false;
  const fire = reason => { if (exited) return; exited = true; exits.forEach(cb => cb(reason)); };
  const outSplit = createLineSplitter(l => out.forEach(cb => cb(l)));
  const errSplit = createLineSplitter(l => err.forEach(cb => cb(l)));
  cmd.stdout.on('data', outSplit);
  cmd.stderr.on('data', errSplit);
  cmd.on('close', ({ code, signal }) => fire(signal != null ? `signal ${signal}` : `exit code ${code}`));
  cmd.on('error', e => fire(`process error: ${e}`));
  const child = await cmd.spawn();
  return {
    isDead: () => exited,
    write: text => { child.write(text).catch(e => { fire(`stdin error: ${e?.message ?? e}`); child.kill().catch(() => {}); }); },
    onStdout: cb => out.push(cb),
    onStderr: cb => err.push(cb),
    onExit: cb => exits.push(cb),
    kill: () => { child.kill().catch(() => {}); },
  };
}

let current = null; // { transport, tool }
let starting = null;

// Lazy singleton; starts a fresh process if the previous one died.
export async function getExifTool() {
  if (current && !current.transport.isDead()) return current.tool;
  starting ??= (async () => {
    try {
      const transport = await spawnTransport();
      const tool = new ExifTool(transport, { closeTimeoutMs: CLOSE_TIMEOUT_MS });
      current = { transport, tool };
      return tool;
    } finally {
      starting = null;
    }
  })();
  return starting;
}

// Ends the ExifTool process on window close, waiting at most the protocol's timeout.
export function closeExifToolOnWindowClose() {
  getCurrentWindow().onCloseRequested(async () => {
    const c = current;
    current = null;
    if (!c || c.transport.isDead()) return;
    await Promise.race([
      c.tool.close().catch(() => {}),
      new Promise(r => setTimeout(r, CLOSE_TIMEOUT_MS + 500)),
    ]);
  });
}
