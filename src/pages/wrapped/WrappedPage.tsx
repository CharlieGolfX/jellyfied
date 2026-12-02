import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { backdropSrc, cardImage, imageSrc } from '@/api/images';
import { useApi, useCurrentUser, useSession } from '@/auth/AuthProvider';
import { PageSpinner } from '@/components/ui/Spinner';
import { EmptyState, ErrorState, Img } from '@/components/ui/States';
import { formatDate, formatDuration, formatNumber } from '@/lib/format';
import { usePageTitle } from '@/lib/usePageTitle';
import { loadWrapped, type TopTitle, type WrappedYear } from '@/lib/wrapped';
import { loadSample, SAMPLES, type Sample } from '@/lib/wrappedSample';
import { markWrappedSeen, thisYear, wrappedYear } from '@/lib/wrappedSeason';
import { currentLanguage, t } from '@/i18n';
import { SharePoster } from './SharePoster';

interface Slide {
  id: string;
  /** A flat colour, like light through a gel. Slides about a title show its picture over it. */
  color: string;
  /** Dark text, for the light colours. */
  dark?: boolean;
  /** The title whose picture fills the screen. */
  titleId?: string;
  body: ReactNode;
}

const percent = (share: number) => formatNumber(share, { style: 'percent', maximumFractionDigits: 0 });
const longDay = (date: Date) => formatDate(date.toISOString(), { day: 'numeric', month: 'long' });
/** 7 January 2024 was a Sunday. */
const weekdayName = (weekday: number) => formatDate(new Date(2024, 0, 7 + weekday).toISOString(), { weekday: 'long' });

function Heading({ children }: { children: ReactNode }) {
  return <h1 className="max-w-[18ch] text-4xl leading-[1.05] font-black tracking-tight text-balance sm:text-6xl">{children}</h1>;
}

function Line({ children }: { children: ReactNode }) {
  return <p className="max-w-[46ch] text-lg leading-snug sm:text-xl">{children}</p>;
}

/** The runners-up, with their pictures. */
function Ranking({ titles, year, detail }: { titles: TopTitle[]; year: WrappedYear; detail: (title: TopTitle) => string }) {
  const api = useApi();
  if (titles.length < 2) return null;
  return (
    <ol start={2} className="max-w-md space-y-2.5">
      {titles.slice(1).map((title) => {
        const item = year.art.get(title.id);
        const src = item && imageSrc(api, cardImage(item, 'poster'), 120);
        return (
          <li key={title.id} className="flex items-center gap-3">
            <span className="h-15 w-10 shrink-0 overflow-hidden rounded-sm bg-white/15">
              {src && <Img src={src} className="h-full w-full object-cover" fallback={null} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{title.name}</span>
              <span className="block text-sm tabular-nums opacity-80">{detail(title)}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Months({ months }: { months: number[] }) {
  const max = Math.max(1, ...months);
  const name = (i: number, month: 'long' | 'narrow') => new Date(2024, i, 1).toLocaleDateString(currentLanguage(), { month });
  return (
    <ol className="flex h-36 max-w-lg gap-1.5 sm:gap-2.5">
      {months.map((seconds, i) => (
        <li key={i} className="flex flex-1 flex-col justify-end gap-1.5 text-center text-xs">
          <span className="sr-only">{`${name(i, 'long')}: ${formatDuration(seconds)}`}</span>
          <span
            aria-hidden
            className={clsx('block rounded-t-sm', seconds === max ? 'bg-star' : 'bg-white/35')}
            style={{ height: seconds ? `${Math.max(3, (seconds / max) * 100)}%` : '2px' }}
          />
          <span aria-hidden>{name(i, 'narrow')}</span>
        </li>
      ))}
    </ol>
  );
}

function buildSlides(year: WrappedYear, name: string): Slide[] {
  const w = year.data;
  const hours = Math.round(w.seconds / 3600);
  const [show, film] = [w.topShows[0], w.topFilms[0]];
  const episodes = (x: TopTitle) => t('wrapped.show.detail', { count: x.count, n: formatNumber(x.count), time: formatDuration(x.seconds) });
  const plays = (x: TopTitle) =>
    x.count > 1 ? t('wrapped.film.detail', { count: x.count, time: formatDuration(x.seconds) }) : formatDuration(x.seconds);
  const month = w.months.indexOf(Math.max(...w.months));
  const slides: (Slide | false | undefined)[] = [
    {
      id: 'intro',
      color: '#33158a',
      titleId: undefined,
      body: (
        <>
          <p className="text-[34vw] leading-[0.8] font-black tracking-tighter text-star sm:text-[22rem]">{w.year}</p>
          <Heading>{t('wrapped.intro.heading', { name })}</Heading>
          <Line>
            {w.since
              ? t('wrapped.intro.since', { date: formatDate(w.since.toISOString(), { dateStyle: 'long' }) })
              : t('wrapped.intro.line')}
          </Line>
        </>
      ),
    },
    {
      id: 'time',
      color: '#0b4a8f',
      body: (
        <>
          <Heading>{t('wrapped.time.heading', { count: hours, n: formatNumber(hours) })}</Heading>
          <Line>
            {t('wrapped.time.line', {
              count: w.daysActive,
              films: t('wrapped.count.films', { count: w.films, n: formatNumber(w.films) }),
              episodes: t('wrapped.count.episodes', { count: w.episodes, n: formatNumber(w.episodes) }),
            })}
          </Line>
          <Months months={w.months} />
          <Line>
            {t('wrapped.time.month', { month: new Date(2024, month, 1).toLocaleDateString(currentLanguage(), { month: 'long' }) })}
          </Line>
        </>
      ),
    },
    show && {
      id: 'show',
      color: '#5b1d6f',
      titleId: show.id,
      body: (
        <>
          <Line>{t('wrapped.show.lead')}</Line>
          <Heading>{show.name}</Heading>
          <Line>{episodes(show)}</Line>
          <Ranking titles={w.topShows} year={year} detail={episodes} />
        </>
      ),
    },
    film && {
      id: 'film',
      color: '#0a5c63',
      titleId: film.id,
      body: (
        <>
          <Line>{t('wrapped.film.lead')}</Line>
          <Heading>{film.name}</Heading>
          <Line>{plays(film)}</Line>
          <Ranking titles={w.topFilms} year={year} detail={plays} />
          {w.rewatched && w.rewatched.id !== film.id && (
            <Line>{t('wrapped.film.rewatched', { name: w.rewatched.name, count: w.rewatched.count })}</Line>
          )}
        </>
      ),
    },
    w.genres.length > 0 && {
      id: 'genres',
      color: '#8a1f4f',
      body: (
        <>
          <Heading>{t('wrapped.genres.heading', { name: w.genres[0].name })}</Heading>
          {/* Each genre as large as its share of the year. */}
          <ol className="space-y-1">
            {w.genres.slice(0, 6).map((g) => (
              <li key={g.name} className="flex items-baseline gap-3">
                <span
                  className="min-w-0 truncate leading-tight font-black tracking-tight"
                  style={{ fontSize: `clamp(1.1rem, ${(1.1 + 2.6 * (g.share / w.genres[0].share)).toFixed(2)}rem, 11vw)` }}
                >
                  {g.name}
                </span>
                <span className="shrink-0 tabular-nums opacity-85">{percent(g.share)}</span>
              </li>
            ))}
          </ol>
          {w.decade && <Line>{t('wrapped.genres.decade', { decade: w.decade.start, share: percent(w.decade.share) })}</Line>}
        </>
      ),
    },
    {
      id: 'habits',
      color: '#33158a',
      titleId: w.binge?.id,
      body: (
        <>
          <Heading>
            {w.binge
              ? t('wrapped.habits.binge', { count: w.binge.episodes, name: w.binge.name })
              : t('wrapped.habits.weekday', { weekday: w.weekday == null ? '' : weekdayName(w.weekday) })}
          </Heading>
          {w.binge && w.binge.date.getTime() !== w.busiestDay?.date.getTime() && (
            <Line>{t('wrapped.habits.bingeDay', { date: longDay(w.binge.date) })}</Line>
          )}
          {w.binge && w.weekday != null && <Line>{t('wrapped.habits.weekdayLine', { weekday: weekdayName(w.weekday) })}</Line>}
          {w.busiestDay && (
            <Line>{t('wrapped.habits.busiest', { date: longDay(w.busiestDay.date), time: formatDuration(w.busiestDay.seconds) })}</Line>
          )}
          {w.streak > 1 && <Line>{t('wrapped.habits.streak', { count: w.streak })}</Line>}
        </>
      ),
    },
    w.musicSeconds >= 600 && {
      id: 'music',
      color: '#0b4a8f',
      body: (
        <>
          <Heading>{t('wrapped.music.heading', { time: formatDuration(w.musicSeconds) })}</Heading>
          <Line>{t('wrapped.music.line', { count: w.songPlays, n: formatNumber(w.songPlays) })}</Line>
        </>
      ),
    },
    {
      id: 'persona',
      color: '#f2b01e',
      dark: true,
      body: (
        <>
          <Line>{t('wrapped.persona.lead')}</Line>
          <Heading>{t(`wrapped.persona.${w.persona}.name`)}</Heading>
          <Line>{t(`wrapped.persona.${w.persona}.line`)}</Line>
        </>
      ),
    },
    { id: 'share', color: '#150a30', body: <SharePoster year={year} name={name} /> },
  ];
  return slides.filter((s): s is Slide => Boolean(s));
}

function Story({ year, name, note, onClose }: { year: WrappedYear; name: string; note?: string; onClose: () => void }) {
  const api = useApi();
  const slides = buildSlides(year, name);
  const [at, setAt] = useState(0);
  const slide = slides[at];
  const go = (step: number) => setAt((i) => Math.min(slides.length - 1, Math.max(0, i + step)));
  const touch = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') setAt((i) => Math.min(slides.length - 1, i + 1));
      else if (e.key === 'ArrowLeft') setAt((i) => Math.max(0, i - 1));
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slides.length, onClose]);

  const item = slide.titleId ? year.art.get(slide.titleId) : undefined;
  const picture = item && (backdropSrc(api, item, 1920) ?? imageSrc(api, cardImage(item, 'poster'), 1080));
  const control = clsx(
    'inline-flex h-11 items-center gap-1.5 rounded-full px-4 font-semibold disabled:opacity-35',
    slide.dark ? 'bg-black/10 hover:bg-black/20' : 'bg-black/30 hover:bg-black/45',
  );

  return (
    <main
      className={clsx(
        'fixed inset-0 z-30 flex flex-col overflow-hidden transition-colors duration-500 motion-reduce:transition-none',
        slide.dark ? 'text-[#1b1030]' : 'text-white',
      )}
      style={{ backgroundColor: slide.color }}
      data-testid="wrapped"
      // Left and right go from slide to slide (see spatialNav).
      data-own-arrows="x"
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const start = touch.current;
        touch.current = null;
        if (!start) return;
        const [dx, dy] = [e.changedTouches[0].clientX - start.x, e.changedTouches[0].clientY - start.y];
        if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) go(dx < 0 ? 1 : -1);
      }}
    >
      {picture && (
        <div key={`picture-${slide.id}`} aria-hidden className="absolute inset-0 animate-fade-in motion-reduce:animate-none">
          <Img src={picture} className="h-full w-full object-cover object-top" fallback={null} />
          <div
            className="absolute inset-0"
            style={{ background: `linear-gradient(to top, ${slide.color} 8%, ${slide.color}d9 42%, ${slide.color}26 100%)` }}
          />
        </div>
      )}
      <header className="relative flex items-center gap-4 px-5 pt-[max(1rem,env(safe-area-inset-top))] sm:px-10">
        <div className="flex flex-1 gap-1.5" aria-hidden>
          {slides.map((s, i) => (
            <span key={s.id} className={clsx('h-1 flex-1 rounded-full bg-current', i > at && 'opacity-30')} />
          ))}
        </div>
        <button onClick={onClose} aria-label={t('common.close')} className={clsx(control, 'w-11 justify-center px-0')}>
          <X size={20} />
        </button>
      </header>
      <p className="sr-only" aria-live="polite">
        {t('wrapped.slide', { number: at + 1, total: slides.length })}
      </p>
      {/* A slide of its own each time, so it starts at its top. */}
      <div key={slide.id} className="relative flex min-h-0 flex-1 flex-col overflow-y-auto">
        <section className="mx-auto mt-auto w-full max-w-6xl animate-fade-in space-y-5 px-5 py-6 motion-reduce:animate-none sm:px-10">
          {slide.body}
        </section>
      </div>
      <footer className="relative mx-auto flex w-full max-w-6xl items-center gap-3 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-10">
        <button className={control} onClick={() => go(-1)} disabled={at === 0}>
          <ChevronLeft size={18} />
          {t('wrapped.back')}
        </button>
        <button className={control} onClick={() => go(1)} disabled={at === slides.length - 1}>
          {t('wrapped.next')}
          <ChevronRight size={18} />
        </button>
        {note && <span className="min-w-0 truncate text-sm opacity-85">{note}</span>}
      </footer>
    </main>
  );
}

/**
 * The year in review. Open through December and January; administrators can open any year at any
 * time, with their own playtime or a made-up year, from Server dashboard > Debug.
 */
export default function WrappedPage() {
  const api = useApi();
  const navigate = useNavigate();
  const { userId, userName } = useSession();
  const { data: user, isLoading: userLoading } = useCurrentUser();
  const [params] = useSearchParams();
  const season = wrappedYear();
  const debug = user?.Policy?.IsAdministrator ? params.get('debug') : null;
  const asked = Number(params.get('year'));
  const year = debug ? (Number.isInteger(asked) && asked > 2000 && asked < 3000 ? asked : thisYear()) : season;
  const sample = (SAMPLES as readonly string[]).includes(debug ?? '') ? (debug as Sample) : null;
  usePageTitle(year ? t('wrapped.title', { year }) : t('wrapped.name'));

  const query = useQuery({
    queryKey: ['wrapped', userId, year, sample ?? 'own'],
    enabled: !userLoading && year != null,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => (sample ? loadSample(api, userId, sample, year!, signal) : loadWrapped(api, userId, year!, signal)),
  });
  // Looking at it counts as seen; looking at a test doesn't.
  const ready = query.data?.data.enough && !debug;
  useEffect(() => {
    if (ready && year != null) markWrappedSeen(userId, year);
  }, [ready, userId, year]);

  const close = () => navigate(debug ? '/admin/debug' : '/', { replace: true });
  if (userLoading || (year != null && query.isLoading)) return <PageSpinner />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (year == null || !query.data || !query.data.data.enough) {
    return (
      <main className="flex min-h-full flex-col items-center justify-center gap-2">
        <EmptyState title={year == null ? t('wrapped.closed.title') : t('wrapped.little.title', { year })}>
          {year == null ? t('wrapped.closed.hint') : t('wrapped.little.hint')}
        </EmptyState>
        <button onClick={close} className="rounded-md bg-white/10 px-4 py-2 text-sm hover:bg-white/20">
          {t('common.close')}
        </button>
      </main>
    );
  }
  return (
    <Story
      year={query.data}
      name={user?.Name ?? userName}
      note={debug ? (sample ? t('wrapped.debugSample') : t('wrapped.debugOwn')) : undefined}
      onClose={close}
    />
  );
}
