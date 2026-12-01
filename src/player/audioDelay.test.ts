import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { audioDelaySupported, getLastAudioDelay, hasAudioGraph, releaseAudioDelay, setAudioDelay } from './audioDelay';

/** Web Audio with a clock the test sets. Remembers what was scheduled on the delay and the gain. */
class FakeContext {
  static made: FakeContext[] = [];
  currentTime = 0;
  state = 'running';
  destination = {};
  resume = vi.fn(async () => void (this.state = 'running'));
  close = vi.fn(async () => undefined);
  delay = { delayTime: this.param(), connect: (x: unknown) => x };
  gain = { gain: this.param(), connect: (x: unknown) => x };
  constructor() {
    FakeContext.made.push(this);
  }
  private param() {
    const p = {
      value: 0,
      scheduled: [] as [value: number, at: number][],
      cancelScheduledValues: () => void (p.scheduled = []),
      setValueAtTime: (value: number, at: number) => {
        p.value = value;
        p.scheduled.push([value, at]);
      },
    };
    return p;
  }
  createMediaElementSource() {
    return { connect: (x: unknown) => x };
  }
  createDelay() {
    return this.delay;
  }
  createGain() {
    return this.gain;
  }
}

let video: HTMLVideoElement;
const context = () => FakeContext.made[0];
const says = (...events: string[]) => events.forEach((e) => video.dispatchEvent(new Event(e)));

beforeEach(() => {
  vi.useFakeTimers();
  FakeContext.made = [];
  vi.stubGlobal('AudioContext', FakeContext);
  video = document.createElement('video');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the audio delay', () => {
  it('leaves normal playback alone until a delay is wanted', () => {
    expect(setAudioDelay(video, 0)).toBe(true);
    expect(FakeContext.made).toHaveLength(0);
    expect(hasAudioGraph(video)).toBe(false);
    expect(setAudioDelay(video, 0.2)).toBe(true);
    expect(hasAudioGraph(video)).toBe(true);
    expect(context().delay.delayTime.value).toBe(0.2);
    expect(getLastAudioDelay()).toBe(0.2);
  });

  it('changes the delay of the same sound, within its limits', () => {
    setAudioDelay(video, 0.2);
    setAudioDelay(video, 99);
    expect(context().delay.delayTime.value).toBe(3);
    setAudioDelay(video, -1);
    expect(context().delay.delayTime.value).toBe(0);
    expect(FakeContext.made).toHaveLength(1);
  });

  it('keeps what is left of the old position silent after a seek, until the new sound is through', () => {
    setAudioDelay(video, 0.5);
    context().currentTime = 10;
    says('seeking');
    expect(context().gain.gain.scheduled).toEqual([[0, 10]]);
    context().currentTime = 12;
    says('playing');
    expect(context().gain.gain.scheduled).toEqual([
      [0, 12],
      [1, 12.5],
    ]);
  });

  it('wakes a sleeping audio context when playback starts', () => {
    setAudioDelay(video, 0.5);
    context().state = 'suspended';
    says('playing');
    expect(context().resume).toHaveBeenCalledOnce();
  });

  it('is let go with the player, but not when that comes straight back', () => {
    setAudioDelay(video, 0.5);
    releaseAudioDelay(video);
    setAudioDelay(video, 0.5);
    vi.runAllTimers();
    expect(context().close).not.toHaveBeenCalled();
    releaseAudioDelay(video);
    vi.runAllTimers();
    expect(context().close).toHaveBeenCalledOnce();
    expect(hasAudioGraph(video)).toBe(false);
  });

  it('says when it is not possible', () => {
    vi.spyOn(FakeContext.prototype, 'createMediaElementSource').mockImplementation(() => {
      throw new DOMException('in use', 'InvalidStateError');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(setAudioDelay(video, 0.5)).toBe(false);
    expect(hasAudioGraph(video)).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
    vi.stubGlobal('AudioContext', undefined);
    expect(setAudioDelay(video, 0.5)).toBe(false);
  });

  it('knows where there is no Web Audio at all', () => {
    expect(audioDelaySupported()).toBe(true);
    vi.unstubAllGlobals();
    expect(audioDelaySupported()).toBe(false);
  });
});
