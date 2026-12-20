import { Switch } from '@/components/ui/Form';
import { useIptvRelay } from '@/iptv/relayPref';
import { t } from '@/i18n';

export function RelaySwitch() {
  const [relay, setRelay] = useIptvRelay();
  return <Switch checked={relay} onChange={setRelay} label={t('iptv.relay')} description={t('iptv.relayHint')} />;
}
