import { Check, Download, Subtitles } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MEDIA, useCultures, useItem } from '@/api/queries';
import type { BaseItemDto, MediaStream } from '@/api/types';
import { currentSubtitleKeys, downloadSubtitle, searchSubtitles, waitForNewSubtitle, type RemoteSubtitleInfo } from '@/api/subtitles';
import { useApi, useCurrentUser } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Field, Select } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { t } from '@/i18n';
import { formatDay } from '@/lib/format';
import { readString, writeString } from '@/lib/storage';
import { ORIGINAL_LANGUAGE, useOriginalLanguage } from '@/player/originalLanguage';

/** The language searched last, so the next search starts there. */
const LANGUAGE_KEY = 'jellyfied.subtitleSearchLanguage';

/**
 * Searches the server's subtitle providers (OpenSubtitles and others, as plugins) for a video, and
 * has the server download the one picked. The server adds the file to the video a few seconds
 * later; once it has, the item's pages are refreshed and `onAdded` gets the new track (or null
 * when it didn't show up in time). The dialog stays open so more languages can be fetched, unless
 * `closeOnDownload` is set.
 */
export default function FindSubtitlesDialog({
  item,
  onClose,
  onAdded,
  onDownloaded,
  closeOnDownload,
}: {
  item: Pick<BaseItemDto, 'Id' | 'Name'>;
  onClose: () => void;
  onAdded?: (stream: MediaStream | null) => void;
  /** Told as soon as the server has the file, before it has been added. */
  onDownloaded?: () => void;
  closeOnDownload?: boolean;
}) {
  const api = useApi();
  const qc = useQueryClient();
  const toast = useToast();
  const user = useCurrentUser();
  const [chosen, setChosen] = useState<string | null>(() => readString(LANGUAGE_KEY));
  const preferred = user.data?.Configuration?.SubtitleLanguagePreference;
  const wantsOriginal = !chosen && preferred === ORIGINAL_LANGUAGE;
  const details = useItem(wantsOriginal ? item.Id : undefined);
  const original = useOriginalLanguage(details.data, wantsOriginal);
  const language = chosen || (wantsOriginal ? original.codes?.[0] : preferred) || 'eng';
  const [downloaded, setDownloaded] = useState<Set<string>>(() => new Set());

  const cultures = useCultures();
  const languages = (cultures.data ?? [])
    .filter((c) => c.ThreeLetterISOLanguageName)
    .sort((a, b) => a.DisplayName.localeCompare(b.DisplayName));

  const results = useQuery({
    queryKey: ['subtitle-search', item.Id, language],
    queryFn: ({ signal }) => searchSubtitles(api, item.Id, language, signal),
    // Wait for the account's preferred language rather than searching twice.
    enabled: Boolean(chosen) || !(user.isPending || details.isLoading || original.loading),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const download = useMutation({
    mutationFn: async (subtitle: RemoteSubtitleInfo) => {
      const known = await currentSubtitleKeys(api, item.Id).catch(() => null);
      await downloadSubtitle(api, item.Id, subtitle.Id ?? '');
      return known;
    },
    onSuccess: (known, subtitle) => {
      setDownloaded((d) => new Set(d).add(subtitle.Id ?? ''));
      // A dialog that closes leaves telling the user to whoever opened it.
      onDownloaded?.();
      if (closeOnDownload) onClose();
      else toast.success(t('media.findSubtitles.downloaded'));
      // Carries on after the dialog has closed.
      void (known ? waitForNewSubtitle(api, item.Id, known) : Promise.resolve(null)).then((stream) => {
        void qc.invalidateQueries({ queryKey: [MEDIA] });
        onAdded?.(stream);
      });
    },
    onError: (e) => toast.error(e),
  });

  const list = results.data ?? [];

  return (
    <Modal open onClose={onClose} size="lg" title={t('media.findSubtitles.title', { name: item.Name ?? '' })}>
      <Field label={t('media.findSubtitles.language')}>
        <Select
          value={language}
          onChange={(e) => {
            setChosen(e.target.value);
            writeString(LANGUAGE_KEY, e.target.value);
          }}
        >
          {!languages.some((l) => l.ThreeLetterISOLanguageName === language) && <option value={language}>{language}</option>}
          {languages.map((l) => (
            <option key={`${l.ThreeLetterISOLanguageName}-${l.DisplayName}`} value={l.ThreeLetterISOLanguageName!}>
              {l.DisplayName}
            </option>
          ))}
        </Select>
      </Field>

      <div className="mt-4">
        {results.isPending ? (
          <div className="flex justify-center py-12 text-accent">
            <Spinner size={28} />
          </div>
        ) : results.isError ? (
          <ErrorState error={results.error} onRetry={() => void results.refetch()} className="py-10" />
        ) : list.length === 0 ? (
          <EmptyState icon={<Subtitles size={36} />} title={t('media.findSubtitles.noneFound')} className="py-10">
            {t('media.findSubtitles.noneFoundHint')}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-white/5" aria-label={t('media.findSubtitles.results')}>
            {list.map((s) => {
              const id = s.Id ?? '';
              const done = downloaded.has(id);
              return (
                <li key={id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium" title={s.Name ?? undefined}>
                      {s.Name || id}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted">
                      {[
                        s.ProviderName,
                        s.Format?.toUpperCase(),
                        s.DownloadCount != null ? t('media.findSubtitles.downloads', { count: s.DownloadCount }) : null,
                        s.CommunityRating ? `★ ${s.CommunityRating.toFixed(1)}` : null,
                        s.DateCreated ? formatDay(s.DateCreated) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
                      {s.IsHashMatch && <Tag accent>{t('media.findSubtitles.exactMatch')}</Tag>}
                      {s.HearingImpaired && <Tag>{t('media.findSubtitles.hearingImpaired')}</Tag>}
                      {s.Forced && <Tag>{t('media.findSubtitles.forced')}</Tag>}
                      {(s.MachineTranslated || s.AiTranslated) && <Tag>{t('media.findSubtitles.machineTranslated')}</Tag>}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={done ? 'ghost' : 'outline'}
                    icon={done ? <Check size={16} /> : <Download size={16} />}
                    disabled={done || download.isPending}
                    loading={download.isPending && download.variables?.Id === s.Id}
                    onClick={() => download.mutate(s)}
                    aria-label={t('media.findSubtitles.downloadNamed', { name: s.Name || id })}
                  >
                    {done ? t('media.findSubtitles.done') : t('media.findSubtitles.download')}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function Tag({ accent, children }: { accent?: boolean; children: string }) {
  return (
    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${accent ? 'bg-accent/15 text-accent' : 'bg-white/10 text-fg/80'}`}>
      {children}
    </span>
  );
}
