import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** What the browser says about itself, as `buildDeviceProfile` puts it to the server. */
interface Profile {
  DirectPlayProfiles: { Container: string; Type: string; VideoCodec?: string; AudioCodec?: string }[];
  TranscodingProfiles: { Type: string; Container: string; VideoCodec?: string; MaxAudioChannels?: string }[];
}

let plays: (type: string) => CanPlayTypeResult;
const profile = async () => (await import('./deviceProfile')).buildDeviceProfile(8_000_000) as unknown as Profile;
const mp4 = (p: Profile) => p.DirectPlayProfiles.find((d) => d.Type === 'Video' && d.Container.split(',').includes('mp4'));

beforeEach(() => {
  vi.resetModules();
  plays = () => '';
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type) => plays(type));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('what the browser plays', () => {
  it('is what it says it plays, under any of the names a codec goes by', async () => {
    plays = (type) => (/avc1\.42E01E|hev1|mp4a\.40\.2|"ec-3"|^video\/mp4$/.test(type) ? 'probably' : '');
    const video = mp4(await profile())!;
    expect(video.VideoCodec).toBe('h264,hevc');
    expect(video.AudioCodec!.split(',')).toEqual(expect.arrayContaining(['aac', 'eac3']));
    expect(video.AudioCodec!.split(',')).not.toContain('ac3');
  });

  it('does not count "no", which old browsers answer', async () => {
    plays = (type) => (type.includes('avc1') ? 'probably' : ('no' as CanPlayTypeResult));
    expect(mp4(await profile())!.VideoCodec).toBe('h264');
  });

  it('in transcodes goes by Media Source Extensions where there are any', async () => {
    plays = () => 'probably';
    vi.stubGlobal('MediaSource', { isTypeSupported: (type: string) => type.includes('av01') });
    const video = (await profile()).TranscodingProfiles.filter((t) => t.Type === 'Video');
    expect(video[0].VideoCodec).toBe('av1,h264');
  });

  it.each([
    [2, '2'],
    [5, '2'],
    [6, '6'],
    [8, '6'],
  ])('through %s speakers takes %s channels', async (maxChannelCount, channels) => {
    plays = () => 'probably';
    vi.stubGlobal(
      'AudioContext',
      class {
        destination = { maxChannelCount };
        close = async () => {};
      },
    );
    const video = (await profile()).TranscodingProfiles.filter((t) => t.Type === 'Video');
    expect(video.map((t) => t.MaxAudioChannels)).toEqual(video.map(() => channels));
  });

  it('is stereo where the sound output cannot be asked about', async () => {
    plays = () => 'probably';
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new DOMException('too many', 'NotSupportedError');
        }
        close() {}
      },
    );
    expect((await profile()).TranscodingProfiles.find((t) => t.Type === 'Video')!.MaxAudioChannels).toBe('2');
  });
});
