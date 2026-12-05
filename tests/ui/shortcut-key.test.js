import { describe, it, expect } from 'vitest';
import { shortcutKey, isPageZoomKey } from '../../src/ui/shortcut-key.js';

describe('shortcutKey', () => {
  it('uses a Latin e.key, lower-cased', () => {
    expect(shortcutKey({ key: 'z', code: 'KeyZ' })).toBe('z');
    expect(shortcutKey({ key: 'Z', code: 'KeyZ' })).toBe('z');
    expect(shortcutKey({ key: 'A', code: 'KeyA' })).toBe('a');
  });
  it('falls back to the physical key on a non-Latin layout (Hebrew)', () => {
    expect(shortcutKey({ key: 'ז', code: 'KeyZ' })).toBe('z');
    expect(shortcutKey({ key: 'ש', code: 'KeyA' })).toBe('a');
    expect(shortcutKey({ key: 'ט', code: 'KeyY' })).toBe('y');
  });
  it('prefers the layout letter on another Latin layout (AZERTY)', () => {
    expect(shortcutKey({ key: 'z', code: 'KeyW' })).toBe('z');
  });
  it('returns "" for non-letters', () => {
    expect(shortcutKey({ key: 'Escape', code: 'Escape' })).toBe('');
    expect(shortcutKey({ key: '1', code: 'Digit1' })).toBe('');
    expect(shortcutKey({ key: 'Control', code: 'ControlLeft' })).toBe('');
    expect(shortcutKey({ key: undefined, code: undefined })).toBe('');
  });
});

describe('isPageZoomKey', () => {
  it('matches Ctrl with =, +, -, 0 on the main row and numpad', () => {
    for (const [key, code] of [['=', 'Equal'], ['+', 'Equal'], ['-', 'Minus'], ['0', 'Digit0'], ['+', 'NumpadAdd'], ['-', 'NumpadSubtract'], ['0', 'Numpad0']]) {
      expect(isPageZoomKey({ ctrlKey: true, key, code })).toBe(true);
    }
  });
  it('ignores the keys without Ctrl, with Alt, and other Ctrl shortcuts', () => {
    expect(isPageZoomKey({ ctrlKey: false, key: '-', code: 'Minus' })).toBe(false);
    expect(isPageZoomKey({ ctrlKey: true, altKey: true, key: '0', code: 'Digit0' })).toBe(false);
    expect(isPageZoomKey({ ctrlKey: true, key: 'z', code: 'KeyZ' })).toBe(false);
  });
});
