import { beforeEach, describe, expect, it } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { buildNotifications, getNotificationsSeen, markNotificationsSeen, seenSince, unreadCount } from './notifications';

const ep = (Id: string, SeriesId: string, DateCreated: string, patch: Partial<BaseItemDto> = {}) =>
  ({ Id, Type: 'Episode', SeriesId, SeriesName: `Show ${SeriesId}`, DateCreated, UserData: { Played: false }, ...patch }) as BaseItemDto;
const album = (Id: string, DateCreated: string) =>
  ({ Id, Type: 'MusicAlbum', Name: `Album ${Id}`, AlbumArtist: 'The Band', DateCreated }) as BaseItemDto;

beforeEach(() => localStorage.clear());

describe('buildNotifications', () => {
  it("gathers a favorite show's new episodes into one, and leaves out other shows and what was watched", () => {
    const list = buildNotifications(
      [
        ep('e1', 'fav', '2026-12-01T10:00:00Z'),
        ep('e2', 'fav', '2026-12-01T12:00:00Z'),
        ep('e3', 'other', '2026-12-01T13:00:00Z'),
        ep('e4', 'fav', '2026-12-01T14:00:00Z', { UserData: { Played: true } }),
      ],
      [],
      new Set(['fav']),
    );
    expect(list).toEqual([
      expect.objectContaining({ key: 'series:fav', itemId: 'fav', title: 'Show fav', count: 2, date: '2026-12-01T12:00:00Z' }),
    ]);
  });

  it('adds new albums, newest first', () => {
    const list = buildNotifications([ep('e1', 'fav', '2026-12-01T10:00:00Z')], [album('a1', '2026-12-01T11:00:00Z')], new Set(['fav']));
    expect(list.map((n) => n.key)).toEqual(['album:a1', 'series:fav']);
    expect(list[0]).toMatchObject({ itemId: 'a1', title: 'Album a1', artist: 'The Band', count: 1 });
  });
});

describe('what is unread', () => {
  const list = buildNotifications([ep('e1', 'a', '2026-12-01T10:00:00Z'), ep('e2', 'b', '2026-11-20T10:00:00Z')], [], new Set(['a', 'b']));

  it('is what arrived after the bell was last opened', () => {
    expect(unreadCount(list, '2026-11-25T00:00:00Z')).toBe(1);
    markNotificationsSeen(new Date('2026-12-02T00:00:00Z'));
    expect(getNotificationsSeen()).toBe('2026-12-02T00:00:00.000Z');
    expect(unreadCount(list, getNotificationsSeen()!)).toBe(0);
  });

  it('starts three days back for someone who has never opened it', () => {
    const now = new Date('2026-12-02T00:00:00Z');
    expect(seenSince(null, now)).toBe('2026-11-29T00:00:00.000Z');
    expect(seenSince('2026-11-01T00:00:00.000Z', now)).toBe('2026-11-01T00:00:00.000Z');
  });
});
