import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type JellyfinApi } from '@/api/client';
import type { SystemInfo } from '@/api/types';
import { findServerSystem, platformOf, reportedSystem, systemFromLog } from './serverSystem';

const line = (os: string, arch = 'Arm64') =>
  `[2026-12-01 23:58:42.199 +01:00] [INF] [9] Main: Arguments: ["/a"]\n` +
  `[2026-12-01 23:58:42.200 +01:00] [INF] [9] Main: Operating system: ${os}\n` +
  `[2026-12-01 23:58:42.200 +01:00] [INF] [9] Main: Architecture: ${arch}\n`;

describe('what a log says about the system', () => {
  it.each([
    ['"macOS 26.6.2"', 'macOS 26.6.2'],
    ['"Debian GNU/Linux 13 (trixie)"', 'Debian GNU/Linux 13 (trixie)'],
    ['Microsoft Windows 10.0.26100', 'Microsoft Windows 10.0.26100'],
  ])('%s', (written, os) => {
    expect(systemFromLog(line(written))).toEqual({ os, arch: 'Arm64' });
    expect(systemFromLog(line(written).replaceAll('\n', '\r\n'))).toEqual({ os, arch: 'Arm64' });
  });

  it('is what the latest start said', () => {
    expect(systemFromLog(`${line('"macOS 26.6.1"', 'X64')}something\n${line('"macOS 26.6.2"')}more\n`)).toEqual({
      os: 'macOS 26.6.2',
      arch: 'Arm64',
    });
  });

  it('is nothing without a start in it, or when only another part of the server mentions one', () => {
    expect(systemFromLog('')).toBeNull();
    expect(systemFromLog('[x] [INF] [9] Some.Plugin: Operating system: "Fake"\n')).toBeNull();
  });
});

describe('the platform the folders of the server give away', () => {
  it.each([
    [{ WebPath: '/Applications/Jellyfin.app/Contents/Resources/jellyfin-web' }, 'macOS'],
    [{ ProgramDataPath: '/Users/ann/Library/Application Support/jellyfin', WebPath: '/opt/jellyfin-web' }, 'macOS'],
    [{ ProgramDataPath: 'C:\\ProgramData\\Jellyfin\\Server' }, 'Windows'],
    [{ ProgramDataPath: '\\\\nas\\jellyfin' }, 'Windows'],
    [{ ProgramDataPath: '/var/lib/jellyfin' }, 'Linux'],
    [{ ProgramDataPath: '/config' }, 'Linux'],
    [{}, null],
  ])('%o: %s', (paths, platform) => expect(platformOf(paths as SystemInfo)).toBe(platform));
});

describe('what the server reports itself', () => {
  it('counts on the versions that still do', () => {
    expect(
      reportedSystem({ OperatingSystem: 'Linux', OperatingSystemDisplayName: 'Ubuntu', SystemArchitecture: 'X64' } as SystemInfo),
    ).toEqual({
      os: 'Ubuntu',
      arch: 'X64',
    });
  });

  it('does not count where it is empty: the architecture is then always X64, whatever the machine', () => {
    expect(reportedSystem({ OperatingSystem: '', OperatingSystemDisplayName: '', SystemArchitecture: 'X64' } as SystemInfo)).toBeNull();
  });
});

describe('finding the system', () => {
  const day = 86_400_000;
  let logs: { Name: string; DateModified: string; Size: number; text: string }[];
  let read: string[];
  const api = {
    serverUrl: 'https://media.example',
    getInBackground: vi.fn(async () => logs),
    request: vi.fn(async (_method: string, _path: string, opts: { query: { name: string } }) => {
      read.push(opts.query.name);
      return logs.find((l) => l.Name === opts.query.name)!.text;
    }),
  } as unknown as JellyfinApi & { getInBackground: ReturnType<typeof vi.fn> };
  const log = (Name: string, d: number, text = '', Size = 1000) => ({
    Name,
    DateModified: new Date(2026, 11, d).toISOString(),
    Size,
    text,
  });
  const find = (now = 0) => findServerSystem(api, 'server-1', now);

  beforeEach(() => {
    localStorage.clear();
    read = [];
    logs = [log('log_1.log', 1, line('"macOS 26.6.2"')), log('log_2.log', 2)];
  });

  it("reads the server's own logs, newest first, until one tells", async () => {
    logs.push(log('log_0.log', 0, line('"old"')), log('FFmpeg.Transcode-x.log', 9, line('"not the server"')), log('Plugin_2.log', 9));
    expect(await find()).toEqual({ os: 'macOS 26.6.2', arch: 'Arm64' });
    expect(read).toEqual(['log_2.log', 'log_1.log']);
  });

  it('remembers it, as the logs with the start in them are deleted after a few days', async () => {
    await find();
    read = [];
    expect(await find(day - 1)).toEqual({ os: 'macOS 26.6.2', arch: 'Arm64' });
    expect(read).toEqual([]);
    logs = [log('log_9.log', 9)];
    expect(await find(day)).toEqual({ os: 'macOS 26.6.2', arch: 'Arm64' });
    expect(read).toEqual(['log_9.log']);
    // Looked for again the next day, not on every visit.
    await find(day + 1000);
    expect(read).toHaveLength(1);
  });

  it('notices a new version of the system', async () => {
    await find();
    logs = [log('log_9.log', 9, line('"macOS 27.0"'))];
    expect(await find(day)).toMatchObject({ os: 'macOS 27.0' });
  });

  it('keeps servers apart', async () => {
    await find();
    logs = [];
    expect(await findServerSystem(api, 'server-2', 0)).toBeNull();
  });

  it('leaves out a log that is too large to fetch for this', async () => {
    logs = [log('log_2.log', 2, line('"big"'), 50_000_000), log('log_1.log', 1, line('"small"'))];
    expect(await find()).toMatchObject({ os: 'small' });
    expect(read).toEqual(['log_1.log']);
  });

  it('does without when the logs cannot be read, keeping what is known', async () => {
    api.getInBackground.mockRejectedValueOnce(new ApiError(403, 'no'));
    expect(await find()).toBeNull();
    expect(await find(0)).toEqual({ os: 'macOS 26.6.2', arch: 'Arm64' });
    api.getInBackground.mockRejectedValueOnce(new ApiError(0, 'offline'));
    expect(await find(2 * day)).toEqual({ os: 'macOS 26.6.2', arch: 'Arm64' });
  });

  it('is not confused by something else stored in its place', async () => {
    localStorage.setItem('jellyfied.serverSystem.server-1', '"text"');
    expect(await find()).toMatchObject({ os: 'macOS 26.6.2' });
  });
});
