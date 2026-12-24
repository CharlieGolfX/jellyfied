import clsx from 'clsx';
import { CalendarDays, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { cardImage, imageSrc } from '@/api/images';
import { MEDIA } from '@/api/queries';
import type { BaseItemDto, ItemsResult } from '@/api/types';
import { useApi, useSession } from '@/auth/AuthProvider';
import { Checkbox } from '@/components/ui/Form';
import { PageSpinner } from '@/components/ui/Spinner';
import { EmptyState, ErrorState, Img } from '@/components/ui/States';
import { t } from '@/i18n';
import { inLibrary, localDay, missingByShow, UPCOMING_DAYS, upcomingByDay, type MissingShow } from '@/lib/calendar';
import { episodeLabel, formatDay } from '@/lib/format';
import { readString, writeString } from '@/lib/storage';
import { usePageTitle } from '@/lib/usePageTitle';
import { usePlay } from '@/player/usePlay';

type TabId = 'upcoming' | 'missing';
const TABS: { id: TabId; label: string }[] = [
  { id: 'upcoming', label: t('calendar.upcoming') },
  { id: 'missing', label: t('calendar.missing') },
];

type Shows = 'favorites' | 'all';
const SHOWS_KEY = 'jellyfied.calendarShows';
/** The missing episodes come this many at a time: with many long shows there can be thousands. */
const MISSING_PAGE = 3000;

function useFavoriteSeries() {
  const api = useApi();
  const { userId } = useSession();
  return useQuery({
    queryKey: [MEDIA, 'calendar-favorites', userId],
    queryFn: async () => {
      const res = await api.get<ItemsResult>('/Items', {
        userId,
        filters: 'IsFavorite',
        includeItemTypes: 'Series',
        recursive: true,
        enableImages: false,
        enableUserData: false,
      });
      return new Set(res.Items.map((i) => i.Id));
    },
    staleTime: 5 * 60_000,
  });
}

/** Now, moved on every minute, so Today and Tomorrow follow midnight. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function dayTitle(day: string, now: Date): string {
  if (day === localDay(now)) return t('calendar.today');
  if (day === localDay(new Date(now.getTime() + 86_400_000))) return t('calendar.tomorrow');
  return formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' });
}

function Poster({ item }: { item: BaseItemDto }) {
  const api = useApi();
  return (
    <Img src={imageSrc(api, cardImage(item, 'poster'), 96)} className="aspect-[2/3] w-10 shrink-0 rounded-sm bg-base-700 object-cover" />
  );
}

function NothingThere({ title, favorites }: { title: string; favorites: boolean }) {
  return (
    <EmptyState icon={<CalendarDays size={44} strokeWidth={1.25} />} title={title}>
      {favorites ? t('calendar.onlyFavorites') : t('calendar.placeholdersHint')}
    </EmptyState>
  );
}

function Upcoming({ series, now }: { series?: Set<string>; now: Date }) {
  const api = useApi();
  const { userId } = useSession();
  const play = usePlay();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [MEDIA, 'calendar-upcoming', userId],
    queryFn: () =>
      api.get<ItemsResult>('/Shows/Upcoming', {
        userId,
        limit: 500,
        fields: ['PrimaryImageAspectRatio'],
        imageTypeLimit: 1,
        enableImageTypes: ['Primary', 'Thumb'],
      }),
    staleTime: 15 * 60_000,
  });

  if (isLoading) return <PageSpinner />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  const days = upcomingByDay(data?.Items ?? [], { now, series });
  if (days.length === 0) return <NothingThere title={t('calendar.nothingUpcoming', { count: UPCOMING_DAYS })} favorites={!!series} />;

  return (
    <div className="space-y-6 px-4 pt-6 sm:px-8 lg:px-10" data-testid="calendar-upcoming">
      {days.map(({ day, episodes }) => (
        <section key={day}>
          <h2 className="mb-1 text-sm font-semibold tracking-wide text-muted">{dayTitle(day, now)}</h2>
          <ul>
            {episodes.map((e) => {
              const have = inLibrary(e);
              return (
                <li key={e.Id} className="flex items-center gap-1">
                  <Link
                    to={`/item/${have ? e.Id : e.SeriesId}`}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-2 hover:bg-white/5"
                  >
                    <Poster item={e} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{e.SeriesName}</div>
                      <div className="truncate text-xs text-muted">{[episodeLabel(e), e.Name].filter(Boolean).join(' · ')}</div>
                    </div>
                  </Link>
                  {have && (
                    <button
                      onClick={() => void play(e)}
                      aria-label={t('calendar.play', { name: e.Name ?? '' })}
                      title={t('calendar.play', { name: e.Name ?? '' })}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-white/10 hover:text-fg"
                    >
                      <Play size={18} fill="currentColor" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function MissingShowRow({ show }: { show: MissingShow }) {
  return (
    <li className="flex gap-3 rounded-md px-2 py-2">
      <Link to={`/item/${show.seriesId}`} className="shrink-0">
        <Poster item={show.item} />
      </Link>
      <div className="min-w-0 flex-1">
        <Link to={`/item/${show.seriesId}`} className="flex items-baseline gap-2 hover:underline">
          <span className="truncate text-sm font-medium">{show.name}</span>
          <span className="shrink-0 text-xs text-faint">{t('calendar.missingCount', { count: show.count })}</span>
        </Link>
        {show.seasons.map((s) => (
          <p key={s.season ?? 'none'} className="mt-0.5 text-xs text-muted">
            <span className="text-fg/80">
              {s.season === 0 ? t('format.special') : s.season === null ? t('calendar.noSeason') : t('format.season', { number: s.season })}
            </span>
            {': '}
            {s.episodes.map((e, i) => (
              <span key={e.Id} title={[e.Name, formatDay(e.PremiereDate)].filter(Boolean).join(' · ')}>
                {i > 0 && ', '}
                {e.IndexNumber !== undefined && e.IndexNumber !== null ? `E${e.IndexNumber}` : (e.Name ?? '?')}
              </span>
            ))}
          </p>
        ))}
      </div>
    </li>
  );
}

function Missing({ series, now }: { series?: Set<string>; now: Date }) {
  const api = useApi();
  const { userId } = useSession();
  const [specials, setSpecials] = useState(false);
  const today = localDay(now);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [MEDIA, 'calendar-missing', userId, today],
    queryFn: async ({ signal }) => {
      const maxPremiereDate = new Date().toISOString();
      const episodes: BaseItemDto[] = [];
      for (;;) {
        const page = await api.get<ItemsResult>(
          '/Items',
          {
            userId,
            recursive: true,
            includeItemTypes: 'Episode',
            isMissing: true,
            maxPremiereDate,
            sortBy: 'SeriesSortName,ParentIndexNumber,IndexNumber',
            fields: ['PrimaryImageAspectRatio'],
            enableUserData: false,
            startIndex: episodes.length,
            limit: MISSING_PAGE,
          },
          signal,
        );
        episodes.push(...page.Items);
        if (page.Items.length < MISSING_PAGE) return episodes;
      }
    },
    staleTime: 15 * 60_000,
  });

  if (isLoading) return <PageSpinner />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  const shows = missingByShow(data ?? [], { now, series, specials });
  const total = shows.reduce((n, s) => n + s.count, 0);

  return (
    <div className="px-4 pt-4 sm:px-8 lg:px-10" data-testid="calendar-missing">
      <Checkbox checked={specials} onChange={setSpecials} label={t('calendar.showSpecials')} />
      {shows.length === 0 ? (
        <NothingThere title={t('calendar.nothingMissing')} favorites={!!series} />
      ) : (
        <>
          <p className="mb-2 text-xs text-faint">{t('calendar.missingSummary', { count: total })}</p>
          <ul>
            {shows.map((show) => (
              <MissingShowRow key={show.seriesId} show={show} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** The episodes that air soon, and those that aired but are not in the library, of the user's shows. */
export default function CalendarPage() {
  usePageTitle(t('calendar.title'));
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((option) => option.id === params.get('tab'))?.id ?? 'upcoming';
  const [shows, setShowsState] = useState<Shows>(() => (readString(SHOWS_KEY) === 'all' ? 'all' : 'favorites'));
  const setShows = (value: Shows) => {
    setShowsState(value);
    writeString(SHOWS_KEY, value);
  };
  const favorites = useFavoriteSeries();
  const now = useNow();
  const series = shows === 'favorites' ? favorites.data : undefined;

  return (
    <div className="pb-10">
      <div className="sticky top-0 z-20 border-b border-white/5 bg-base-900/90 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-8 lg:px-10">
          <h1 className="flex items-center gap-2.5 text-lg font-semibold">
            <CalendarDays size={22} className="text-accent" />
            {t('calendar.title')}
          </h1>
          <div className="flex gap-1 overflow-x-auto scrollbar-none" role="tablist">
            {TABS.map((option) => (
              <button
                key={option.id}
                role="tab"
                aria-selected={tab === option.id}
                onClick={() => setParams({ tab: option.id }, { replace: true })}
                className={clsx(
                  'relative h-9 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors',
                  tab === option.id ? 'text-fg' : 'text-muted hover:text-fg',
                )}
              >
                {option.label}
                {tab === option.id && <span className="absolute inset-x-3 -bottom-[13px] h-[3px] rounded-t bg-accent" />}
              </button>
            ))}
          </div>
          <div className="ml-auto flex rounded-md bg-white/5 p-0.5 text-xs" role="group" aria-label={t('calendar.whichShows')}>
            {(['favorites', 'all'] as const).map((value) => (
              <button
                key={value}
                onClick={() => setShows(value)}
                aria-pressed={shows === value}
                className={clsx('rounded px-2.5 py-1.5 font-medium', shows === value ? 'bg-white/10 text-fg' : 'text-muted hover:text-fg')}
              >
                {value === 'favorites' ? t('calendar.favoriteShows') : t('calendar.allShows')}
              </button>
            ))}
          </div>
        </div>
      </div>
      {shows === 'favorites' && favorites.isLoading ? (
        <PageSpinner />
      ) : shows === 'favorites' && favorites.error ? (
        <ErrorState error={favorites.error} onRetry={() => favorites.refetch()} />
      ) : tab === 'upcoming' ? (
        <Upcoming series={series} now={now} />
      ) : (
        <Missing series={series} now={now} />
      )}
    </div>
  );
}
