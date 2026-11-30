import { Copy, Download, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApi } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import type { WrappedYear } from '@/lib/wrapped';
import { t } from '@/i18n';
import { drawPoster, POSTER_HEIGHT, POSTER_WIDTH, posterText } from './poster';

/** The poster as it will be shared, and the ways to share it that this browser has. */
export function SharePoster({ year, name }: { year: WrappedYear; name: string }) {
  const api = useApi();
  const toast = useToast();
  const [poster, setPoster] = useState<{ file: File; url: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    drawPoster(api, year, name).then(
      (blob) => {
        if (gone) return;
        url = URL.createObjectURL(blob);
        setPoster({ file: new File([blob], `jellyfied-${year.data.year}.png`, { type: 'image/png' }), url });
      },
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [api, year, name]);

  if (failed) return <p role="alert">{t('wrapped.share.failed')}</p>;
  if (!poster) return <Spinner size={32} />;

  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [poster.file] });
  const canCopy = typeof ClipboardItem === 'function' && Boolean(navigator.clipboard?.write);
  const share = async () => {
    try {
      await navigator.share({ files: [poster.file], title: t('wrapped.title', { year: year.data.year }) });
    } catch (error) {
      // Closing the share sheet is not a failure.
      if ((error as Error).name !== 'AbortError') toast.error(error);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': poster.file })]);
      toast.success(t('wrapped.share.copied'));
    } catch (error) {
      toast.error(error);
    }
  };

  return (
    <div className="flex min-h-0 flex-col gap-6 sm:flex-row sm:items-end sm:gap-10">
      <img
        src={poster.url}
        width={POSTER_WIDTH}
        height={POSTER_HEIGHT}
        alt={posterText(year, name)}
        data-testid="wrapped-poster"
        className="h-auto max-h-[50dvh] w-auto max-w-full self-start rounded-sm object-contain shadow-2xl sm:max-h-[74dvh]"
      />
      <div className="space-y-5">
        <h1 className="text-4xl font-black tracking-tight sm:text-5xl">{t('wrapped.share.heading')}</h1>
        <div className="flex flex-wrap gap-3">
          {canShare && (
            <Button variant="primary" size="lg" icon={<Share2 size={18} />} onClick={() => void share()}>
              {t('wrapped.share.share')}
            </Button>
          )}
          <a
            href={poster.url}
            download={poster.file.name}
            className="inline-flex h-12 items-center gap-2 rounded-md bg-white/10 px-6 text-base transition-colors hover:bg-white/20"
          >
            <Download size={18} />
            {t('wrapped.share.save')}
          </a>
          {canCopy && (
            <Button size="lg" icon={<Copy size={18} />} onClick={() => void copy()}>
              {t('wrapped.share.copy')}
            </Button>
          )}
        </div>
        <p className="max-w-sm text-sm text-white/75">{t('wrapped.share.hint')}</p>
      </div>
    </div>
  );
}
