import { describe, it, expect } from 'vitest';
import { createLineSplitter } from '../../src/core/line-splitter.js';

function collect() {
  const lines = [];
  return { lines, split: createLineSplitter(l => lines.push(l)) };
}

describe('createLineSplitter', () => {
  it('emits several lines from one chunk', () => {
    const { lines, split } = collect();
    split('a\nb\nc\n');
    expect(lines).toEqual(['a', 'b', 'c']);
  });
  it('joins a line split across chunks', () => {
    const { lines, split } = collect();
    split('hel'); split('lo\nwor'); split('ld\n');
    expect(lines).toEqual(['hello', 'world']);
  });
  it('strips CRLF, including a CR/LF pair split across chunks', () => {
    const { lines, split } = collect();
    split('a\r\nb\r'); split('\nc\r\n');
    expect(lines).toEqual(['a', 'b', 'c']);
  });
  it('holds a trailing partial line until its newline arrives', () => {
    const { lines, split } = collect();
    split('done\npartial');
    expect(lines).toEqual(['done']);
    split('\n');
    expect(lines).toEqual(['done', 'partial']);
  });
  it('keeps empty lines', () => {
    const { lines, split } = collect();
    split('a\n\nb\n');
    expect(lines).toEqual(['a', '', 'b']);
  });
});
