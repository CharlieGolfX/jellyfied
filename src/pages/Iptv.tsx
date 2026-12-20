import { Play, Search, TvMinimalPlay, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Select } from '@/components/ui/Form';
import { PageSpinner } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useIptvChannels, useIptvGuide } from '@/iptv/api';
import { countryName, filterChannels, filterOptions, readFilter, type IptvChannel } from '@/iptv/playlist';
import { nowAndNext, type Programme } from '@/iptv/xmltv';
import { formatNumber } from '@/lib/format';
import { formatTimeOfDay, useTimeFormat } from '@/lib/timeFormat';
import { usePageTitle } from '@/lib/usePageTitle';
import { useRowWindow } from '@/lib/useRowWindow';
import { useIsAdmin } from '@/auth/AuthProvider';
import { ChannelLogo } from './iptv/ChannelLogo';
import { RelaySwitch } from './iptv/RelaySwitch';
import { useNow } from './liveTv/shared';
import { t } from '@/i18n';

function Badge({ children, title }: { children: string; title?: string }) {
  return (
    <span title={title} className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-muted">
      {children}
    </span>
  );
}

function ChannelRow({
  channel,
  search,
  programmes,
  now,
}: {
  channel: IptvChannel;
  search: string;
  programmes: Programme[] | undefined;
  now: number;
}) {
  const [format] = useTimeFormat();
  const { now: current } = nowAndNext(programmes, now);
  const about = [channel.country ? countryName(channel.country) : '', ...channel.categories].filter(Boolean).join(' · ');
  return (
    <li className="h-18">
      <Link
        to={`/iptv/watch/${channel.id}${search}`}
        className="group flex h-full items-center gap-4 rounded-md px-2 transition-colors hover:bg-white/5"
      >
        <ChannelLogo channel={channel} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate font-medium">{channel.name}</span>
            {channel.quality && <Badge>{channel.quality}</Badge>}
            {channel.geoBlocked && <Badge title={t('iptv.geoBlockedHint')}>{t('iptv.geoBlocked')}</Badge>}
            {channel.notAlways && <Badge title={t('iptv.notAlwaysHint')}>{t('iptv.notAlways')}</Badge>}
          </span>
          {current ? (
            <>
              <span className="block truncate text-sm text-muted">
                {current.title}
                <span className="text-faint tabular-nums">
                  {' · '}
                  {formatTimeOfDay(new Date(current.start), format)} – {formatTimeOfDay(new Date(current.stop), format)}
                </span>
              </span>
              <span className="mt-1 block h-0.5 max-w-md overflow-hidden rounded bg-white/10">
                <span
                  className="block h-full bg-accent"
                  style={{ width: `${((now - current.start) / (current.stop - current.start)) * 100}%` }}
                />
              </span>
            </>
          ) : (
            <span className="block truncate text-sm text-faint">{about}</span>
          )}
        </span>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-fg transition-colors group-hover:bg-accent-fill group-hover:text-accent-ink">
          <Play size={16} fill="currentColor" className="ml-0.5" />
        </span>
      </Link>
    </li>
  );
}

function ChannelList({ channels, all, search }: { channels: IptvChannel[]; all: IptvChannel[]; search: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const win = useRowWindow(ref, channels.length);
  const programmes = useIptvGuide(all);
  const now = useNow();
  return (
    <ul
      ref={ref}
      data-testid="iptv-channels"
      className="grid grid-cols-1 gap-x-6 xl:grid-cols-2"
      style={{ paddingTop: win.padTop, paddingBottom: win.padBottom }}
    >
      {channels.slice(win.from, win.to).map((c) => (
        <ChannelRow key={c.id} channel={c} search={search} programmes={programmes(c)} now={now} />
      ))}
    </ul>
  );
}

/** IPTV: every source's channels in one list, with a search and filters. */
export default function IptvPage() {
  usePageTitle(t('iptv.title'));
  const isAdmin = useIsAdmin();
  const [params, setParams] = useSearchParams();
  const { available, allowRelay, channels, isLoading, error, failed, refetch } = useIptvChannels();
  const filter = readFilter(params);
  // Typing shows in the box at once; the address follows a moment later, and the list when there is time.
  const [query, setQuery] = useState(filter.query);
  const deferred = useDeferredValue(query);
  const { category, country } = filter;

  const set = (key: string, value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  useEffect(() => {
    if (query === (params.get('q') ?? '')) return;
    const timer = window.setTimeout(() => set('q', query), 300);
    return () => window.clearTimeout(timer);
    // Only typing starts the wait, not the address changing.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps
  }, [query]);

  const options = useMemo(() => filterOptions(channels), [channels]);
  const found = useMemo(() => filterChannels(channels, { query: deferred, category, country }), [channels, deferred, category, country]);
  // What the player goes through with previous and next is the list as it is here.
  const search = useMemo(() => {
    const p = new URLSearchParams();
    if (deferred.trim()) p.set('q', deferred.trim());
    if (category) p.set('category', category);
    if (country) p.set('country', country);
    return p.size ? `?${p}` : '';
  }, [deferred, category, country]);

  if (isLoading) return <PageSpinner />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!available || channels.length === 0) {
    return (
      <EmptyState icon={<TvMinimalPlay size={48} strokeWidth={1.25} />} title={available ? t('liveTv.noChannels') : t('iptv.off')}>
        {isAdmin ? (
          <Link to="/admin/iptv" className="font-semibold text-accent hover:underline">
            {t('iptv.setUp')}
          </Link>
        ) : (
          t('iptv.askAdmin')
        )}
      </EmptyState>
    );
  }

  return (
    <div className="px-4 py-6 sm:px-8 lg:px-10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <h1 className="text-2xl font-bold tracking-tight">
          {t('iptv.title')}{' '}
          <span className="ml-1 text-sm font-normal text-muted tabular-nums" role="status">
            {t('iptv.channelCount', { count: found.length, n: formatNumber(found.length) })}
          </span>
        </h1>
        {allowRelay && (
          <div className="w-full sm:w-96">
            <RelaySwitch />
          </div>
        )}
      </div>
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1">
          <Search size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('iptv.searchChannels')}
            aria-label={t('iptv.searchChannels')}
            autoComplete="off"
            spellCheck={false}
            className="h-10 w-full rounded-md bg-base-950/60 pr-10 pl-10 text-sm text-fg ring-1 ring-white/10 placeholder:text-faint focus:ring-2 focus:ring-accent focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              aria-label={t('search.clear')}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-faint hover:text-fg"
            >
              <X size={16} />
            </button>
          )}
        </div>
        <div className="w-full sm:w-52">
          <Select value={category} onChange={(e) => set('category', e.target.value)} aria-label={t('iptv.category')}>
            <option value="">{t('iptv.allCategories')}</option>
            {options.categories.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label} ({formatNumber(o.n)})
              </option>
            ))}
          </Select>
        </div>
        <div className="w-full sm:w-52">
          <Select value={country} onChange={(e) => set('country', e.target.value)} aria-label={t('iptv.country')}>
            <option value="">{t('iptv.allCountries')}</option>
            {options.countries.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label} ({formatNumber(o.n)})
              </option>
            ))}
          </Select>
        </div>
      </div>
      {failed.length > 0 && <p className="mb-4 text-sm text-star">{t('iptv.sourcesFailed', { names: failed.join(', ') })}</p>}
      {found.length === 0 ? (
        <EmptyState title={t('iptv.nothingFound')}>{t('iptv.nothingFoundHint')}</EmptyState>
      ) : (
        <ChannelList channels={found} all={channels} search={search} />
      )}
    </div>
  );
}
