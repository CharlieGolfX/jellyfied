import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JellyfinApi } from '@/api/client';
import type { ServerClock } from './syncplayClock';
import { localNow } from './syncplayClock';
import { SyncPlayFollower } from './syncplayFollower';
import type { SyncCommand } from './syncplayProtocol';

/** A media element that plays and pauses, and says so, the way a real one does. */
class FakeVideo extends EventTarget {
  paused = true;
  ended = false;
  seeking = false;
  readyState = 4;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  private at = 0;
  get currentTime() {
    return this.at;
  }
  set currentTime(t: number) {
    this.at = t;
    this.seeking = true;
    this.fire('seeking');
  }
  /** Moves on without a seek, as playing does. */
  advance(seconds: number) {
    this.at += seconds;
  }
  seeked() {
    this.seeking = false;
    this.fire('seeked');
  }
  play = vi.fn(async () => {
    if (!this.paused) return;
    this.paused = false;
    this.fire('play');
  });
  pause = vi.fn(() => {
    if (this.paused) return;
    this.paused = true;
    this.fire('pause');
  });
  fire(type: string) {
    this.dispatchEvent(new Event(type));
  }
}

let video: FakeVideo;
let post: ReturnType<typeof vi.fn>;
let follower: SyncPlayFollower;
const sent = () => post.mock.calls.map(([path]) => path as string);

const clock = { now: () => localNow(), toLocal: (iso: string) => Date.parse(iso) } as unknown as ServerClock;
/** A command for `inMs` from now. */
const command = (Command: SyncCommand['Command'], seconds: number, inMs = 0) =>
  follower.command({
    GroupId: 'g',
    PlaylistItemId: 'p1',
    When: new Date(localNow() + inMs).toISOString(),
    PositionTicks: seconds * 10_000_000,
    Command,
  });
/** Buffered and in step, with nothing sent yet. */
const inStep = () => {
  video.fire('canplay');
  post.mockClear();
};
/** Playing with the group from `seconds`. */
const playing = (seconds: number) => {
  inStep();
  command('Unpause', seconds);
  video.seeked();
  post.mockClear();
};

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 });
  // The local clock is made of these two.
  vi.spyOn(performance, 'timeOrigin', 'get').mockReturnValue(1_700_000_000_000);
  const start = performance.now();
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => now() - start);
  video = new FakeVideo();
  post = vi.fn(async () => undefined);
  follower = new SyncPlayFollower({ post } as unknown as JellyfinApi, clock, video as unknown as HTMLMediaElement, 'p1');
});
afterEach(() => {
  follower.dispose();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a player that follows a group', () => {
  it('says it is ready once it has buffered, where it is', () => {
    video.advance(12.5);
    video.fire('canplay');
    expect(post).toHaveBeenCalledExactlyOnceWith('/SyncPlay/Ready', {
      When: new Date(1_700_000_000_000).toISOString(),
      PositionTicks: 125_000_000,
      PlaylistItemId: 'p1',
      IsPlaying: false,
    });
    video.fire('playing');
    expect(post).toHaveBeenCalledOnce();
  });

  it('starts at the moment the server names, from where it says', async () => {
    inStep();
    command('Unpause', 30, 400);
    expect(video.currentTime).toBe(30);
    video.seeked();
    await vi.advanceTimersByTimeAsync(399);
    expect(video.play).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(video.play).toHaveBeenCalledOnce();
    // Nothing of this is the user's doing, so nothing of it is sent to the group.
    expect(sent()).toEqual([]);
  });

  it('catches up when that moment has passed', () => {
    inStep();
    command('Unpause', 30, -2000);
    expect(video.currentTime).toBeCloseTo(32, 1);
    expect(video.paused).toBe(false);
  });

  it('does not seek for a difference nobody hears', () => {
    inStep();
    video.advance(30.2);
    command('Unpause', 30);
    expect(video.seeking).toBe(false);
    command('Pause', 30);
    expect(video.seeking).toBe(false);
  });

  it('pauses with the group, where the group paused', () => {
    playing(10);
    video.advance(5);
    command('Pause', 14);
    expect([video.paused, video.currentTime]).toEqual([true, 14]);
    expect(sent()).toEqual([]);
  });

  it('a pause replaces a start that was still to come', async () => {
    inStep();
    command('Unpause', 0, 500);
    command('Pause', 0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(video.play).not.toHaveBeenCalled();
  });

  it('seeks with the group and reports ready when it can play from there', () => {
    playing(10);
    command('Seek', 100);
    expect([video.paused, video.currentTime]).toEqual([true, 100]);
    expect(sent()).toEqual([]);
    video.readyState = 1;
    video.seeked();
    expect(sent()).toEqual([]);
    video.readyState = 4;
    video.fire('canplay');
    expect(sent()).toEqual(['/SyncPlay/Ready']);
  });

  it('reports ready after ten seconds even if the browser never says so, so the group is not stuck', async () => {
    playing(10);
    video.readyState = 1;
    command('Seek', 100);
    await vi.advanceTimersByTimeAsync(9999);
    expect(sent()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent()).toEqual(['/SyncPlay/Ready']);
  });

  it('asks the group for what the user does: play, pause and seek', () => {
    inStep();
    void video.play();
    // Held until everyone starts together.
    expect(video.paused).toBe(true);
    expect(sent()).toEqual(['/SyncPlay/Unpause']);
    playing(10);
    video.pause();
    expect(sent()).toEqual(['/SyncPlay/Pause']);
    video.currentTime = 77;
    expect(post).toHaveBeenLastCalledWith('/SyncPlay/Seek', { PositionTicks: 770_000_000 });
  });

  it('does not pause the group when the video ends', () => {
    playing(10);
    video.ended = true;
    video.pause();
    expect(sent()).toEqual([]);
  });

  it('holds a player that starts by itself before it is ready, without resuming the group', () => {
    void video.play();
    expect(video.paused).toBe(true);
    expect(sent()).toEqual([]);
  });

  it('reports a real stall, and that it is ready again', async () => {
    playing(10);
    video.readyState = 1;
    video.fire('waiting');
    await vi.advanceTimersByTimeAsync(499);
    expect(sent()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(post).toHaveBeenLastCalledWith('/SyncPlay/Buffering', expect.objectContaining({ IsPlaying: false, PlaylistItemId: 'p1' }));
    video.readyState = 4;
    video.fire('playing');
    expect(sent()).toEqual(['/SyncPlay/Buffering', '/SyncPlay/Ready']);
  });

  it('does not report a hiccup', async () => {
    playing(10);
    video.readyState = 1;
    video.fire('waiting');
    await vi.advanceTimersByTimeAsync(200);
    video.readyState = 4;
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent()).toEqual([]);
  });

  it('plays a little faster when slightly behind, and back at normal speed once it has caught up', async () => {
    playing(10);
    // Two seconds on, half a second behind.
    video.advance(1.5);
    await vi.advanceTimersByTimeAsync(2000);
    expect(video.playbackRate).toBe(1.05);
    // It caught up.
    video.advance(10.5);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(video.playbackRate).toBe(1);
  });

  it('plays a little slower when slightly ahead', async () => {
    playing(10);
    video.advance(2.4);
    await vi.advanceTimersByTimeAsync(2000);
    expect(video.playbackRate).toBe(0.95);
    // A command from the group ends it.
    command('Pause', 13);
    expect(video.playbackRate).toBe(1);
  });

  it('jumps when far off, and leaves small differences alone', async () => {
    playing(10);
    video.advance(2.1);
    await vi.advanceTimersByTimeAsync(2000);
    expect([video.playbackRate, video.seeking]).toEqual([1, false]);
    video.advance(-3);
    await vi.advanceTimersByTimeAsync(2000);
    expect(video.currentTime).toBeCloseTo(14, 1);
    // Its own jump is not the user's.
    expect(sent()).toEqual([]);
  });

  it('starts over for a new stream of the same item', () => {
    playing(10);
    follower.reloading();
    void video.pause();
    expect(sent()).toEqual([]);
    video.fire('canplay');
    expect(sent()).toEqual(['/SyncPlay/Ready']);
  });

  it('leaves the player alone once it is done', async () => {
    playing(10);
    video.advance(1.5);
    await vi.advanceTimersByTimeAsync(2000);
    video.defaultPlaybackRate = 1.5;
    follower.dispose();
    expect(video.playbackRate).toBe(1.5);
    video.pause();
    video.currentTime = 500;
    video.fire('canplay');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(sent()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
