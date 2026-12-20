import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import type { JellyfinApi } from '@/api/client';
import type { BaseItemDto, MediaSegment } from '@/api/types';
import { ticksToSeconds } from '@/lib/format';
import { pickTrickplay, pipSupported, SEGMENT_LABELS, SKIP_BUTTON_SECONDS, TRICKPLAY_PREVIEW_WIDTH } from './shared';

/**
 * The parts of the video player around the video itself: on-screen notes, sizes, picture-in-picture,
 * full screen, controls that hide themselves, the skip button and the seek-bar thumbnails.
 */

/** Short on-screen note for changes made with the keyboard or by touch. */
export function useOsd() {
  const [osd, setOsd] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const flash = useCallback((text: string) => {
    setOsd(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOsd(null), 1500);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { osd, flash };
}

/** Size of the player and of the video itself, for the aspect ratio and zoom modes. */
export function usePlayerSizes(containerRef: RefObject<HTMLElement | null>, videoRef: RefObject<HTMLVideoElement | null>) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [video, setVideo] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = containerRef.current;
    const v = videoRef.current;
    if (!el || !v) return;
    const observer = new ResizeObserver(() => setBox({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    const onSize = () => setVideo({ width: v.videoWidth, height: v.videoHeight });
    v.addEventListener('loadedmetadata', onSize);
    v.addEventListener('resize', onSize);
    return () => {
      observer.disconnect();
      v.removeEventListener('loadedmetadata', onSize);
      v.removeEventListener('resize', onSize);
    };
  }, [containerRef, videoRef]);
  return { box, video };
}

/** Picture-in-picture: whether it is on (the browser can also open and close it by itself), and a toggle. */
export function usePictureInPicture(videoRef: RefObject<HTMLVideoElement | null>) {
  const [inPip, setInPip] = useState(false);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onEnter = () => setInPip(true);
    const onLeave = () => setInPip(false);
    video.addEventListener('enterpictureinpicture', onEnter);
    video.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter);
      video.removeEventListener('leavepictureinpicture', onLeave);
      if (document.pictureInPictureElement === video) void document.exitPictureInPicture().catch(() => {});
    };
  }, [videoRef]);

  const togglePip = useCallback(() => {
    const video = videoRef.current;
    if (!video || !pipSupported) return;
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {});
    else void video.requestPictureInPicture().catch(() => {});
  }, [videoRef]);

  return { inPip, togglePip };
}

/**
 * The bridge the official Jellyfin Android app adds to every page it shows. Full screen there turns
 * the phone to landscape (whatever the auto-rotate setting) and hides the system bars; the WebView
 * has no browser full screen of its own.
 */
interface HostApp {
  enableFullscreen: () => unknown;
  disableFullscreen: () => unknown;
}

function hostApp(): HostApp | null {
  const host = (window as { NativeInterface?: Partial<HostApp> }).NativeInterface;
  return host && typeof host.enableFullscreen === 'function' && typeof host.disableFullscreen === 'function' ? (host as HostApp) : null;
}

const coarsePointer = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

/** On a phone or tablet, a wide video in full screen turns the screen to landscape. */
function lockLandscape(video: HTMLVideoElement | null) {
  if (!coarsePointer() || !video || video.videoWidth < video.videoHeight) return;
  const orientation = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  void orientation?.lock?.('landscape').catch(() => {});
}

function unlockOrientation() {
  try {
    screen.orientation?.unlock?.();
  } catch {
    // Not supported here.
  }
}

/**
 * Full screen for the player: the host app's (in the official Jellyfin app, on by itself while the
 * full-screen player is open), else the browser's (for the video alone on iPhone, which allows
 * nothing else).
 */
export function useFullscreen(
  containerRef: RefObject<HTMLElement | null>,
  videoRef: RefObject<HTMLVideoElement | null>,
  /** The full-screen player is open (not the mini player). */
  active: boolean,
) {
  const [host] = useState(hostApp);
  /** In the host app: whether full screen is wanted while the player is open. */
  const [hostWanted, setHostWanted] = useState(true);
  // A player that starts while the page is already full screen (the next episode) starts in it.
  const [browserFullscreen, setBrowserFullscreen] = useState(() => Boolean(document.fullscreenElement));

  useEffect(() => {
    if (!host || !active || !hostWanted) return;
    host.enableFullscreen();
    return () => void host.disableFullscreen();
  }, [host, active, hostWanted]);

  const toggleFullscreen = useCallback(() => {
    if (host) {
      setHostWanted((w) => !w);
      return;
    }
    const el = containerRef.current;
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (el?.requestFullscreen) {
      void el
        .requestFullscreen()
        .then(() => lockLandscape(videoRef.current))
        .catch(() => {});
    } else if (video?.webkitEnterFullscreen) {
      video.webkitEnterFullscreen();
    }
  }, [host, containerRef, videoRef]);

  useEffect(() => {
    const onChange = () => {
      const on = Boolean(document.fullscreenElement);
      setBrowserFullscreen(on);
      if (!on) unlockOrientation();
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  return { isFullscreen: host ? active && hostWanted : browserFullscreen, toggleFullscreen };
}

const COMPACT_QUERY = '(pointer: coarse), (max-width: 639px)';

function subscribeCompact(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(COMPACT_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/**
 * Phones, tablets and narrow windows: the player puts play and skip in the middle of the picture
 * and keeps the bottom row short enough to fit. Matches the `compact:` variant in index.css.
 */
export function useCompactPlayer() {
  return useSyncExternalStore(
    subscribeCompact,
    () => typeof window.matchMedia === 'function' && window.matchMedia(COMPACT_QUERY).matches,
    () => false,
  );
}

/** Controls that go away after three seconds without the mouse, a key or a touch. */
export function useAutoHide() {
  const [visible, setVisible] = useState(true);
  const timer = useRef<number | undefined>(undefined);
  const countDown = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setVisible(false), 3000);
  }, []);
  /** Shows the controls and starts the countdown again. */
  const poke = useCallback(() => {
    setVisible(true);
    countDown();
  }, [countDown]);
  // Start the countdown right away, so the controls also go away when the mouse is never moved
  // (e.g. when the next episode starts by itself).
  useEffect(() => {
    countDown();
    return () => window.clearTimeout(timer.current);
  }, [countDown]);
  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setVisible(false);
  }, []);
  return { visible, poke, hide };
}

/**
 * The intro, recap or credits the video is in right now, if any. `fresh` is true for the first few
 * seconds of it: the skip button shows by itself then, and afterwards only with the controls.
 */
export function useActiveSegment(segments: MediaSegment[] | undefined, currentTime: number) {
  const segment = useMemo(
    () =>
      (segments ?? []).find((s) => {
        const from = ticksToSeconds(s.StartTicks);
        const to = ticksToSeconds(s.EndTicks);
        return SEGMENT_LABELS[s.Type] && currentTime >= from && currentTime < to - 1;
      }),
    [segments, currentTime],
  );
  const key = segment ? `${segment.Type}-${segment.StartTicks}` : null;
  // The segment whose few seconds are over. Forgotten once the video is out of it, so the
  // button shows by itself again when the same segment comes round another time.
  const [stale, setStale] = useState<string | null>(null);
  if (!key && stale) setStale(null);
  useEffect(() => {
    if (!key) return;
    const timer = window.setTimeout(() => setStale(key), SKIP_BUTTON_SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [key]);
  return { segment, fresh: key !== null && stale !== key };
}

/** Thumbnail shown above the seek bar, cut out of the server's trickplay sheets. Undefined when the video has none. */
export function useTrickplayPreview(
  api: JellyfinApi,
  item: BaseItemDto | undefined,
  itemId: string,
  sourceId: string | undefined,
): ((seconds: number) => ReactNode) | undefined {
  const trickplay = useMemo(() => pickTrickplay(item, sourceId), [item, sourceId]);
  const render = useCallback(
    (seconds: number) => {
      if (!trickplay || !sourceId) return null;
      const perTile = trickplay.TileWidth * trickplay.TileHeight;
      const n = Math.min(trickplay.ThumbnailCount - 1, Math.max(0, Math.floor((seconds * 1000) / trickplay.Interval)));
      const sheet = Math.floor(n / perTile);
      const cell = n % perTile;
      const scale = TRICKPLAY_PREVIEW_WIDTH / trickplay.Width;
      const w = trickplay.Width * scale;
      const h = trickplay.Height * scale;
      const url = api.url(`/Videos/${itemId}/Trickplay/${trickplay.Width}/${sheet}.jpg`, { mediaSourceId: sourceId }, true);
      return (
        <div
          className="mb-1 rounded-sm bg-black bg-no-repeat"
          style={{
            width: w,
            height: h,
            backgroundImage: `url("${url}")`,
            backgroundSize: `${trickplay.TileWidth * w}px auto`,
            backgroundPosition: `-${(cell % trickplay.TileWidth) * w}px -${Math.floor(cell / trickplay.TileWidth) * h}px`,
          }}
        />
      );
    },
    [api, itemId, trickplay, sourceId],
  );
  return trickplay ? render : undefined;
}
