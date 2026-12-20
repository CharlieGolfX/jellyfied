import clsx from 'clsx';
import {
  ArrowLeft,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Settings2,
  SkipBack,
  SkipForward,
  Subtitles,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { PageSpinner, Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useIptvChannels, useIptvGuide } from '@/iptv/api';
import { filterChannels, readFilter, type IptvChannel } from '@/iptv/playlist';
import { useIptvRelay } from '@/iptv/relayPref';
import { nowAndNext, type Programme } from '@/iptv/xmltv';
import { writeString } from '@/lib/storage';
import { formatTimeOfDay, useTimeFormat } from '@/lib/timeFormat';
import { usePageTitle } from '@/lib/usePageTitle';
import { useAudioActions } from '@/player/AudioPlayerProvider';
import { useVideoSession } from '@/player/VideoSession';
import { useWakeLock } from '@/player/useWakeLock';
import { useWheelVolume } from '@/player/useWheelVolume';
import { ControlButton, Panel, PanelOption, PanelSection } from '@/player/video/controls';
import { pipSupported, readNumber, VOLUME_KEY } from '@/player/video/shared';
import { useAutoHide, useFullscreen, usePictureInPicture } from '@/player/video/usePlayerChrome';
import { useNow } from '../liveTv/shared';
import { ChannelLogo } from './ChannelLogo';
import { RelaySwitch } from './RelaySwitch';
import { useLiveStream } from './useLiveStream';
import { t } from '@/i18n';

const RELOADED_KEY = 'jellyfied.iptvReloaded';

/**
 * A page that was opened before IPTV was switched on may not contact broadcasters yet: what it may
 * contact was settled when it loaded. Loading it again settles that, once.
 */
function useReloadWhenBlocked() {
  useEffect(() => {
    const onViolation = (e: SecurityPolicyViolationEvent) => {
      if (!/^(connect|media)-src/.test(e.effectiveDirective) || !/^https?/.test(e.blockedURI)) return;
      try {
        if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) ?? 0) < 60_000) return;
        sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
      } catch {
        return; // it couldn't be kept to one time
      }
      window.location.reload();
    };
    document.addEventListener('securitypolicyviolation', onViolation);
    return () => document.removeEventListener('securitypolicyviolation', onViolation);
  }, []);
}

interface Volume {
  volume: number;
  muted: boolean;
  setVolume: (v: number) => void;
  setMuted: (m: boolean) => void;
}

/** The full-screen page a channel plays on. Previous and next go through the list it was picked from. */
export default function IptvWatch() {
  const { id } = useParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const { channels, allowRelay, isLoading, error, refetch } = useIptvChannels();
  const programmes = useIptvGuide(channels);
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fullscreen = useFullscreen(containerRef, videoRef, true);
  const [volume, setVolumeState] = useState(() => Math.min(1, readNumber(VOLUME_KEY, 1)));
  const [muted, setMuted] = useState(false);
  const [relayAlways] = useIptvRelay();
  /** The channel that is tried through the server although that isn't the setting. */
  const [relayOnce, setRelayOnce] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useReloadWhenBlocked();

  // One thing plays at a time.
  const { close: closeVideo } = useVideoSession();
  const audio = useAudioActions();
  useEffect(() => {
    closeVideo();
    audio.pause();
  }, [closeVideo, audio]);

  const channel = channels.find((c) => c.id === id);
  usePageTitle(channel?.name ?? t('iptv.title'));
  const list = useMemo(() => filterChannels(channels, readFilter(new URLSearchParams(search))), [channels, search]);

  const leave = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(`/iptv${search}`, { replace: true });
  }, [navigate, search]);

  const step = useCallback(
    (by: number) => {
      const at = list.findIndex((c) => c.id === id);
      const next = list[(at + by + list.length) % list.length];
      if (next && next.id !== id) navigate(`/iptv/watch/${next.id}${search}`, { replace: true });
    },
    [list, id, navigate, search],
  );

  const setVolume = useCallback((v: number) => {
    const next = Math.min(1, Math.max(0, v));
    setVolumeState(next);
    setMuted(false);
    writeString(VOLUME_KEY, String(next));
  }, []);

  const relay = allowRelay && (relayAlways || relayOnce === id);
  // A player of its own for every channel and way to reach it: nothing of the last one lingers.
  const playerKey = channel ? `${channel.id}-${relay}-${attempt}` : '';
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
    // A new player comes with a new video element.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [volume, muted, playerKey]);

  return (
    <div ref={containerRef} className="fixed inset-0 z-50 overflow-hidden bg-black text-white" data-testid="iptv-player">
      {channel ? (
        <ChannelPlayer
          key={playerKey}
          channel={channel}
          relay={relay}
          videoRef={videoRef}
          programmes={programmes(channel)}
          sound={{ volume, muted, setVolume, setMuted }}
          fullscreen={fullscreen}
          onStep={list.length > 1 ? step : undefined}
          onLeave={leave}
          onRetry={() => setAttempt((a) => a + 1)}
          onRelay={allowRelay && !relay ? () => setRelayOnce(channel.id) : undefined}
          allowRelay={allowRelay}
        />
      ) : isLoading ? (
        <PageSpinner />
      ) : (
        <div className="flex h-full flex-col items-center justify-center">
          {error ? <ErrorState error={error} onRetry={refetch} /> : <EmptyState title={t('iptv.channelGone')} />}
          <Button onClick={leave}>{t('player.videoPlayer.goBack')}</Button>
        </div>
      )}
    </div>
  );
}

/** After a pause longer than the player keeps the broadcast for: back to what is on now. */
function catchUp(video: HTMLVideoElement) {
  const ranges = video.seekable;
  if (ranges.length && video.currentTime < ranges.start(0)) video.currentTime = Math.max(ranges.start(0), ranges.end(0) - 10);
}

/** Tells the system what is playing, for its own media controls. Returns how to take it back. */
function announce(title: string, artist: string) {
  if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return undefined;
  navigator.mediaSession.metadata = new MediaMetadata({ title, artist });
  return () => {
    navigator.mediaSession.metadata = null;
  };
}

function ChannelPlayer({
  channel,
  relay,
  videoRef,
  programmes,
  sound,
  fullscreen: { isFullscreen, toggleFullscreen },
  onStep,
  onLeave,
  onRetry,
  onRelay,
  allowRelay,
}: {
  channel: IptvChannel;
  relay: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  programmes: Programme[] | undefined;
  sound: Volume;
  fullscreen: { isFullscreen: boolean; toggleFullscreen: () => void };
  /** Goes a number of channels on; absent when this is the only one. */
  onStep?: (by: number) => void;
  onLeave: () => void;
  onRetry: () => void;
  /** Tries this channel through the server; absent when that is off or already so. */
  onRelay?: () => void;
  allowRelay: boolean;
}) {
  const stream = useLiveStream(videoRef, channel, relay);
  const { inPip, togglePip } = usePictureInPicture(videoRef);
  const { visible, poke, hide } = useAutoHide();
  const [panel, setPanel] = useState<'none' | 'subtitles' | 'settings'>('none');
  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const { volume, muted, setVolume, setMuted } = sound;
  const volumeRef = useWheelVolume(muted ? 0 : volume, setVolume);
  useWakeLock(stream.status === 'playing' && !paused);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) return video.pause();
    catchUp(video);
    void video.play().catch(() => {});
  }, [videoRef]);

  const { subtitles, subtitle, setSubtitle } = stream;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      // Enter and space press the button that has the focus.
      if (e.key === ' ' && target.tagName === 'BUTTON') return poke();
      switch (e.key.length === 1 ? e.key.toLowerCase() : e.key) {
        case ' ':
        case 'k':
          togglePlay();
          break;
        case 'n':
        case 'PageUp':
        case 'ChannelUp':
          onStep?.(1);
          break;
        case 'p':
        case 'PageDown':
        case 'ChannelDown':
          onStep?.(-1);
          break;
        case 'ArrowUp':
          setVolume(volume + 0.05);
          break;
        case 'ArrowDown':
          setVolume(volume - 0.05);
          break;
        case 'm':
          setMuted(!muted);
          break;
        case 'f':
          toggleFullscreen();
          break;
        case 'c':
          if (subtitles.length) setSubtitle(subtitle < 0 ? subtitles[0].id : -1);
          break;
        case 'Escape':
          if (panel !== 'none') setPanel('none');
          else if (!document.fullscreenElement) onLeave();
          break;
        default:
          return poke();
      }
      e.preventDefault();
      poke();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, onStep, volume, setVolume, muted, setMuted, toggleFullscreen, subtitles, subtitle, setSubtitle, panel, onLeave, poke]);

  const now = useNow();
  const { now: current, next } = nowAndNext(programmes, now);
  const [format] = useTimeFormat();
  const time = (ms: number) => formatTimeOfDay(new Date(ms), format);

  useEffect(() => {
    return announce(current?.title ?? channel.name, current ? channel.name : '');
  }, [channel.name, current]);

  const failed = stream.status === 'failed';
  const show = visible || paused || panel !== 'none' || failed;
  const bar = clsx('absolute inset-x-0 z-10 transition-opacity duration-300', show ? 'opacity-100' : 'pointer-events-none opacity-0');
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div className={clsx('absolute inset-0', !show && 'cursor-none')} onMouseMove={poke} onFocus={poke}>
      {/* Captions are part of the broadcast, when it has them. */}
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
      <video
        ref={videoRef}
        className="absolute inset-0 h-full w-full"
        playsInline
        autoPlay
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onPointerUp={(e) => {
          if (panel !== 'none') setPanel('none');
          else if (e.pointerType === 'mouse') togglePlay();
          else if (visible) hide();
          else poke();
        }}
        onDoubleClick={toggleFullscreen}
      />

      {!failed && (stream.status === 'loading' || buffering) && !paused && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Spinner size={56} />
        </div>
      )}

      {failed && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/80 px-6 text-center">
          <p className="max-w-lg">{stream.reason === 'insecure' ? t('iptv.insecure') : t('iptv.cannotPlay')}</p>
          {onRelay && <p className="max-w-lg text-sm text-white/60">{t('iptv.tryRelayHint')}</p>}
          <div className="flex flex-wrap justify-center gap-2">
            {onRelay && (
              <Button variant="primary" onClick={onRelay}>
                {t('iptv.tryRelay')}
              </Button>
            )}
            {stream.reason !== 'insecure' && (
              <Button variant={onRelay ? 'secondary' : 'primary'} onClick={onRetry}>
                {t('player.videoPlayer.retry')}
              </Button>
            )}
            {onStep && <Button onClick={() => onStep(1)}>{t('iptv.nextChannel')}</Button>}
            <Button onClick={onLeave}>{t('player.videoPlayer.goBack')}</Button>
          </div>
        </div>
      )}

      <div className={clsx(bar, 'top-0 flex items-center gap-4 bg-gradient-to-b from-black/80 to-transparent px-4 pt-4 pb-12 sm:px-6')}>
        <button
          onClick={onLeave}
          className="rounded-full p-2 text-white hover:bg-white/15"
          aria-label={t('player.video.playerBars.back')}
          title={t('player.video.playerBars.back')}
        >
          <ArrowLeft size={26} />
        </button>
        <ChannelLogo channel={channel} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold">{channel.name}</h1>
          <p className="truncate text-sm text-white/70">
            {current ? `${current.title} · ${time(current.start)} – ${time(current.stop)}` : channel.categories.join(' · ')}
          </p>
        </div>
      </div>

      <div className={clsx(bar, 'bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 pt-12 pb-3 sm:px-6')}>
        {current && (
          <div className="h-1 overflow-hidden rounded bg-white/20">
            <div className="h-full bg-accent" style={{ width: `${((now - current.start) / (current.stop - current.start)) * 100}%` }} />
          </div>
        )}
        {next && <p className="mt-2 truncate text-sm text-white/70">{t('iptv.upNext', { time: time(next.start), title: next.title })}</p>}
        <div className="mt-1 flex flex-wrap items-center sm:gap-2">
          <ControlButton label={paused ? t('common.play') : t('common.pause')} onClick={togglePlay}>
            {paused ? <Play size={28} fill="currentColor" /> : <Pause size={28} fill="currentColor" />}
          </ControlButton>
          {onStep && (
            <>
              <ControlButton label={t('iptv.previousChannel')} onClick={() => onStep(-1)}>
                <SkipBack size={24} fill="currentColor" />
              </ControlButton>
              <ControlButton label={t('iptv.nextChannel')} onClick={() => onStep(1)}>
                <SkipForward size={24} fill="currentColor" />
              </ControlButton>
            </>
          )}
          <div ref={volumeRef} className="group/vol flex items-center">
            <ControlButton
              label={muted ? t('player.video.playerBars.unmute') : t('player.video.playerBars.mute')}
              onClick={() => setMuted(!muted)}
            >
              <VolumeIcon size={24} />
            </ControlButton>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="w-0 opacity-0 transition-all group-hover/vol:w-24 group-hover/vol:opacity-100 focus:w-24 focus:opacity-100 compact:hidden"
              aria-label={t('player.video.playerBars.volume')}
            />
          </div>
          <span className="ml-1 rounded bg-red-700 text-white px-1.5 py-0.5 text-[11px] font-bold uppercase">{t('iptv.live')}</span>
          {relay && <span className="ml-1 hidden text-xs text-white/60 sm:inline">{t('iptv.viaServer')}</span>}
          <div className="flex-1" />
          <div className="relative">
            <ControlButton
              label={t('common.subtitles')}
              onClick={() => setPanel((p) => (p === 'subtitles' ? 'none' : 'subtitles'))}
              active={panel === 'subtitles' || subtitle >= 0}
            >
              <Subtitles size={24} />
            </ControlButton>
            {panel === 'subtitles' && (
              <Panel>
                <PanelSection title={t('common.subtitles')}>
                  {subtitles.length === 0 ? (
                    <p className="px-4 py-2 text-sm text-white/60">{t('iptv.noSubtitles')}</p>
                  ) : (
                    [{ id: -1, label: t('player.video.menus.off') }, ...subtitles].map((s) => (
                      <PanelOption key={s.id} selected={s.id === subtitle} onClick={() => setSubtitle(s.id)}>
                        {s.label}
                      </PanelOption>
                    ))
                  )}
                </PanelSection>
              </Panel>
            )}
          </div>
          <div className="relative">
            <ControlButton
              label={t('player.video.menus.settings')}
              onClick={() => setPanel((p) => (p === 'settings' ? 'none' : 'settings'))}
              active={panel === 'settings'}
            >
              <Settings2 size={24} />
            </ControlButton>
            {panel === 'settings' && (
              <Panel>
                {stream.qualities.length > 1 && (
                  <PanelSection title={t('player.video.menus.quality')}>
                    <PanelOption selected={stream.quality === -1} onClick={() => stream.setQuality(-1)}>
                      {stream.quality === -1 && stream.playingQuality
                        ? t('iptv.autoQualityNow', { quality: stream.playingQuality })
                        : t('iptv.autoQuality')}
                    </PanelOption>
                    {stream.qualities.map((q) => (
                      <PanelOption key={q.id} selected={q.id === stream.quality} onClick={() => stream.setQuality(q.id)}>
                        {q.label}
                      </PanelOption>
                    ))}
                  </PanelSection>
                )}
                {stream.audioTracks.length > 1 && (
                  <PanelSection title={t('player.video.menus.audio')}>
                    {stream.audioTracks.map((a) => (
                      <PanelOption key={a.id} selected={a.id === stream.audio} onClick={() => stream.setAudio(a.id)}>
                        {a.label}
                      </PanelOption>
                    ))}
                  </PanelSection>
                )}
                {allowRelay && (
                  <div className="px-4 py-1">
                    <RelaySwitch />
                  </div>
                )}
                {!allowRelay && stream.qualities.length < 2 && stream.audioTracks.length < 2 && (
                  <p className="px-4 py-2 text-sm text-white/60">{t('iptv.noOptions')}</p>
                )}
              </Panel>
            )}
          </div>
          {pipSupported && (
            <ControlButton
              label={inPip ? t('player.videoPlayer.exitPictureInPicture') : t('player.videoPlayer.pictureInPicture')}
              onClick={togglePip}
              active={inPip}
            >
              <PictureInPicture2 size={24} />
            </ControlButton>
          )}
          <ControlButton
            label={isFullscreen ? t('player.video.playerBars.exitFullScreen') : t('player.video.playerBars.fullScreen')}
            onClick={toggleFullscreen}
          >
            {isFullscreen ? <Minimize size={24} /> : <Maximize size={24} />}
          </ControlButton>
        </div>
      </div>
    </div>
  );
}
