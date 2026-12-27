import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCultures } from '@/api/queries';
import type { PublicSystemInfo, UserConfiguration, UserDto } from '@/api/types';
import { useApi, useSession } from '@/auth/AuthProvider';
import { t } from '@/i18n';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field, Select, Switch } from '@/components/ui/Form';
import { useToast } from '@/components/ui/Toast';
import { ORIGINAL_LANGUAGE } from '@/player/originalLanguage';

const SUBTITLE_MODES: { value: UserConfiguration['SubtitleMode']; label: string }[] = [
  { value: 'Default', label: t('settings.subtitleModeDefault') },
  { value: 'Smart', label: t('settings.subtitleModeSmart') },
  { value: 'OnlyForced', label: t('settings.onlyForcedSubtitles') },
  { value: 'Always', label: t('settings.alwaysShowSubtitles') },
  { value: 'None', label: t('settings.neverShowSubtitles') },
];

/** The playback preferences kept with the account on the server, saved together. */
export function PlaybackCard({ saved }: { saved: UserConfiguration }) {
  const api = useApi();
  const { userId } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const cultures = useCultures();
  const server = useQuery({
    queryKey: ['public-system-info'],
    queryFn: () => api.get<PublicSystemInfo>('/System/Info/Public'),
    staleTime: Infinity,
  });
  // Older servers don't know which language a film or show was made in.
  const knowsOriginal = parseInt(server.data?.Version ?? '', 10) >= 12;
  /** What was changed here and isn't saved yet, on top of the saved preferences. */
  const [changes, setChanges] = useState<Partial<UserConfiguration>>({});
  const config = { ...saved, ...changes };

  const saveConfig = useMutation({
    mutationFn: async (sent: Partial<UserConfiguration>) => {
      // The server only takes the whole configuration, which also holds the order of the libraries
      // and more: start from what it is now, not from what it was when this page was opened.
      const me = await api.get<UserDto>('/Users/Me');
      const Configuration = { ...me.Configuration, ...sent };
      await api.post('/Users/Configuration', Configuration, { userId });
      return { ...me, Configuration };
    },
    onSuccess: (me, sent) => {
      qc.setQueryData<UserDto>(['me', userId], me);
      // Whatever was changed again in the meantime is still to be saved.
      setChanges((now) => Object.fromEntries(Object.entries(now).filter(([key, v]) => sent[key as keyof UserConfiguration] !== v)));
      toast.success(t('settings.preferencesSaved'));
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (e) => toast.error(e),
  });

  const languages = (cultures.data ?? [])
    .filter((c) => c.ThreeLetterISOLanguageName)
    .sort((a, b) => a.DisplayName.localeCompare(b.DisplayName));
  const set = <K extends keyof UserConfiguration>(key: K, value: UserConfiguration[K]) => setChanges((c) => ({ ...c, [key]: value }));
  const setAudioLanguage = (language: string) => {
    set('AudioLanguagePreference', language);
    // With this on, the server plays the file's default track whatever its language.
    if (language) set('PlayDefaultAudioTrack', false);
  };
  const languageOptions = (current: string | null | undefined) => (
    <>
      <option value="">{t('settings.anyLanguage')}</option>
      {(knowsOriginal || current === ORIGINAL_LANGUAGE) && <option value={ORIGINAL_LANGUAGE}>{t('settings.originalLanguage')}</option>}
      {languages.map((l) => (
        <option key={`${l.ThreeLetterISOLanguageName}-${l.DisplayName}`} value={l.ThreeLetterISOLanguageName!}>
          {l.DisplayName}
        </option>
      ))}
    </>
  );

  return (
    <Card
      title={t('settings.playback')}
      description={t('settings.storedOnAccount')}
      actions={
        <Button variant="primary" size="sm" loading={saveConfig.isPending} onClick={() => saveConfig.mutate(changes)}>
          {t('common.save')}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('settings.preferredAudioLanguage')}>
          <Select value={config.AudioLanguagePreference ?? ''} onChange={(e) => setAudioLanguage(e.target.value)}>
            {languageOptions(config.AudioLanguagePreference)}
          </Select>
        </Field>
        <Field label={t('settings.subtitleLanguage')} hint={t('settings.subtitleLanguageHint')}>
          <Select value={config.SubtitleLanguagePreference ?? ''} onChange={(e) => set('SubtitleLanguagePreference', e.target.value)}>
            {languageOptions(config.SubtitleLanguagePreference)}
          </Select>
        </Field>
        <Field label={t('settings.subtitleMode')} className="sm:col-span-2">
          <Select value={config.SubtitleMode} onChange={(e) => set('SubtitleMode', e.target.value as UserConfiguration['SubtitleMode'])}>
            {SUBTITLE_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="mt-3 divide-y divide-white/5">
        <Switch
          label={t('settings.playDefaultAudio')}
          checked={config.PlayDefaultAudioTrack}
          onChange={(v) => set('PlayDefaultAudioTrack', v)}
        />
        <Switch
          label={t('settings.autoplayNext')}
          checked={config.EnableNextEpisodeAutoPlay}
          onChange={(v) => set('EnableNextEpisodeAutoPlay', v)}
        />
        <Switch
          label={t('settings.rememberAudioSelections')}
          checked={config.RememberAudioSelections}
          onChange={(v) => set('RememberAudioSelections', v)}
        />
        <Switch
          label={t('settings.rememberSubtitles')}
          checked={config.RememberSubtitleSelections}
          onChange={(v) => set('RememberSubtitleSelections', v)}
        />
        <Switch
          label={t('settings.hideWatchedInLatest')}
          checked={config.HidePlayedInLatest}
          onChange={(v) => set('HidePlayedInLatest', v)}
        />
        <Switch
          label={t('settings.showMissingEpisodes')}
          checked={config.DisplayMissingEpisodes}
          onChange={(v) => set('DisplayMissingEpisodes', v)}
        />
      </div>
    </Card>
  );
}
