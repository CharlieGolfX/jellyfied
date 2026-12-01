import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateId, getDeviceName, isChromium, isSafari } from './device';

const agent = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('getDeviceName', () => {
  it.each([
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      'Safari on macOS',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      'Chrome on Windows',
    ],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36 Edg/140.0', 'Edge on Windows'],
    ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36 OPR/120.0', 'Opera on Linux'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0', 'Firefox on Linux'],
    ['Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36', 'Chrome on Android'],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
      'Safari on iOS',
    ],
    ['something else', 'Browser'],
  ])('%s', (ua, name) => {
    agent(ua);
    expect(getDeviceName()).toBe(name);
  });
});

describe('the browser engine', () => {
  it('tells Safari from the browsers that only say they are', () => {
    agent('Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15');
    expect([isSafari(), isChromium()]).toEqual([true, false]);
    vi.restoreAllMocks();
    agent('Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36');
    expect([isSafari(), isChromium()]).toEqual([false, true]);
  });
});

describe('the device id', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('stays the same from one visit to the next', async () => {
    const first = (await import('./device')).getDeviceId();
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    vi.resetModules();
    expect((await import('./device')).getDeviceId()).toBe(first);
  });

  it('stays the same during a visit even when it cannot be stored', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const { getDeviceId } = await import('./device');
    expect(getDeviceId()).toBe(getDeviceId());
  });

  it('can be made on plain http, where randomUUID is missing', () => {
    vi.stubGlobal('isSecureContext', false);
    const ids = [generateId(), generateId()];
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(ids[0]).not.toBe(ids[1]);
  });
});
