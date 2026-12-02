import { describe, expect, it } from 'vitest';
import { looksLikeTv, parseSpatialMode, spatialNavWanted } from './mode';

describe('arrow-key navigation', () => {
  it('knows televisions, TV sticks and consoles by their browser', () => {
    expect(looksLikeTv('Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) AppleWebKit/537.36')).toBe(true);
    expect(looksLikeTv('Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36')).toBe(true);
    expect(looksLikeTv('Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7233) AppleWebKit/537.36')).toBe(true);
    expect(looksLikeTv('Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) AppleWebKit/537.36')).toBe(true);
    expect(looksLikeTv('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15')).toBe(false);
    expect(looksLikeTv('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile')).toBe(false);
  });

  it('is on by itself for TVs, the Android app and gamepads, and otherwise as chosen', () => {
    const desktop = { tv: false, nativeApp: false, gamepad: false };
    expect(spatialNavWanted('auto', desktop)).toBe(false);
    expect(spatialNavWanted('auto', { ...desktop, tv: true })).toBe(true);
    expect(spatialNavWanted('auto', { ...desktop, nativeApp: true })).toBe(true);
    expect(spatialNavWanted('auto', { ...desktop, gamepad: true })).toBe(true);
    expect(spatialNavWanted('on', desktop)).toBe(true);
    expect(spatialNavWanted('off', { tv: true, nativeApp: true, gamepad: true })).toBe(false);
  });

  it('reads the stored choice, automatic by default', () => {
    expect(parseSpatialMode('on')).toBe('on');
    expect(parseSpatialMode('off')).toBe('off');
    expect(parseSpatialMode(null)).toBe('auto');
    expect(parseSpatialMode('sideways')).toBe('auto');
  });
});
