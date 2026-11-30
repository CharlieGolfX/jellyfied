import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi, useSession } from '@/auth/AuthProvider';
import { readPlaytime } from '@/lib/playtime';
import { hasEnough, markWrappedSeen, wrappedSeen, wrappedYear } from '@/lib/wrappedSeason';
import { t } from '@/i18n';

/** On the home page in December and January, until opened or closed: the way to the year in review. */
export function WrappedInvite() {
  const api = useApi();
  const { userId } = useSession();
  const year = wrappedYear();
  const [closed, setClosed] = useState(() => year == null || wrappedSeen(userId, year));
  const { data: invited } = useQuery({
    queryKey: ['wrapped-invite', userId, year],
    enabled: !closed && year != null,
    staleTime: 3600_000,
    queryFn: async () => hasEnough(await readPlaytime(api, userId), year!),
  });
  if (closed || year == null || !invited) return null;
  return (
    <section
      className="mx-4 flex items-center gap-4 rounded-lg bg-[#33158a] px-5 py-4 text-white sm:mx-8 lg:mx-10"
      data-testid="wrapped-invite"
    >
      <span aria-hidden className="text-4xl font-black tracking-tighter text-star">
        {year}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-bold">{t('wrapped.invite.title')}</h2>
        <Link to="/wrapped" className="text-sm underline underline-offset-2">
          {t('wrapped.invite.open')}
        </Link>
      </div>
      <button
        aria-label={t('common.close')}
        className="rounded-full p-2 hover:bg-white/15"
        onClick={() => {
          markWrappedSeen(userId, year);
          setClosed(true);
        }}
      >
        <X size={18} />
      </button>
    </section>
  );
}
