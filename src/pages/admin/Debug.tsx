import { Clapperboard, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field, Select } from '@/components/ui/Form';
import { useToast } from '@/components/ui/Toast';
import { SAMPLES } from '@/lib/wrappedSample';
import { forgetWrappedSeen, thisYear, wrappedYear } from '@/lib/wrappedSeason';
import { AdminPage, StatusPill } from './shared';
import { t } from '@/i18n';

/** For trying out what otherwise only shows at certain times. */
export default function DebugPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { userId } = useSession();
  const now = thisYear();
  const [year, setYear] = useState(now);
  const [data, setData] = useState<string>('full');
  const open = wrappedYear();

  return (
    <AdminPage title={t('admin.debug.title')} description={t('admin.debug.description')}>
      <Card
        title={t('wrapped.name')}
        description={t('admin.debug.wrappedHint')}
        actions={
          <StatusPill tone={open ? 'green' : 'gray'}>{open ? t('admin.debug.open', { year: open }) : t('admin.debug.closed')}</StatusPill>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('admin.debug.year')}>
            <Select value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {[now, now - 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('admin.debug.data')} hint={t('admin.debug.dataHint')}>
            <Select value={data} onChange={(e) => setData(e.target.value)}>
              <option value="own">{t('admin.debug.own')}</option>
              {SAMPLES.map((s) => (
                <option key={s} value={s}>
                  {t(`admin.debug.samples.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="primary" icon={<Clapperboard size={16} />} onClick={() => navigate(`/wrapped?debug=${data}&year=${year}`)}>
            {t('admin.debug.show')}
          </Button>
          <Button
            icon={<RotateCcw size={16} />}
            onClick={() => {
              forgetWrappedSeen(userId);
              toast.success(t('admin.debug.resetDone'));
            }}
          >
            {t('admin.debug.reset')}
          </Button>
        </div>
      </Card>
    </AdminPage>
  );
}
