import { describe, expect, it } from 'vitest';
import { JellyfinApi } from '@/api/client';
import type { MediaSourceInfo } from '@/api/types';
import { pickDelivery, playbackInfoError, transcodeReasons } from './streamDelivery';

const api = new JellyfinApi('https://media.example/jf', 'tok', 'u1');
const source = (patch: Partial<MediaSourceInfo>) => ({ Id: 'src', ...patch }) as MediaSourceInfo;
const pick = (patch: Partial<MediaSourceInfo>, forceTranscode = false) =>
  pickDelivery(api, 'film', source(patch), 'session', forceTranscode);
const HLS = '/videos/film/master.m3u8?ApiKey=tok';

describe('pickDelivery', () => {
  it('plays the file itself when the browser can', () => {
    const picked = pick({ SupportsDirectPlay: true, SupportsDirectStream: true, TranscodingUrl: HLS, ETag: 'e1', LiveStreamId: 'live' });
    expect(picked).toMatchObject({ method: 'DirectPlay', isHls: false });
    const url = new URL(picked.url);
    expect(url.origin + url.pathname).toBe('https://media.example/jf/Videos/film/stream');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      static: 'true',
      mediaSourceId: 'src',
      playSessionId: 'session',
      Tag: 'e1',
      LiveStreamId: 'live',
      ApiKey: 'tok',
    });
  });

  it("takes the server's transcode otherwise, before a remux", () => {
    expect(pick({ SupportsDirectStream: true, TranscodingUrl: HLS })).toEqual({
      url: `https://media.example/jf${HLS}`,
      method: 'Transcode',
      isHls: true,
    });
  });

  it('takes the transcode when it has to, even if the file would play', () => {
    expect(pick({ SupportsDirectPlay: true, TranscodingUrl: HLS }, true).method).toBe('Transcode');
  });

  it('keeps a full transcoding address, and knows HLS by its protocol as well', () => {
    expect(pick({ TranscodingUrl: 'https://cdn.example/x', TranscodingSubProtocol: 'hls' })).toEqual({
      url: 'https://cdn.example/x',
      method: 'Transcode',
      isHls: true,
    });
    expect(pick({ TranscodingUrl: '/videos/film/stream.mp4', TranscodingSubProtocol: 'http' }).isHls).toBe(false);
  });

  it('remuxes when that is all there is', () => {
    expect(pick({ SupportsDirectStream: true })).toMatchObject({ method: 'DirectStream', isHls: false });
  });

  it('fails when nothing is on offer', () => {
    expect(() => pick({})).toThrow();
    expect(() => pick({ SupportsDirectPlay: true, SupportsDirectStream: true }, true)).toThrow();
  });
});

describe('transcodeReasons', () => {
  it('reads them from the address', () => {
    const url = '/a.m3u8?x=1&TranscodeReasons=VideoCodecNotSupported%2CAudioCodecNotSupported&y=2';
    expect(transcodeReasons(source({ TranscodingUrl: url }))).toEqual(['VideoCodecNotSupported', 'AudioCodecNotSupported']);
  });

  it('has none without them', () => {
    expect(transcodeReasons(source({}))).toEqual([]);
    expect(transcodeReasons(source({ TranscodingUrl: '/a.m3u8?TranscodeReasons=' }))).toEqual([]);
  });

  it('is not stopped by an address that is not encoded properly', () => {
    expect(transcodeReasons(source({ TranscodingUrl: '/a.m3u8?TranscodeReasons=100%' }))).toEqual(['100%']);
  });
});

describe('playbackInfoError', () => {
  it('says something different for each reason', () => {
    const texts = (['NotAllowed', 'RateLimitExceeded', 'NoCompatibleStream'] as const).map(playbackInfoError);
    expect(new Set(texts).size).toBe(3);
  });
});
