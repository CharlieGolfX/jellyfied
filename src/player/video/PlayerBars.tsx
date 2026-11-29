import clsx from 'clsx';
import {
  ArrowLeft,
  ChevronDown,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  Users,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { formatClock } from '@/lib/format';
import { SeekBar } from '../SeekBar';
import type { SeekSteps } from '../seekSteps';
import { useWheelVolume } from '../useWheelVolume';
import { ControlButton } from './controls';
import { TRICKPLAY_PREVIEW_WIDTH } from './shared';
import { t } from '@/i18n';

/** A piece of what is playing, shown in the top bar: a link when it has a page of its own. */
export interface TitlePart {
  label: string;
  /** The page it leads to, e.g. `/item/<id>`. */
  to?: string;
}

const barVisibility = (visible: boolean) => (visible ? 'opacity-100' : 'pointer-events-none opacity-0');

/** Text for a piece of the title, as a link to its page when it has one. */
function TitleLink({ part, onNavigate }: { part: TitlePart; onNavigate: (to: string) => void }) {
  if (!part.to) return <>{part.label}</>;
  const to = part.to;
  return (
    <button
      type="button"
      onClick={() => onNavigate(to)}
      className="max-w-full truncate text-left hover:underline focus-visible:underline"
      title={t('player.video.playerBars.goTo', { name: part.label })}
    >
      {part.label}
    </button>
  );
}

/**
 * The strip along the top of the full-screen player: back, what is playing, minimise and stop.
 * The pieces of what is playing that have a page (the film or show, its season and episode)
 * open that page, with the video carrying on in the mini player.
 */
export function TopBar({
  visible,
  title,
  subtitle,
  group,
  onOpenPicker,
  onNavigate,
  onMinimize,
  onExit,
  compact,
  actions,
}: {
  visible: boolean;
  title: TitlePart;
  /** Shown under the title, separated by dots. */
  subtitle?: TitlePart[];
  /** Opens a page and leaves the full-screen player. */
  onNavigate: (to: string) => void;
  /** The SyncPlay group this playback is part of, if any. */
  group?: { GroupName: string; Participants: string[] } | null;
  /** Opens the SyncPlay picker, where the container has one. */
  onOpenPicker?: () => void;
  onMinimize: () => void;
  onExit: () => void;
  /** The phone layout: tighter, and without the second minimise button (back does the same). */
  compact?: boolean;
  /** Buttons shown before stop, e.g. casting in the phone layout. */
  actions?: ReactNode;
}) {
  return (
    <div
      className={clsx(
        'absolute inset-x-0 top-0 z-10 flex items-center bg-gradient-to-b from-black/80 to-transparent transition-opacity duration-300',
        compact ? 'gap-1 px-2 pt-2 pb-10' : 'gap-4 px-4 pt-4 pb-12 sm:px-6',
        barVisibility(visible),
      )}
    >
      <button
        onClick={onMinimize}
        className="rounded-full p-2 text-white hover:bg-white/15"
        aria-label={t('player.video.playerBars.back')}
        title={t('player.video.playerBars.backToMini')}
      >
        <ArrowLeft size={26} />
      </button>
      <div className="min-w-0 flex-1">
        <div className={clsx('truncate font-semibold', compact ? 'text-base' : 'text-lg')}>
          <TitleLink part={title} onNavigate={onNavigate} />
        </div>
        {subtitle && subtitle.length > 0 && (
          <div className="truncate text-sm text-white/70">
            {subtitle.map((part, i) => (
              <span key={i}>
                {i > 0 && ' · '}
                <TitleLink part={part} onNavigate={onNavigate} />
              </span>
            ))}
          </div>
        )}
      </div>
      {group &&
        (onOpenPicker ? (
          <button
            data-testid="syncplay-badge"
            onClick={onOpenPicker}
            className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-sm text-accent hover:bg-white/20"
            aria-label={t('player.picker.open')}
            title={`${t('player.video.playerBars.watchingWith', { names: group.Participants.join(', ') })} · ${t('player.picker.open')}`}
          >
            <Users size={15} />
            <span className="hidden sm:inline">{group.GroupName} ·</span> {group.Participants.length}
          </button>
        ) : (
          <span
            data-testid="syncplay-badge"
            className="hidden items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-sm text-accent sm:flex"
            title={t('player.video.playerBars.watchingWith', { names: group.Participants.join(', ') })}
          >
            <Users size={15} /> {group.GroupName} · {group.Participants.length}
          </span>
        ))}
      {actions}
      {!compact && (
        <button
          onClick={onMinimize}
          className="rounded-full p-2 text-white hover:bg-white/15"
          aria-label={t('player.video.playerBars.minimizePlayer')}
          title={t('player.video.playerBars.minimizePlayer')}
        >
          <ChevronDown size={26} />
        </button>
      )}
      <button
        onClick={onExit}
        className="rounded-full p-2 text-white hover:bg-white/15"
        aria-label={t('common.stopPlayback')}
        title={t('common.stopPlayback')}
      >
        <X size={26} />
      </button>
    </div>
  );
}

/** The circular arrow of a skip button, with the seconds inside it. */
function SkipIcon({ seconds, forward, size }: { seconds: number; forward: boolean; size: number }) {
  const Icon = forward ? RotateCw : RotateCcw;
  return (
    <span className="relative">
      <Icon size={size} />
      <span className={clsx('absolute inset-0 flex items-center justify-center font-bold', size > 30 ? 'text-[11px]' : 'text-[8px]')}>
        {seconds}
      </span>
    </span>
  );
}

/** Play and skip in the middle of the picture, where a thumb reaches them, in the phone layout. */
export function CenterControls({
  visible,
  playing,
  seekSteps,
  onTogglePlay,
  onSkip,
}: {
  visible: boolean;
  playing: boolean;
  seekSteps: SeekSteps;
  onTogglePlay: () => void;
  onSkip: (seconds: number) => void;
}) {
  const button = clsx(
    'flex items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-colors active:bg-white/25',
    visible ? 'pointer-events-auto' : 'pointer-events-none',
  );
  return (
    <div
      data-testid="player-center-controls"
      className={clsx(
        'pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-10 transition-opacity duration-300 sm:gap-16',
        visible ? 'opacity-100' : 'opacity-0',
      )}
    >
      <button
        onClick={() => onSkip(-seekSteps.back)}
        className={clsx(button, 'h-14 w-14')}
        tabIndex={visible ? undefined : -1}
        aria-label={t('player.video.playerBars.backSeconds', { back: seekSteps.back })}
      >
        <SkipIcon seconds={seekSteps.back} forward={false} size={32} />
      </button>
      <button
        onClick={onTogglePlay}
        className={clsx(button, 'h-18 w-18')}
        tabIndex={visible ? undefined : -1}
        aria-label={playing ? t('common.pause') : t('common.play')}
      >
        {playing ? <Pause size={38} fill="currentColor" /> : <Play size={38} fill="currentColor" className="ml-1" />}
      </button>
      <button
        onClick={() => onSkip(seekSteps.forward)}
        className={clsx(button, 'h-14 w-14')}
        tabIndex={visible ? undefined : -1}
        aria-label={t('player.video.playerBars.forwardSeconds', { forward: seekSteps.forward })}
      >
        <SkipIcon seconds={seekSteps.forward} forward size={32} />
      </button>
    </div>
  );
}

/**
 * The controls along the bottom of the full-screen player: the seek bar, then play, skip and
 * volume on the left, and on the right the indicators, the menus (passed as children) and full screen.
 * In the phone layout play and skip are in the middle of the picture instead (see CenterControls),
 * there is no volume (the phone's buttons do that) and the indicators get a line of their own.
 */
export function ControlBar({
  visible,
  playing,
  currentTime,
  duration,
  buffered,
  markers,
  renderPreview,
  seekSteps,
  muted,
  volume,
  isFullscreen,
  onSeek,
  onTogglePlay,
  onSkip,
  onNext,
  onMutedChange,
  onVolumeChange,
  onToggleFullscreen,
  indicators,
  children,
  compact,
}: {
  visible: boolean;
  playing: boolean;
  currentTime: number;
  duration: number;
  buffered: number;
  markers?: number[];
  /** Draws the trickplay thumbnail for a position on the seek bar, when the video has them. */
  renderPreview?: (seconds: number) => ReactNode;
  seekSteps: SeekSteps;
  muted: boolean;
  volume: number;
  isFullscreen: boolean;
  onSeek: (seconds: number) => void;
  onTogglePlay: () => void;
  /** Skips by a number of seconds; negative is back. */
  onSkip: (seconds: number) => void;
  /** Present when there is a next item to go to. */
  onNext?: () => void;
  onMutedChange: (muted: boolean | ((muted: boolean) => boolean)) => void;
  onVolumeChange: (volume: number) => void;
  onToggleFullscreen: () => void;
  /** What is shown before the menus: the sleep timer, when it ends, the speed, how it is played. */
  indicators?: ReactNode;
  children?: ReactNode;
  compact?: boolean;
}) {
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  // Turning the wheel over the speaker or its slider changes the volume.
  const volumeRef = useWheelVolume(muted ? 0 : volume, (next) => {
    onVolumeChange(next);
    onMutedChange(false);
  });
  const remaining = duration - currentTime;
  return (
    <div
      className={clsx(
        'absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/60 to-transparent transition-opacity duration-300',
        compact ? 'px-3 pt-12 pb-2' : 'px-4 pt-16 pb-4 sm:px-6',
        barVisibility(visible),
      )}
    >
      {compact && <div className="mb-1 flex min-h-5 flex-wrap items-center gap-y-1 text-sm empty:hidden">{indicators}</div>}
      <div className={clsx('flex items-center text-white/80 tabular-nums', compact ? 'gap-2 text-xs' : 'gap-3 text-sm')}>
        <span className={compact ? 'w-12' : 'w-16'}>{formatClock(currentTime)}</span>
        <SeekBar
          className="flex-1"
          current={currentTime}
          duration={duration}
          buffered={buffered}
          onSeek={onSeek}
          markers={markers}
          renderPreview={renderPreview}
          previewWidth={renderPreview ? TRICKPLAY_PREVIEW_WIDTH : undefined}
        />
        <span className={clsx('text-right', compact ? 'w-12' : 'w-16')}>-{formatClock(Math.max(0, remaining))}</span>
      </div>
      {compact ? (
        // Wraps rather than pushing full screen off a narrow screen.
        <div className="mt-1 flex flex-wrap items-center justify-end">
          {onNext && (
            <ControlButton label={t('common.next')} onClick={onNext}>
              <SkipForward size={22} fill="currentColor" />
            </ControlButton>
          )}
          <div className="flex-1" />
          {children}
          <ControlButton
            label={isFullscreen ? t('player.video.playerBars.exitFullScreen') : t('player.video.playerBars.fullScreen')}
            onClick={onToggleFullscreen}
          >
            {isFullscreen ? <Minimize size={22} /> : <Maximize size={22} />}
          </ControlButton>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-1 sm:gap-2">
          <ControlButton label={playing ? t('common.pause') : t('common.play')} onClick={onTogglePlay}>
            {playing ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" />}
          </ControlButton>
          <ControlButton label={t('player.video.playerBars.backSeconds', { back: seekSteps.back })} onClick={() => onSkip(-seekSteps.back)}>
            <SkipIcon seconds={seekSteps.back} forward={false} size={24} />
          </ControlButton>
          <ControlButton
            label={t('player.video.playerBars.forwardSeconds', { forward: seekSteps.forward })}
            onClick={() => onSkip(seekSteps.forward)}
          >
            <SkipIcon seconds={seekSteps.forward} forward size={24} />
          </ControlButton>
          {onNext && (
            <ControlButton label={t('common.next')} onClick={onNext}>
              <SkipForward size={24} fill="currentColor" />
            </ControlButton>
          )}
          <div ref={volumeRef} className="group/vol ml-1 flex items-center">
            <ControlButton
              label={muted ? t('player.video.playerBars.unmute') : t('player.video.playerBars.mute')}
              onClick={() => onMutedChange((m) => !m)}
            >
              <VolumeIcon size={24} />
            </ControlButton>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => {
                onVolumeChange(Number(e.target.value));
                onMutedChange(false);
              }}
              className="w-0 opacity-0 transition-all group-hover/vol:w-24 group-hover/vol:opacity-100 focus:w-24 focus:opacity-100"
              aria-label={t('player.video.playerBars.volume')}
            />
          </div>

          <div className="flex-1" />

          {indicators}
          {children}
          <ControlButton
            label={isFullscreen ? t('player.video.playerBars.exitFullScreen') : t('player.video.playerBars.fullScreen')}
            onClick={onToggleFullscreen}
          >
            {isFullscreen ? <Minimize size={24} /> : <Maximize size={24} />}
          </ControlButton>
        </div>
      )}
    </div>
  );
}
