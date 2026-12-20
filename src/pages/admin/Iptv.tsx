import { Plus, Trash2 } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { generateId } from '@/api/device';
import { useApi } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field, Input, Switch } from '@/components/ui/Form';
import { PageSpinner } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { useSourceChannels } from '@/iptv/api';
import { IPTV, saveIptvSettings, useIptvSettings, type IptvSettings, type IptvSource } from '@/iptv/settings';
import { formatNumber } from '@/lib/format';
import { useDraft } from '@/lib/useDraft';
import { AdminPage, StatusPill } from './shared';
import { t } from '@/i18n';

const MAX_SOURCES = 20;

/** Whether a saved source works: how many channels it has, or what went wrong. */
function SourceStatus({ source }: { source: IptvSource }) {
  const { data, error, isFetching } = useSourceChannels(source, source.enabled);
  if (!source.enabled) return <StatusPill tone="gray">{t('admin.iptv.sourceOff')}</StatusPill>;
  if (isFetching) return <StatusPill tone="gray">{t('admin.iptv.checking')}</StatusPill>;
  if (error) return <StatusPill tone="red">{error.message}</StatusPill>;
  return data ? (
    <StatusPill tone={data.length ? 'green' : 'amber'}>
      {t('iptv.channelCount', { count: data.length, n: formatNumber(data.length) })}
    </StatusPill>
  ) : null;
}

function SourceFields({
  source,
  saved,
  onChange,
  onRemove,
}: {
  source: IptvSource;
  /** The source as the server has it, when it does. */
  saved?: IptvSource;
  onChange: (next: IptvSource) => void;
  onRemove: () => void;
}) {
  return (
    <li className="space-y-4 py-5 first:pt-0 last:pb-0" data-testid="iptv-source">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {saved && saved.url === source.url ? (
          <SourceStatus source={saved} />
        ) : (
          <StatusPill tone="blue">{t('admin.iptv.notSaved')}</StatusPill>
        )}
        <Button variant="ghost" size="sm" icon={<Trash2 size={16} />} onClick={onRemove}>
          {t('admin.iptv.remove')}
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
        <Field label={t('common.name')}>
          <Input value={source.name} maxLength={100} onChange={(e) => onChange({ ...source, name: e.target.value })} />
        </Field>
        <Field label={t('admin.iptv.url')}>
          <Input
            type="url"
            className="font-mono"
            placeholder="https://example.com/channels.m3u"
            value={source.url ?? ''}
            onChange={(e) => onChange({ ...source, url: e.target.value })}
          />
        </Field>
      </div>
      <Field label={t('admin.iptv.guideUrl')} hint={t('admin.iptv.guideUrlHint')}>
        <Input
          type="url"
          className="font-mono"
          placeholder="https://example.com/guide.xml.gz"
          value={source.guideUrl ?? ''}
          onChange={(e) => onChange({ ...source, guideUrl: e.target.value })}
        />
      </Field>
      <div>
        <Switch checked={source.enabled} onChange={(v) => onChange({ ...source, enabled: v })} label={t('admin.iptv.useSource')} />
        <Switch
          checked={Boolean(source.local)}
          onChange={(v) => onChange({ ...source, local: v })}
          label={t('admin.iptv.local')}
          description={t('admin.iptv.localHint')}
        />
      </div>
    </li>
  );
}

export default function IptvAdminPage() {
  const api = useApi();
  const toast = useToast();
  const qc = useQueryClient();
  const query = useIptvSettings();
  const [draft, setDraft] = useDraft<IptvSettings>(query.data ?? undefined);

  const save = useMutation({
    mutationFn: (value: IptvSettings) => saveIptvSettings(api, value),
    onSuccess: (saved) => {
      const switched = saved.enabled !== query.data?.enabled;
      qc.setQueriesData({ queryKey: [IPTV, 'settings'] }, saved);
      toast.success(t('admin.iptv.saved'));
      // What the page may contact is settled when it loads, and depends on whether IPTV is on.
      if (switched) window.setTimeout(() => window.location.reload(), 800);
    },
    onError: (e) => toast.error(e),
  });

  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (query.isLoading) return <PageSpinner />;
  if (!draft) {
    return (
      <AdminPage title={t('iptv.title')}>
        <EmptyState title={t('admin.iptv.needsContainer')}>{t('admin.iptv.needsContainerHint')}</EmptyState>
      </AdminPage>
    );
  }

  const setSources = (sources: IptvSource[]) => setDraft({ ...draft, sources });
  const add = () =>
    setSources([
      ...draft.sources,
      {
        id: generateId()
          .replace(/[^0-9a-z]/g, '')
          .slice(0, 32),
        name: '',
        url: '',
        guideUrl: '',
        enabled: true,
        local: false,
      },
    ]);

  return (
    <AdminPage
      title={t('iptv.title')}
      description={t('admin.iptv.description')}
      actions={
        <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(draft)}>
          {t('common.saveChanges')}
        </Button>
      }
    >
      <Card title={t('admin.iptv.general')}>
        <Switch
          checked={draft.enabled}
          onChange={(v) => setDraft({ ...draft, enabled: v })}
          label={t('admin.iptv.enable')}
          description={t('admin.iptv.enableHint')}
        />
        <Switch
          checked={draft.allowRelay}
          onChange={(v) => setDraft({ ...draft, allowRelay: v })}
          label={t('admin.iptv.allowRelay')}
          description={t('admin.iptv.allowRelayHint')}
        />
      </Card>
      <Card
        title={t('admin.iptv.sources')}
        description={t('admin.iptv.sourcesHint')}
        actions={
          <Button size="sm" icon={<Plus size={16} />} onClick={add} disabled={draft.sources.length >= MAX_SOURCES}>
            {t('admin.iptv.addSource')}
          </Button>
        }
      >
        {draft.sources.length === 0 ? (
          <p className="text-sm text-muted">{t('admin.iptv.noSources')}</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {draft.sources.map((s) => (
              <SourceFields
                key={s.id}
                source={s}
                saved={query.data?.sources.find((x) => x.id === s.id)}
                onChange={(next) => setSources(draft.sources.map((x) => (x.id === s.id ? next : x)))}
                onRemove={() => setSources(draft.sources.filter((x) => x.id !== s.id))}
              />
            ))}
          </ul>
        )}
      </Card>
    </AdminPage>
  );
}
