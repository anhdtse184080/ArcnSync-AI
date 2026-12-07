import { useEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { X } from 'lucide-react';
import { Z } from '@/components/ui';
import { t } from '@/i18n';
import { iconBtn } from './wsClasses';

/**
 * Comments in a panel that slides over the Inspector from the right (full height, over the page below 1024px).
 * Stays mounted, so a reply being typed survives closing it. Esc closes it only while focus is inside it: the key is
 * handled here and stopped, never by a global listener.
 */
export function CommentsDrawer({ open, onClose, returnFocus, children }: {
  open: boolean;
  onClose: () => void;
  /** The top-bar button: focus goes back to it when the drawer closes with focus inside. */
  returnFocus: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    // opened by default on load (homeowner): leave the focus where the page put it
    if (first.current) { first.current = false; return; }
    if (open) panel.current?.focus({ preventScroll: true });
    else if (panel.current?.contains(document.activeElement)) returnFocus.current?.focus();
  }, [open, returnFocus]);
  return (
    <>
      <div aria-hidden onClick={onClose}
        className={`fixed inset-0 ${Z.drawerBackdrop} bg-ink/30 transition-opacity motion-safe:duration-200 motion-reduce:transition-none lg:absolute lg:inset-y-0 lg:left-auto lg:right-0 lg:z-20 lg:w-[320px] lg:bg-ink/5 xl:w-[340px] ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} />
      <section ref={panel} tabIndex={-1} aria-label={t('workspace.comments')} inert={!open}
        onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); onClose(); } }}
        className={`fixed inset-y-0 right-0 ${Z.drawer} flex w-[90vw] max-w-sm flex-col border-l border-line bg-surface shadow-float outline-none transition-[transform,visibility] ease-out motion-safe:duration-200 motion-reduce:transition-none lg:absolute lg:z-30 lg:w-[320px] lg:max-w-none xl:w-[340px] ${open ? 'visible translate-x-0' : 'invisible translate-x-full'}`}>
        <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line pl-4 pr-2">
          <h2 className="text-[13px] font-semibold text-ink">{t('workspace.comments')}</h2>
          <button type="button" onClick={onClose} aria-label={t('ws.closeComments')} title={t('ws.closeComments')} className={iconBtn}>
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </section>
    </>
  );
}
