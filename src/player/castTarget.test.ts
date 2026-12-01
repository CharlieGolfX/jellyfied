import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JellyfinApi } from '@/api/client';
import { getCastTarget, sendRemotePlay, setCastTarget } from './castTarget';

const tv = { sessionId: 's1', deviceName: 'TV', client: 'Jellyfin Android TV', userName: 'demo' };

describe('the device playback is sent to', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.resetModules();
  });

  it('is kept over a reload of the tab, until it is let go', async () => {
    setCastTarget(tv);
    expect(getCastTarget()).toEqual(tv);
    expect((await import('./castTarget')).getCastTarget()).toEqual(tv);
    setCastTarget(null);
    vi.resetModules();
    expect((await import('./castTarget')).getCastTarget()).toBeNull();
  });

  it.each(['{broken', 'null', '{"deviceName":"TV"}'])('is nothing when %s was stored', async (stored) => {
    sessionStorage.setItem('jellyfied.castTarget', stored);
    expect((await import('./castTarget')).getCastTarget()).toBeNull();
  });
});

describe('sendRemotePlay', () => {
  const post = vi.fn(async () => undefined);
  const api = { post } as unknown as JellyfinApi;
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `i${i}`);
  beforeEach(() => post.mockClear());

  it('plays the items from the one that was picked', async () => {
    await sendRemotePlay(api, tv, ['a', 'b', 'c'], { startIndex: 1, startPositionTicks: 70 });
    expect(post).toHaveBeenCalledWith('/Sessions/s1/Playing', undefined, {
      playCommand: 'PlayNow',
      itemIds: ['a', 'b', 'c'],
      startIndex: 1,
      startPositionTicks: 70,
    });
  });

  it('sends the hundred items from the picked one on of a longer list, which is then the first', async () => {
    await sendRemotePlay(api, tv, ids(250), { command: 'PlayNext', startIndex: 120 });
    expect(post).toHaveBeenCalledWith('/Sessions/s1/Playing', undefined, {
      playCommand: 'PlayNext',
      itemIds: ids(250).slice(120, 220),
      startIndex: 0,
      startPositionTicks: undefined,
    });
  });

  it('leaves a list of exactly a hundred whole', async () => {
    await sendRemotePlay(api, tv, ids(100), { startIndex: 99 });
    expect(post).toHaveBeenCalledWith(expect.anything(), undefined, expect.objectContaining({ itemIds: ids(100), startIndex: 99 }));
  });
});
