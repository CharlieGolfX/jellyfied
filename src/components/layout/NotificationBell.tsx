import clsx from 'clsx';
import { Bell } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { cardImage, imageSrc } from '@/api/images';
import { useApi } from '@/auth/AuthProvider';
import { Img } from '@/components/ui/States';
import { t } from '@/i18n';
import { episodeLabel, formatRelative } from '@/lib/format';
import { markNotificationsSeen, seenSince, unreadCount, useNotificationsSeen, type MediaNotification } from '@/lib/notifications';
import { useMediaNotifications } from './useMediaNotifications';

function describe(n: MediaNotification): string {
  if (n.kind === 'album') return n.artist ? t('layout.notifications.newAlbumBy', { artist: n.artist }) : t('layout.notifications.newAlbum');
  if (n.count > 1) return t('layout.notifications.newEpisodes', { count: n.count });
  const ep = n.episode!;
  return [episodeLabel(ep), ep.Name].filter(Boolean).join(' · ');
}

/** Top-bar bell: new episodes of favorite shows and new albums by favorite artists. */
export function NotificationBell() {
  const api = useApi();
  const list = useMediaNotifications();
  const seen = useNotificationsSeen();
  const since = seenSince(seen);
  const unread = unreadCount(list, since);
  const [open, setOpen] = useState(false);
  // What was new when the bell was opened stays marked while it is open.
  const [openedSince, setOpenedSince] = useState(since);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    if (!open) {
      setOpenedSince(since);
      if (list.length) markNotificationsSeen();
    }
    setOpen((o) => !o);
  };

  const label = unread ? t('layout.notifications.labelUnread', { count: unread }) : t('layout.notifications.label');
  return (
    <div ref={ref} className="relative">
      <button
        onClick={toggle}
        aria-expanded={open}
        aria-label={label}
        title={label}
        className={clsx('relative rounded-full p-2 hover:bg-white/10', open ? 'text-accent' : 'text-muted hover:text-fg')}
      >
        <Bell size={20} />
        {unread > 0 && (
          <span
            aria-hidden
            data-testid="notification-count"
            className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] leading-none font-bold text-white"
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="animate-pop-in absolute top-12 right-0 z-50 w-80 max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg bg-base-750 shadow-2xl ring-1 ring-black/40">
          <div className="border-b border-white/5 px-4 py-2.5 text-[11px] font-semibold tracking-wider text-faint uppercase">
            {t('layout.notifications.title')}
          </div>
          {list.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted">{t('layout.notifications.empty')}</p>
          ) : (
            <ul className="max-h-[70vh] overflow-y-auto py-1" aria-label={t('layout.notifications.title')}>
              {list.map((n) => {
                const fresh = Date.parse(n.date) > Date.parse(openedSince);
                return (
                  <li key={n.key}>
                    <Link
                      to={`/item/${n.kind === 'episodes' && n.count === 1 ? n.episode!.Id : n.itemId}`}
                      onClick={() => setOpen(false)}
                      className="flex items-center gap-3 px-4 py-2 hover:bg-white/5"
                    >
                      <Img
                        src={imageSrc(api, cardImage(n.item, n.kind === 'album' ? 'square' : 'poster'), 96)}
                        className={clsx(
                          'w-10 shrink-0 rounded-sm bg-base-700 object-cover',
                          n.kind === 'album' ? 'aspect-square' : 'aspect-[2/3]',
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{n.title}</div>
                        <div className="truncate text-xs text-muted">{describe(n)}</div>
                        <div className="text-[11px] text-faint">{formatRelative(n.date)}</div>
                      </div>
                      {fresh && <span className="h-2 w-2 shrink-0 rounded-full bg-accent" aria-label={t('layout.notifications.new')} />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
