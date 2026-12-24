import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { button, buttons, click } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { useAudioPlayer } from '@/player/AudioPlayerProvider';
import { TrackList } from './TrackList';

const track = (Id: string, extra: Partial<BaseItemDto> = {}) =>
  ({
    Id,
    Name: `Song ${Id}`,
    Type: 'Audio',
    MediaType: 'Audio',
    RunTimeTicks: 1_800_000_000,
    UserData: { IsFavorite: false },
    ...extra,
  }) as BaseItemDto;
const server: FakeServer = (path, init) => {
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: {} };
  return (init?.method ?? 'GET') === 'GET' ? { Items: [], TotalRecordCount: 0 } : null;
};
function Player() {
  const { queue, index } = useAudioPlayer();
  return <output>{`${queue.map((q) => q.Id).join('')} ${index}`}</output>;
}
const playing = () => document.querySelector('output')!.textContent;
const open = (props: Parameters<typeof TrackList>[0]) =>
  renderPage(
    <>
      <TrackList {...props} />
      <Player />
    </>,
    { server },
  );
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-testid="track-row"]')];
const names = () => rows().map((r) => /Song [a-c]/.exec(r.textContent!)![0]);

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('a list of tracks', () => {
  it('plays the whole list from the one picked', async () => {
    const page = await open({ tracks: [track('a'), track('b'), track('c')] });
    await click(button('Play Song b'));
    expect(playing()).toBe('abc 1');
    page.unmount();
  });

  it('plays the place picked of a song that is in it twice', async () => {
    const page = await open({
      tracks: [track('a', { PlaylistItemId: '1' }), track('b', { PlaylistItemId: '2' }), track('a', { PlaylistItemId: '3' })],
    });
    await click(buttons('Play Song a')[1]);
    expect(playing()).toBe('aba 2');
    // The other copy is another place in the list, not the pause button of this one.
    await click(rows()[0].querySelector('button')!);
    expect(playing()).toBe('aba 0');
    page.unmount();
  });

  it('leaves videos out of what the music player gets', async () => {
    const page = await open({ tracks: [track('v', { Type: 'MusicVideo', MediaType: 'Video' }), track('a'), track('b')] });
    await click(button('Play Song b'));
    expect(playing()).toBe('ab 1');
    page.unmount();
  });

  it('names the discs when there is more than one', async () => {
    const two = [track('a', { ParentIndexNumber: 1 }), track('b', { ParentIndexNumber: 2 })];
    const page = await open({ tracks: two });
    expect(page.text()).toContain('Disc 1');
    expect(page.text()).toContain('Disc 2');
    page.unmount();
    document.body.replaceChildren();
    const one = await open({ tracks: two.slice(0, 1) });
    expect(one.text()).not.toContain('Disc');
    one.unmount();
  });

  it("only names artists other than the album's", async () => {
    const page = await open({
      albumArtist: 'Band',
      tracks: [
        track('a', { ArtistItems: [{ Id: 'x', Name: 'Band' }] }),
        track('b', {
          ArtistItems: [
            { Id: 'x', Name: 'Band' },
            { Id: 'y', Name: 'Guest' },
          ],
        }),
      ],
    });
    expect(rows().map((r) => /Band, Guest|Band/.exec(r.textContent!)?.[0])).toEqual([undefined, 'Band, Guest']);
    page.unmount();
  });

  it('marks a favourite', async () => {
    const page = await open({ tracks: [track('a', { UserData: { IsFavorite: true } as BaseItemDto['UserData'] })] });
    await click(button('Favorite'));
    await page.settle();
    expect(page.requests.filter((r) => r.path === '/UserFavoriteItems/a').map((r) => r.method)).toEqual(['DELETE']);
    page.unmount();
  });

  it('adds to the queue, or starts it', async () => {
    const page = await open({ tracks: [track('a'), track('b'), track('c')] });
    const pick = async (row: number, item: string) => {
      await click(button('More', rows()[row]));
      await click(button(item));
    };
    await pick(1, 'Add to queue');
    expect(playing()).toBe('b 0');
    await pick(0, 'Add to queue');
    await pick(2, 'Play next');
    expect(playing()).toBe('bca 0');
    page.unmount();
  });
});

describe('a playlist that may be changed', () => {
  const tracks = [track('a', { PlaylistItemId: 'p1' }), track('b', { PlaylistItemId: 'p2' }), track('c', { PlaylistItemId: 'p3' })];
  const drag = (type: string, row: number) =>
    act(async () => {
      const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: { setData: () => {} } });
      rows()[row].dispatchEvent(event);
    });

  it('is put in another order by dragging', async () => {
    const page = await open({ tracks, editablePlaylistId: 'pl' });
    await drag('dragstart', 0);
    await drag('dragover', 2);
    expect(names()).toEqual(['Song b', 'Song c', 'Song a']);
    await drag('drop', 2);
    await drag('dragend', 2);
    await page.settle();
    expect(page.requests.filter((r) => r.method === 'POST' && r.path.startsWith('/Playlists')).map((r) => r.path)).toEqual([
      '/Playlists/pl/Items/p1/Move/2',
    ]);
    page.unmount();
  });

  it('is left as it was when the drag is called off, or ends where it began', async () => {
    const page = await open({ tracks, editablePlaylistId: 'pl' });
    await drag('dragstart', 0);
    await drag('dragover', 2);
    await drag('dragend', 2);
    expect(names()).toEqual(['Song a', 'Song b', 'Song c']);
    await drag('dragstart', 0);
    await drag('drop', 0);
    await drag('dragend', 0);
    await page.settle();
    expect(page.requests.some((r) => r.path.includes('/Move/'))).toBe(false);
    page.unmount();
  });

  it('loses the entry that is removed', async () => {
    const page = await open({ tracks, editablePlaylistId: 'pl' });
    await click(button('More', rows()[1]));
    await click(button('Remove from playlist'));
    await page.settle();
    const removed = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'DELETE')!;
    expect(String(removed[0])).toContain('/Playlists/pl/Items?entryIds=p2');
    page.unmount();
  });

  it('is fixed for everyone else', async () => {
    const page = await open({ tracks });
    expect(rows()[0].draggable).toBe(false);
    await click(button('More', rows()[0]));
    expect(buttons('Remove from playlist')).toEqual([]);
    page.unmount();
  });
});
