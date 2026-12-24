import clsx from 'clsx';
import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';
import { onEscape } from './onEscape';
import { useLatest } from '@/lib/useLatest';
import { t } from '@/i18n';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

/** Keeps Tab inside the dialog on top: what is behind it can't be used while it is open. */
function keepFocus(e: KeyboardEvent, panel: HTMLElement | null) {
  if (e.key !== 'Tab' || !panel || [...document.querySelectorAll('[aria-modal="true"]')].at(-1) !== panel) return;
  const active = document.activeElement;
  // A menu opened from the dialog is outside of it, and sees to its own keys.
  if (active && active !== document.body && !panel.contains(active)) return;
  const all = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.checkVisibility?.() ?? true);
  const [first, last] = [all[0], all.at(-1)];
  const atStart = active === first || active === panel || active === document.body;
  if (e.shiftKey ? !atStart : active !== last && active !== document.body && first) return;
  e.preventDefault();
  (e.shiftKey ? last : first)?.focus();
}

export function Modal({ open, onClose, title, children, footer, size = 'md' }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useLatest(onClose);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const offEscape = onEscape(() => onCloseRef.current());
    const prev = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onTab = (e: KeyboardEvent) => keepFocus(e, panelRef.current);
    document.addEventListener('keydown', onTab);
    return () => {
      document.removeEventListener('keydown', onTab);
      offEscape();
      prev?.focus?.();
    };
  }, [open, onCloseRef]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="animate-fade-in absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title !== undefined ? titleId : undefined}
        className={clsx(
          'animate-pop-in relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-lg bg-base-800 shadow-2xl ring-1 ring-white/10 outline-none',
          widths[size],
        )}
      >
        {title !== undefined && (
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t('common.close')}>
              <X size={18} />
            </Button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-white/10 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    // In full screen only what is inside the full-screen element shows (the video player opens dialogs too).
    document.fullscreenElement ?? document.body,
  );
}

interface ConfirmProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = t('common.confirm'),
  danger,
  loading,
  onConfirm,
  onClose,
}: ConfirmProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-muted">{message}</div>
    </Modal>
  );
}
