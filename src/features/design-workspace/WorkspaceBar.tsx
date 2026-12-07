import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronLeft, MessageSquare, PanelLeft, PanelRight } from 'lucide-react';
import { UserMenus } from '@/components/layout';
import { StatusChip, Stepper, Z } from '@/components/ui';
import { t, tList } from '@/i18n';
import type { UserRole } from '@/types/role';
import { formatTime, roundsTone, versionLabel, versionMenu } from './logic';
import type { VersionName } from './logic';
import type { VersionSummary, VersionType } from './types';
import { PopBadge, VersionBadge } from './wsUi';
import { iconBtn, outlineBtn } from './wsClasses';

/** Small dropdown: closes on outside click, Escape, or after an item runs. */
export function Dropdown({ label, button, align = 'left', up = false, className = '', title, menuWidth = 'min-w-[220px]', children }: {
  label: string; button: ReactNode; align?: 'left' | 'right'; /** Open above the button (for bars at the bottom of the screen). */ up?: boolean; className?: string; title?: string; menuWidth?: string; children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuItems = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button ref={trigger} type="button" aria-label={label} title={title} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className={className}>{button}</button>
      {open && (
        <div ref={menu} role="menu" onKeyDown={(e) => {
          const list = menuItems(), i = list.indexOf(document.activeElement as HTMLElement);
          const to = e.key === 'ArrowDown' ? (i + 1) % list.length : e.key === 'ArrowUp' ? (i - 1 + list.length) % list.length : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : -1;
          if (to >= 0 && list.length) { e.preventDefault(); list[to].focus(); }
        }} className={`absolute ${up ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} ${Z.menu} ${menuWidth} rounded-xl border border-line bg-surface py-1.5 shadow-float ${align === 'right' ? 'right-0' : 'left-0'}`}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export const menuItem = 'flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-ink-2 transition-colors hover:bg-muted hover:text-ink focus-visible:bg-muted focus-visible:text-ink focus-visible:outline-none';

interface Props {
  role: UserRole;
  backTo: string;
  title: string;
  stage: VersionType | null;
  versions: VersionSummary[];
  current: VersionSummary | null;
  /** Display names of the versions (versionNames): "Layout v4.1", "3D v4.1-a". */
  names: ReadonlyMap<string, VersionName>;
  onVersion: (id: string) => void;
  /** Same-stage versions the current one can be compared with (2D). */
  canCompare: (v: VersionSummary) => boolean;
  onCompare: (id: string) => void;
  step: number;
  /** The one primary action for this role and stage. */
  primary?: ReactNode;
  /** Outline buttons before the primary one (e.g. Project info). */
  secondary?: ReactNode;
  /** Below 1024px the side columns are drawers. */
  onOpenLeft: () => void;
  /** Below 1024px: opens the Inspector drawer. */
  onOpenRight: () => void;
  /** Opens or closes the comments drawer. */
  onComments: () => void;
  /** Drawer open, or (docked) the Comments tab shown. */
  commentsOpen: boolean;
  /** tab: the comments are a docked tab (homeowner), so the button is pressed rather than expanded. */
  commentsMode?: 'drawer' | 'tab';
  commentsRef: RefObject<HTMLButtonElement | null>;
  openComments: number;
  /** Designer: when the homeowner's review window ends. */
  reviewNote?: { text: string; short: string; soon: boolean } | null;
  /** Versions the scheduler approved when the review window ran out. */
  autoApproved?: (id: string) => boolean;
  /** Staff and admin: "View only", next to the project name. */
  readOnlyNote?: string;
  /** Major revisions left in the stage on screen. */
  rounds?: { remaining: number; limit: number; stage: VersionType } | null;
}

/** roundsTone → StatusChip tone (the chips call rose "red"). */
const ROUND_TONE = { neutral: 'gray', amber: 'amber', rose: 'red' } as const;

export function WorkspaceBar({ role, backTo, title, stage, versions, current, names, onVersion, canCompare, onCompare, step, primary, secondary, onOpenLeft, onOpenRight, onComments, commentsOpen, commentsMode = 'drawer', commentsRef, openComments, reviewNote, autoApproved, readOnlyNote, rounds }: Props) {
  const status = current ? t(`status.version.${current.status}`) : '';
  const nameOf = (v: VersionSummary): VersionName => names.get(v.id) ?? { kind: null, short: versionLabel(v.label, role), full: versionLabel(v.label, role), layoutId: null };
  return (
    <header className="flex h-14 min-w-0 items-center gap-3 border-b border-line bg-surface px-3 lg:px-4">
      <Link to={backTo} aria-label={t('common.back')} title={t('common.back')} className={iconBtn}><ChevronLeft className="h-5 w-5" /></Link>
      <button type="button" onClick={onOpenLeft} aria-label={t('ws.rooms')} className={`${iconBtn} lg:hidden`}><PanelLeft className="h-5 w-5" /></button>

      <h1 className="min-w-0 max-w-[260px] truncate text-[15px] font-bold leading-5 tracking-tight text-ink 2xl:max-w-[360px]" title={title}>{title}</h1>
      {stage && <span className="hidden sm:inline-flex"><StatusChip kind="stage" value={stage} /></span>}
      {readOnlyNote && <span className="hidden shrink-0 sm:inline-flex"><StatusChip tone="gray" label={readOnlyNote} size="sm" /></span>}

      {current && (
        <Dropdown label={t('ws.versionMenu')} title={`${nameOf(current).full} · ${status}`} className={`${outlineBtn} h-8 whitespace-nowrap px-2 text-[13px] font-medium`}
          button={<>
            <VersionBadge kind={nameOf(current).kind} />
            <span className="font-semibold">{nameOf(current).short}</span>
            {/* the status only when the bar has room for it; always in the tooltip */}
            <span className="hidden text-subtext 2xl:inline">· {status}</span>
            <ChevronDown className="h-3.5 w-3.5 text-subtext" />
          </>}>
          {(close) => {
            const menu = versionMenu(versions);
            // one row: type badge, name, status; then the description and the date. 3D rows sit under their layout.
            const row = (v: VersionSummary, at: 'pinned' | 'layout' | 'render') => {
              const on = v.id === current.id;
              const n = nameOf(v);
              const old = v.status === 'SUPERSEDED';
              const compare = t('ws.compareWith', { label: n.full });
              return (
                <li key={`${at}-${v.id}`} className={`flex items-center gap-1 pr-2 ${at === 'render' ? 'ml-5 border-l border-line' : ''} ${at === 'pinned' ? 'border-l-2 border-brand bg-brand-soft' : on ? 'bg-brand-soft/60' : ''}`}>
                  <button type="button" role="menuitem" aria-current={on || undefined} onClick={() => { onVersion(v.id); close(); }}
                    className={`min-w-0 flex-1 py-2 text-left hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${at === 'render' ? 'pl-2.5 pr-3' : 'px-3'}`}>
                    <span className="flex min-w-0 items-center gap-2">
                      <VersionBadge kind={n.kind} />
                      <span className={`truncate text-[13px] ${at === 'pinned' ? 'font-bold text-ink' : old ? 'font-semibold text-subtext' : 'font-semibold text-ink'}`}>{n.full}</span>
                      {old ? <StatusChip tone="gray" label={t('status.version.SUPERSEDED')} size="sm" /> : <StatusChip kind="version" value={v.status} size="sm" />}
                      {v.status === 'APPROVED' && autoApproved?.(v.id) && <StatusChip tone="gray" label={t('workspace.autoApproved')} size="sm" />}
                    </span>
                    {v.title && <span className={`mt-0.5 block truncate text-xs ${old ? 'text-subtext' : 'text-ink-2'}`}>{v.title}</span>}
                    <span className="block text-[11px] tabular-nums text-subtext">{formatTime(v.created_at)}</span>
                  </button>
                  {canCompare(v) && (
                    <button type="button" role="menuitem" onClick={() => { onCompare(v.id); close(); }} title={compare} aria-label={compare}
                      className={`${outlineBtn} h-6 text-[11px] font-medium`}>
                      {t('compare.title')}
                    </button>
                  )}
                </li>
              );
            };
            return (
              <div className="w-[340px]">
                <div className="max-h-[60vh] overflow-y-auto">
                  {menu.current && <>
                    <p className="px-3 pb-1 pt-0.5 text-[11px] font-medium text-subtext">{t('ws.ver.current')}</p>
                    <ul>{row(menu.current, 'pinned')}</ul>
                  </>}
                  {menu.groups.length > 0 && <p className="mt-1 border-t border-line px-3 pb-1 pt-2 text-[11px] font-medium text-subtext">{t('workspace.versions')}</p>}
                  {menu.groups.map((g, i) => (
                    <ul key={g.layout?.id ?? 'unknown'} className={i > 0 ? 'mt-1 border-t border-line pt-1' : ''}>
                      {g.layout && row(g.layout, 'layout')}
                      {g.renders.map((r) => row(r, g.layout ? 'render' : 'layout'))}
                    </ul>
                  ))}
                </div>
              </div>
            );
          }}
        </Dropdown>
      )}
      {rounds && (() => {
        const tone = ROUND_TONE[roundsTone(rounds.remaining)];
        const hint = t('ws.roundsChipHint', { stage: t(`ws.roundsStage.${rounds.stage}`) });
        return (
          // below 768px only the numbers; the tooltip and the screen-reader label keep the whole sentence
          <span className="inline-flex shrink-0" title={hint} aria-label={`${t('ws.roundsChip', rounds)}. ${hint}`} role="note">
            <span aria-hidden className="hidden md:inline-flex"><StatusChip tone={tone} label={t('ws.roundsChip', rounds)} size="sm" /></span>
            <span aria-hidden className="inline-flex md:hidden"><StatusChip tone={tone} label={`${rounds.remaining}/${rounds.limit}`} size="sm" /></span>
          </span>
        );
      })()}
      {reviewNote && (
        // a short chip ("Due Dec 12"); the whole sentence in the tooltip and for screen readers
        <span role="note" title={reviewNote.text} aria-label={reviewNote.text}
          className="hidden shrink-0 lg:inline-flex">
          <span aria-hidden><StatusChip tone={reviewNote.soon ? 'amber' : 'gray'} label={reviewNote.short} size="sm" /></span>
        </span>
      )}

      {/* below 1440px only the dots and the current step's name; the others are in each dot's tooltip */}
      <Stepper size="sm" compact steps={tList('steps.workspace')} current={step} className="mx-auto hidden min-w-[180px] max-w-[420px] flex-1 xl:flex" />
      <div className="ml-auto flex shrink-0 items-center gap-2 xl:ml-0">
        {secondary}
        {primary}
        <button type="button" onClick={onOpenRight} aria-label={t('ws.inspector')} title={t('ws.inspector')} className={`${iconBtn} lg:hidden`}>
          <PanelRight aria-hidden className="h-5 w-5" />
        </button>
        <button ref={commentsRef} type="button" onClick={onComments} aria-label={t('workspace.comments')} title={t('workspace.comments')} aria-expanded={commentsMode === 'drawer' ? commentsOpen : undefined} aria-pressed={commentsMode === 'tab' ? commentsOpen : undefined}
          className={`${iconBtn} relative ${commentsOpen ? 'bg-brand-soft text-brand hover:bg-brand-soft hover:text-brand' : ''}`}>
          <MessageSquare aria-hidden className="h-5 w-5" />
          <PopBadge n={openComments} className="absolute -right-1 -top-1" />
        </button>
        <span aria-hidden className="mx-1 hidden h-6 w-px bg-line sm:block" />
        <UserMenus role={role} showBadge={false} />
      </div>
    </header>
  );
}
