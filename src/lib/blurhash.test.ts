import { describe, expect, it } from 'vitest';
import { decodeBlurHash } from './blurhash';

describe('decodeBlurHash', () => {
  it('draws a hash with one component as one flat colour', () => {
    // "00" = 1×1 components, then the average colour #ff8000 in base 83.
    const value = (0xff << 16) | (0x80 << 8);
    const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
    let text = '';
    for (let v = value, i = 0; i < 4; i++, v = Math.floor(v / 83)) text = digits[v % 83] + text;
    const pixels = decodeBlurHash(`00${text}`, 2, 2)!;
    expect(Array.from(pixels.slice(0, 4))).toEqual([255, 128, 0, 255]);
    expect(Array.from(pixels.slice(12, 16))).toEqual([255, 128, 0, 255]);
  });

  it('decodes a hash with several components to opaque pixels that differ across the image', () => {
    // The example from the BlurHash project: 4×3 components.
    const pixels = decodeBlurHash('LEHV6nWB2yk8pyo0adR*.7kCMdnj', 8, 6)!;
    expect(pixels).toHaveLength(8 * 6 * 4);
    expect(pixels.filter((_, i) => i % 4 === 3).every((a) => a === 255)).toBe(true);
    expect(Array.from(pixels.slice(0, 3))).not.toEqual(Array.from(pixels.slice(-4, -1)));
  });

  // Grey (#808080, "UOT+": 0x808080 in base 83) with one wave in it, as strong as a hash can say ("~": 83/166).
  // Grey is 0.2159 in linear light and the wave adds 0.5 at its start: 0.7159, which is 220 in sRGB.
  const grey = (() => {
    const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
    let text = '';
    for (let v = 0x808080, i = 0; i < 4; i++, v = Math.floor(v / 83)) text = digits[v % 83] + text;
    return {
      text,
      wave: (r: number, g: number, b: number) => digits[Math.floor((r * 361 + g * 19 + b) / 83)] + digits[(r * 361 + g * 19 + b) % 83],
    };
  })();
  const channel = (pixels: Uint8ClampedArray, c: number) => Array.from(pixels).filter((_, i) => i % 4 === c);

  it.each([
    ['red', 0, grey.wave(18, 9, 9)],
    ['green', 1, grey.wave(9, 18, 9)],
    ['blue', 2, grey.wave(9, 9, 18)],
  ])('draws a wave of %s across', (_name, c, wave) => {
    const pixels = decodeBlurHash(`1~${grey.text}${wave}`, 2, 2)!;
    for (const other of [0, 1, 2]) expect(channel(pixels, other)).toEqual(other === c ? [220, 128, 220, 128] : [128, 128, 128, 128]);
  });

  it('draws a wave downwards, and one that makes it darker', () => {
    expect(channel(decodeBlurHash(`9~${grey.text}${grey.wave(18, 9, 9)}`, 2, 2)!, 0)).toEqual([220, 220, 128, 128]);
    // Darker than black is black.
    expect(channel(decodeBlurHash(`1~${grey.text}${grey.wave(0, 9, 9)}`, 2, 1)!, 0)).toEqual([0, 128]);
  });

  it('refuses a hash with a letter that is none of its own anywhere in it', () => {
    const hash = `1~${grey.text}${grey.wave(18, 9, 9)}`;
    for (let i = 0; i < hash.length; i++) expect(decodeBlurHash(`${hash.slice(0, i)} ${hash.slice(i + 1)}`, 2, 2), `at ${i}`).toBeNull();
  });

  it('refuses text that is not a hash', () => {
    expect(decodeBlurHash('', 4, 4)).toBeNull();
    expect(decodeBlurHash('not a hash!', 4, 4)).toBeNull();
    expect(decodeBlurHash('LEHV6nWB2yk8pyo0adR*.7kCMdn', 4, 4)).toBeNull();
  });
});
