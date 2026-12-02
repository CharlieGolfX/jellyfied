import { beforeEach, describe, expect, it } from 'vitest';
import {
  addToWatchlist,
  getWatchlist,
  isFinished,
  parseWatchlist,
  pruneWatchlist,
  removeFromWatchlist,
  setWatchlist,
  supportsWatchlist,
  WATCHLIST_MAX,
} from './watchlist';

beforeEach(() => {
  localStorage.clear();
  setWatchlist([]);
});

describe('the watchlist', () => {
  it('puts what is added last first, once', () => {
    addToWatchlist('a');
    addToWatchlist('b');
    addToWatchlist('a');
    expect(getWatchlist()).toEqual(['a', 'b']);
    expect(JSON.parse(localStorage.getItem('jellyfied.watchlist')!)).toEqual(['a', 'b']);
  });

  it('takes things off', () => {
    addToWatchlist('a');
    addToWatchlist('b');
    removeFromWatchlist('a');
    expect(getWatchlist()).toEqual(['b']);
  });

  it('keeps the newest when it is full', () => {
    for (let i = 0; i < WATCHLIST_MAX + 5; i++) addToWatchlist(`i${i}`);
    expect(getWatchlist()).toHaveLength(WATCHLIST_MAX);
    expect(getWatchlist()[0]).toBe(`i${WATCHLIST_MAX + 4}`);
  });

  it('drops what is gone or watched, and leaves the rest in its order', () => {
    setWatchlist(['a', 'b', 'c', 'd']);
    pruneWatchlist(['b', 'd']);
    expect(getWatchlist()).toEqual(['a', 'c']);
  });

  it('reads only a list of ids', () => {
    expect(parseWatchlist('["a",3,"b","a"]')).toEqual(['a', 'b']);
    expect(parseWatchlist('{"a":1}')).toEqual([]);
    expect(parseWatchlist('nonsense')).toEqual([]);
    expect(parseWatchlist(null)).toEqual([]);
  });
});

describe('what goes on it', () => {
  it('is films, shows and episodes, not music or people', () => {
    expect(supportsWatchlist({ Type: 'Movie' })).toBe(true);
    expect(supportsWatchlist({ Type: 'Series' })).toBe(true);
    expect(supportsWatchlist({ Type: 'Episode' })).toBe(true);
    expect(supportsWatchlist({ Type: 'Video' })).toBe(true);
    expect(supportsWatchlist({ Type: 'MusicAlbum' })).toBe(false);
    expect(supportsWatchlist({ Type: 'Person' })).toBe(false);
  });

  it('is finished once it has been watched', () => {
    expect(isFinished({ Type: 'Movie', UserData: { Played: true } })).toBe(true);
    expect(isFinished({ Type: 'Movie', UserData: { Played: false } })).toBe(false);
    expect(isFinished({ Type: 'Series', UserData: { Played: true, UnplayedItemCount: 0 } })).toBe(true);
    expect(isFinished({ Type: 'Series', UserData: { Played: false, UnplayedItemCount: 3 } })).toBe(false);
  });
});
