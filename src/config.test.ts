import { afterEach, describe, expect, it, vi } from 'vitest';
import pkg from '../package.json';
import { APP_VERSION, normalizeServerUrl } from './config';

describe('normalizeServerUrl', () => {
  it('assumes http when no scheme is given', () => {
    expect(normalizeServerUrl('192.168.1.10:8096')).toBe('http://192.168.1.10:8096');
    expect(normalizeServerUrl('jellyfin.example.com', 'https:')).toBe('https://jellyfin.example.com');
    expect(normalizeServerUrl('http://jellyfin.example.com', 'https:')).toBe('http://jellyfin.example.com');
  });

  it('strips trailing slashes and the web UI path people tend to paste', () => {
    expect(normalizeServerUrl(' https://media.example.com/ ')).toBe('https://media.example.com');
    expect(normalizeServerUrl('https://example.com/jellyfin/web/')).toBe('https://example.com/jellyfin');
    expect(normalizeServerUrl('https://example.com/jellyfin/web/index.html')).toBe('https://example.com/jellyfin');
  });

  it('resolves a path against the page’s own address (proxy mode)', () => {
    expect(normalizeServerUrl('/jellyfin')).toBe(`${window.location.origin}/jellyfin`);
  });

  it('returns nothing for an empty address and throws for one that is not a URL', () => {
    expect(normalizeServerUrl('   ')).toBe('');
    expect(() => normalizeServerUrl('http://')).toThrow();
  });
});

describe('the container settings', () => {
  const load = async (config: unknown) => {
    vi.resetModules();
    window.JELLYFIED_CONFIG = config as typeof window.JELLYFIED_CONFIG;
    return (await import('./config')).runtimeConfig;
  };
  afterEach(() => {
    delete window.JELLYFIED_CONFIG;
  });

  it('name the server, and lock it', async () => {
    expect(await load({ serverUrl: '/jellyfin', lockServer: true })).toEqual({
      serverUrl: `${window.location.origin}/jellyfin`,
      lockServer: true,
    });
    expect((await load({ serverUrl: 'https://media.example' })).lockServer).toBe(false);
  });

  it('without a server leave the choice to the user, whatever else they say', async () => {
    expect(await load(undefined)).toEqual({ serverUrl: '', lockServer: false });
    expect(await load({ serverUrl: '', lockServer: true })).toEqual({ serverUrl: '', lockServer: false });
  });

  it('with an address that is not one still keep the user from picking another server', async () => {
    expect(await load({ serverUrl: 'http://', lockServer: true })).toEqual({ serverUrl: '', lockServer: true });
  });
});

describe('APP_VERSION', () => {
  it('is the version in package.json', () => {
    expect(APP_VERSION).toBe(pkg.version);
  });
});
