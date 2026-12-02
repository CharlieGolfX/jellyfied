import { describe, expect, it } from 'vitest';
import { gainToVolume, normalizationGain, parseNormalizationMode } from './normalization';

describe('gainToVolume', () => {
  it('turns a negative gain in dB into a volume factor', () => {
    expect(gainToVolume(-6)).toBeCloseTo(0.501, 3);
    expect(gainToVolume(-20)).toBeCloseTo(0.1, 5);
  });

  it('leaves the volume alone without a gain', () => {
    expect(gainToVolume(undefined)).toBe(1);
    expect(gainToVolume(null)).toBe(1);
    expect(gainToVolume(Number.NaN)).toBe(1);
  });

  it('never makes a track louder than the volume chosen', () => {
    expect(gainToVolume(4)).toBe(1);
  });

  it('keeps an absurd gain from silencing a track', () => {
    expect(gainToVolume(-200)).toBeCloseTo(gainToVolume(-30), 10);
  });
});

describe('normalizationGain', () => {
  const track = { Id: 't', NormalizationGain: -9 };

  it('uses the track gain in track mode', () => {
    expect(normalizationGain(track, 'track', -5)).toBe(-9);
  });

  it('prefers the album gain in album mode, falling back to the track gain', () => {
    expect(normalizationGain(track, 'album', -5)).toBe(-5);
    expect(normalizationGain(track, 'album', undefined)).toBe(-9);
  });

  it('applies nothing when switched off', () => {
    expect(normalizationGain(track, 'off', -5)).toBeUndefined();
  });
});

describe('parseNormalizationMode', () => {
  it('reads the stored mode, with track gain as the default', () => {
    expect(parseNormalizationMode('album')).toBe('album');
    expect(parseNormalizationMode('off')).toBe('off');
    expect(parseNormalizationMode(null)).toBe('track');
    expect(parseNormalizationMode('loud')).toBe('track');
  });
});
