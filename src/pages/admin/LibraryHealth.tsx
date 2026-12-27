import { ChevronDown, ChevronRight, ExternalLink, HeartPulse, RefreshCw, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import type { ItemsResult, VirtualFolderInfo } from '@/api/types';
import { ApiError, type JellyfinApi } from '@/api/client';
import { useApi } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { t } from '@/i18n';
import { episodeLabel, formatDateTime, formatNumber } from '@/lib/format';
import { AdminPage, StatusPill } from './shared';
import { CHECKS, HEALTH_FIELDS, HEALTH_TYPES, HealthCollector, type CheckId, type Found, type HealthReport } from './healthChecks';

/** Libraries that hold films, shows or other videos. */
const VIDEO_LIBRARIES = new Set(['movies', 'tvshows', 'homevideos', 'musicvideos', 'mixed']);
const PAGE = 500;
/** How many problems of a kind are listed before "Show all". */
const SHOWN = 50;

interface Progress {
  library: string;
  done: number;
  total: number;
}

interface Result {
  report: HealthReport;
  at: string;
  checked: number;
  /** Libraries this account may not open. */
  skipped: number;
}

/** The last result, kept while the app is open, so leaving the page and coming back keeps it. */
let lastResult: Result | null = null;

/**
 * Goes through every video library this account can open, a page of items at a time. The list of
 * libraries has all of them, but Jellyfin only gives an administrator the items of those they have
 * access to, and answers 401 for the others, as if the session had ended.
 */
async function checkLibraries(api: JellyfinApi, signal: AbortSignal, onProgress: (p: Progress) => void): Promise<Result> {
  const all = (await api.get<VirtualFolderInfo[]>('/Library/VirtualFolders', undefined, signal)).filter(
    (l) => l.ItemId && VIDEO_LIBRARIES.has(l.CollectionType ?? 'mixed'),
  );
  const query = (parentId: string) => ({
    parentId,
    recursive: true,
    includeItemTypes: HEALTH_TYPES,
    excludeLocationTypes: 'Virtual',
    enableUserData: false,
  });
  const counts = await Promise.all(
    all.map((l) =>
      api.get<ItemsResult>('/Items', { ...query(l.ItemId!), limit: 0, enableTotalRecordCount: true }, signal).then(
        (r) => r.TotalRecordCount ?? 0,
        (err: unknown) => {
          if (err instanceof ApiError && err.status === 401) return null;
          throw err;
        },
      ),
    ),
  );
  const libraries = all.flatMap((library, i) => (counts[i] === null ? [] : [{ library, count: counts[i] }]));
  const total = libraries.reduce((sum, l) => sum + l.count, 0);
  const collector = new HealthCollector();
  let done = 0;
  for (const { library, count } of libraries) {
    const trickplay = library.LibraryOptions?.EnableTrickplayImageExtraction === true;
    for (let start = 0; start < count; start += PAGE) {
      onProgress({ library: library.Name ?? '', done, total });
      const page = await api.get<ItemsResult>(
        '/Items',
        {
          ...query(library.ItemId!),
          fields: HEALTH_FIELDS,
          enableImageTypes: ['Primary', 'Backdrop'],
          imageTypeLimit: 1,
          sortBy: 'SortName',
          startIndex: start,
          limit: PAGE,
          enableTotalRecordCount: false,
        },
        signal,
      );
      collector.add(page.Items, library.Name ?? '', { trickplay });
      done += page.Items.length;
      if (page.Items.length < PAGE) break;
    }
  }
  return { report: collector.finish(), at: new Date().toISOString(), checked: done, skipped: all.length - libraries.length };
}

function itemName(f: Found): string {
  const { item } = f;
  if (item.Type === 'Episode') return [item.SeriesName, episodeLabel(item), item.Name].filter(Boolean).join(' · ');
  return item.ProductionYear ? `${item.Name} (${item.ProductionYear})` : (item.Name ?? '');
}

function ItemRow({ found, check }: { found: Found; check: CheckId }) {
  const api = useApi();
  const toast = useToast();
  const { item } = found;
  const refresh = useMutation({
    mutationFn: () =>
      api.post(`/Items/${item.Id}/Refresh`, undefined, {
        Recursive: false,
        MetadataRefreshMode: 'FullRefresh',
        ImageRefreshMode: 'FullRefresh',
        ReplaceAllMetadata: false,
        ReplaceAllImages: false,
        RegenerateTrickplay: check === 'noTrickplay',
      }),
    onError: (e) => toast.error(e),
  });
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{itemName(found)}</div>
        <div className="truncate text-xs text-faint" title={item.Path ?? undefined}>
          {[found.library, item.Path].filter(Boolean).join(' · ')}
        </div>
      </div>
      {check !== 'duplicates' &&
        (refresh.isSuccess ? (
          <StatusPill tone="green">{t('admin.health.refreshQueued')}</StatusPill>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            icon={<RefreshCw size={14} />}
            loading={refresh.isPending}
            onClick={() => refresh.mutate()}
            title={check === 'noTrickplay' ? t('admin.health.regenerateHint') : t('admin.health.refreshHint')}
          >
            {check === 'noTrickplay' ? t('admin.health.regenerate') : t('admin.health.refresh')}
          </Button>
        ))}
      <Link
        to={`/item/${item.Id}`}
        className="rounded-full p-2 text-muted hover:bg-white/10 hover:text-fg"
        aria-label={t('admin.health.open', { name: itemName(found) })}
        title={t('admin.health.open', { name: itemName(found) })}
      >
        <ExternalLink size={16} />
      </Link>
    </li>
  );
}

function Section({ check, groups }: { check: CheckId; groups: Found[][] }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const shown = all ? groups : groups.slice(0, SHOWN);
  const count = groups.length;
  return (
    <section className="overflow-hidden rounded-lg bg-base-800 ring-1 ring-white/5" data-testid={`health-${check}`}>
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={!count}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left enabled:hover:bg-white/5"
      >
        {count ? open ? <ChevronDown size={18} /> : <ChevronRight size={18} /> : <span className="w-[18px]" />}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{t(`admin.health.checks.${check}.title`)}</div>
          <div className="text-xs text-muted">{t(`admin.health.checks.${check}.description`)}</div>
        </div>
        <StatusPill tone={count ? (check === 'unreadable' || check === 'duplicates' ? 'red' : 'amber') : 'green'}>
          {count ? formatNumber(count) : t('admin.health.none')}
        </StatusPill>
      </button>
      {open && count > 0 && (
        <div className="border-t border-white/5">
          {check === 'duplicates' ? (
            <div className="divide-y divide-white/5">
              {shown.map((group) => (
                <ul key={group.map((f) => f.item.Id).join(',')} className="py-1">
                  {group.map((f) => (
                    <ItemRow key={f.item.Id} found={f} check={check} />
                  ))}
                </ul>
              ))}
            </div>
          ) : (
            <ul className="divide-y divide-white/5">
              {shown.map(([f]) => (
                <ItemRow key={f.item.Id} found={f} check={check} />
              ))}
            </ul>
          )}
          {!all && count > SHOWN && (
            <div className="border-t border-white/5 px-4 py-2">
              <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
                {t('admin.health.showAll', { count })}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Problems in the video libraries: unreadable files, duplicates, missing metadata, artwork and trickplay. */
export default function LibraryHealthPage() {
  const api = useApi();
  const [result, setResult] = useState<Result | null>(lastResult);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<unknown>(null);
  const abort = useRef<AbortController | null>(null);

  const run = async () => {
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setProgress({ library: '', done: 0, total: 0 });
    try {
      const r = await checkLibraries(api, controller.signal, setProgress);
      lastResult = r;
      setResult(r);
    } catch (e) {
      if (!controller.signal.aborted) setError(e);
    } finally {
      if (abort.current === controller) abort.current = null;
      setProgress(null);
    }
  };
  const stop = () => abort.current?.abort();
  // Nobody sees how it goes once this page is left, and it keeps the server busy.
  useEffect(() => () => abort.current?.abort(), []);

  const running = progress !== null;
  return (
    <AdminPage
      title={t('admin.health.title')}
      description={t('admin.health.description')}
      actions={
        running ? (
          <Button variant="outline" icon={<Square size={14} />} onClick={stop}>
            {t('admin.health.stop')}
          </Button>
        ) : (
          <Button icon={<HeartPulse size={16} />} onClick={() => void run()}>
            {result ? t('admin.health.checkAgain') : t('admin.health.check')}
          </Button>
        )
      }
    >
      {running && (
        <div className="rounded-lg bg-base-800 p-4 ring-1 ring-white/5" role="status">
          <div className="mb-2 text-sm">
            {progress.total
              ? t('admin.health.progress', {
                  library: progress.library,
                  done: formatNumber(progress.done),
                  total: formatNumber(progress.total),
                })
              : t('admin.health.starting')}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full bg-accent transition-[width]"
              style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
            />
          </div>
        </div>
      )}
      {!!error && <ErrorState error={error} onRetry={() => void run()} />}
      {!running && !result && !error && (
        <EmptyState icon={<HeartPulse size={44} strokeWidth={1.25} />} title={t('admin.health.notChecked')}>
          {t('admin.health.notCheckedHint')}
        </EmptyState>
      )}
      {result && !running && (
        <>
          <p className="text-xs text-faint">
            {t('admin.health.checked', { count: result.checked, items: formatNumber(result.checked), when: formatDateTime(result.at) })}
            {result.skipped > 0 && ` · ${t('admin.health.skipped', { count: result.skipped })}`}
          </p>
          <div className="space-y-3">
            {CHECKS.map((c) => (
              <Section key={`${result.at}-${c}`} check={c} groups={result.report[c]} />
            ))}
          </div>
        </>
      )}
    </AdminPage>
  );
}
