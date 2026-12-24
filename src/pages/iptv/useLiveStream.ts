import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type Hls from 'hls.js';
import { useApi } from '@/auth/AuthProvider';
import { openRelay } from '@/iptv/api';
import type { IptvChannel } from '@/iptv/playlist';
import { hlsJsSupported } from '@/player/video/hlsSupport';
import { mediaRecoveries } from '@/player/video/mediaRecoveries';

export interface TrackOption {
  id: number;
  label: string;
}

export interface LiveStream {
  status: 'loading' | 'playing' | 'failed';
  /** Why it failed: the page is on https and the channel isn't, or anything else. */
  reason: 'insecure' | 'unavailable' | null;
  qualities: TrackOption[];
  /** The chosen quality; -1 lets the connection decide. */
  quality: number;
  /** The quality on screen, when the connection decides. */
  playingQuality: string | null;
  setQuality: (id: number) => void;
  audioTracks: TrackOption[];
  audio: number;
  setAudio: (id: number) => void;
  subtitles: TrackOption[];
  /** -1 is off. */
  subtitle: number;
  setSubtitle: (id: number) => void;
}

const NETWORK_RETRIES = 4;

/** The subtitles last picked, which the next channel starts with when it has them. Null: the channel decides. */
let wantedSubtitles: string | null = null;

const textTracks = (video: HTMLVideoElement) =>
  Array.from(video.textTracks).filter((track) => track.kind === 'subtitles' || track.kind === 'captions');
const trackKey = (track: TextTrack) => `${track.kind}:${track.language || track.label}`;

/**
 * Plays a channel in the video element, straight from the broadcaster or through the server. Runs
 * once per mount: another channel, or another way to reach it, gets a player (and video) of its own.
 */
export function useLiveStream(videoRef: RefObject<HTMLVideoElement | null>, channel: IptvChannel, relay: boolean): LiveStream {
  const api = useApi();
  const hlsRef = useRef<Hls | null>(null);
  // An https page may not load anything over plain http: no use in trying.
  const insecure = !relay && window.location.protocol === 'https:' && channel.url.startsWith('http:');
  const [failed, setFailed] = useState(false);
  const [started, setStarted] = useState(false);
  const [qualities, setQualities] = useState<TrackOption[]>([]);
  const [quality, setQualityState] = useState(-1);
  const [playingQuality, setPlayingQuality] = useState<string | null>(null);
  const [audioTracks, setAudioTracks] = useState<TrackOption[]>([]);
  const [audio, setAudioState] = useState(-1);
  const [subtitles, setSubtitles] = useState<TrackOption[]>([]);
  const [subtitle, setSubtitleState] = useState(-1);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || insecure) return;
    let current = true;
    const fail = () => {
      if (current) setFailed(true);
    };
    const play = () =>
      void video.play().catch(() => {
        /* the browser wants a click first: the play button is there */
      });
    const onPlaying = () => setStarted(true);
    video.addEventListener('playing', onPlaying);

    /** The browser's own player: for Safari without hls.js, and channels that are one endless file. */
    const playDirectly = (url: string) => {
      video.addEventListener('error', fail);
      video.src = url;
      play();
    };

    const start = async () => {
      const url = relay ? await openRelay(api, channel) : channel.url;
      if (!current) return;
      if (!hlsJsSupported()) return playDirectly(url);
      const { default: HlsPlayer, ErrorDetails, ErrorTypes, Events } = await import('hls.js');
      if (!current) return;
      const hls = new HlsPlayer({ manifestLoadingTimeOut: 15_000, backBufferLength: 60, enableWorker: true });
      hlsRef.current = hls;
      let opened = false;
      let networkRetries = 0;
      const mayRecover = mediaRecoveries();
      let retryTimer = 0;
      const labelOf = (id: number) => {
        const l = hls.levels[id];
        return l.height ? `${l.height}p` : l.bitrate ? `${Math.round(l.bitrate / 1000)} kbps` : l.name || `${id + 1}`;
      };
      hls.on(Events.MANIFEST_PARSED, () => {
        opened = true;
        setQualities(
          hls.levels
            .map((_, id) => ({ id, label: labelOf(id) }))
            .filter((q, i, all) => all.findIndex((o) => o.label === q.label) === i)
            .toReversed(),
        );
        play();
      });
      hls.on(Events.LEVEL_SWITCHED, (_e, data) => setPlayingQuality(hls.levels[data.level] ? labelOf(data.level) : null));
      hls.on(Events.AUDIO_TRACKS_UPDATED, () => {
        setAudioTracks(hls.audioTracks.map((a, id) => ({ id, label: a.name || a.lang || `${id + 1}` })));
        setAudioState(hls.audioTrack);
      });
      hls.on(Events.AUDIO_TRACK_SWITCHED, () => setAudioState(hls.audioTrack));
      hls.on(Events.FRAG_BUFFERED, () => (networkRetries = 0));
      hls.on(Events.ERROR, (_e, data) => {
        if (!current || !data.fatal) return;
        if (data.details === ErrorDetails.MANIFEST_PARSING_ERROR) {
          // Not a playlist: perhaps a plain stream, which the browser may know.
          hls.destroy();
          hlsRef.current = null;
          return playDirectly(url);
        }
        // A live broadcast misses a beat now and then: it gets a few more tries once it has played.
        if (data.type === ErrorTypes.NETWORK_ERROR && opened && networkRetries < NETWORK_RETRIES) {
          networkRetries++;
          window.clearTimeout(retryTimer);
          retryTimer = window.setTimeout(() => current && hls.startLoad(), 1000 * networkRetries);
          return;
        }
        if (data.type === ErrorTypes.MEDIA_ERROR && mayRecover()) {
          return hls.recoverMediaError();
        }
        hls.destroy();
        hlsRef.current = null;
        fail();
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    };
    start().catch(fail);

    return () => {
      current = false;
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('error', fail);
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.removeAttribute('src');
      video.load();
    };
  }, [api, channel, relay, insecure, videoRef]);

  // Subtitles in the stream and closed captions inside the picture both end up as text tracks of
  // the video, the captions only once the first one comes by.
  useEffect(() => {
    const list = videoRef.current?.textTracks;
    const video = videoRef.current;
    if (!list || !video) return;
    const update = () => {
      const tracks = textTracks(video);
      const label = (track: TextTrack, i: number) => track.label || track.language || String(i + 1);
      setSubtitles((prev) => {
        const next = tracks.map((track, id) => ({ id, label: label(track, id) }));
        return prev.length === next.length && prev.every((p, i) => p.label === next[i].label) ? prev : next;
      });
      setSubtitleState(tracks.findIndex((track) => track.mode === 'showing'));
    };
    const onAdd = () => {
      if (wantedSubtitles !== null) choose(video, wantedSubtitles);
      update();
    };
    list.addEventListener('addtrack', onAdd);
    list.addEventListener('removetrack', update);
    list.addEventListener('change', update);
    return () => {
      list.removeEventListener('addtrack', onAdd);
      list.removeEventListener('removetrack', update);
      list.removeEventListener('change', update);
    };
  }, [videoRef]);

  const setQuality = useCallback((id: number) => {
    if (hlsRef.current) hlsRef.current.nextLevel = id;
    setQualityState(id);
  }, []);
  const setAudio = useCallback((id: number) => {
    if (hlsRef.current) hlsRef.current.audioTrack = id;
    setAudioState(id);
  }, []);
  const setSubtitle = useCallback(
    (id: number) => {
      const video = videoRef.current;
      if (!video) return;
      const track = textTracks(video)[id] as TextTrack | undefined;
      wantedSubtitles = track ? trackKey(track) : '';
      choose(video, wantedSubtitles);
      setSubtitleState(track ? id : -1);
    },
    [videoRef],
  );

  return {
    status: insecure || failed ? 'failed' : started ? 'playing' : 'loading',
    reason: insecure ? 'insecure' : failed ? 'unavailable' : null,
    qualities,
    quality,
    playingQuality,
    setQuality,
    audioTracks,
    audio,
    setAudio,
    subtitles,
    subtitle,
    setSubtitle,
  };
}

/** Shows the track with this key and no other; none when there is no such track. */
function choose(video: HTMLVideoElement, key: string) {
  let found = false;
  for (const track of textTracks(video)) {
    const on = !found && trackKey(track) === key;
    if (on) found = true;
    const mode = on ? 'showing' : 'disabled';
    if (track.mode !== mode) track.mode = mode;
  }
}
