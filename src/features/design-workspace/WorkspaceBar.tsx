import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronLeft, Download, MessageSquare, PanelLeft } from 'lucide-react';
import { UserMenus } from '@/components/layout';
import { StatusChip, Stepper, Z } from '@/components/ui';
import { t, tList } from '@/i18n';
import type { UserRole } from '@/types/role';
import { formatTime, roundsTone, versionLabel } from './logic';
import type { VersionSummary, VersionType } from './types';
import { CountBadge } from './wsUi';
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
  onVersion: (id: string) => void;
  /** Same-stage versions the current one can be compared with (2D). */
  canCompare: (v: VersionSummary) => boolean;
  onCompare: (id: string) => void;
  download: { label: string; run: () => void } | null;
  step: number;
  /** The one primary action for this role and stage. */
  primary?: ReactNode;
  /** Outline buttons before the primary one (e.g. Project info). */
  secondary?: ReactNode;
  /** Below 1024px the side columns are drawers. */
  onOpenLeft: () => void;
  onOpenRight: () => void;
  openComments: number;
  /** Designer: when the homeowner's review window ends. */
  reviewNote?: { text: string; soon: boolean } | null;
  /** Versions the scheduler approved when the review window ran out. */
  autoApproved?: (id: string) => boolean;
  /** Staff and admin: "View only", next to the project name. */
  readOnlyNote?: string;
  /** Major revisions left in the stage on screen. */
  rounds?: { remaining: number; limit: number; stage: VersionType } | null;
}

/** roundsTone → StatusChip tone (the chips call rose "red"). */
const ROUND_TONE = { neutral: 'gray', amber: 'amber', rose: 'red' } as const;

export function WorkspaceBar({ role, backTo, title, stage, versions, current, onVersion, canCompare, onCompare, download, step, primary, secondary, onOpenLeft, onOpenRight, openComments, reviewNote, autoApproved, readOnlyNote, rounds }: Props) {
  return (
    <header className="flex h-14 min-w-0 items-center gap-3 border-b border-line bg-surface px-3 lg:px-4">
      <Link to={backTo} aria-label={t('common.back')} title={t('common.back')} className={iconBtn}><ChevronLeft className="h-5 w-5" /></Link>
      <button type="button" onClick={onOpenLeft} aria-label={t('ws.rooms')} className={`${iconBtn} lg:hidden`}><PanelLeft className="h-5 w-5" /></button>

      <h1 className="min-w-0 max-w-[260px] truncate text-[15px] font-bold tracking-tight text-ink 2xl:max-w-[360px]" title={title}>{title}</h1>
      {stage && <span className="hidden sm:inline-flex"><StatusChip kind="stage" value={stage} /></span>}
      {readOnlyNote && <span className="hidden shrink-0 sm:inline-flex"><StatusChip tone="gray" label={readOnlyNote} size="sm" /></span>}

      {current && (
        <Dropdown label={t('ws.versionMenu')} className={`${outlineBtn} h-8 px-2.5 text-[13px] font-medium`}
          button={<>
            <span className="font-semibold">{versionLabel(current.label, role)}</span>
            <span className="hidden text-subtext md:inline">· {t(`status.version.${current.status}`)}</span>
            <ChevronDown className="h-3.5 w-3.5 text-subtext" />
          </>}>
          {(close) => (
            <div className="w-[320px]">
              <p className="px-3 pb-1 pt-0.5 text-[11px] font-medium text-subtext">{t('workspace.versions')}</p>
              <ul className="max-h-[50vh] overflow-y-auto">
                {versions.map((v) => {
                  const on = v.id === current.id;
                  return (
                    <li key={v.id} className={`flex items-center gap-1 pr-2 ${on ? 'bg-brand-soft' : ''}`}>
                      <button type="button" role="menuitem" aria-current={on || undefined} onClick={() => { onVersion(v.id); close(); }}
                        className="min-w-0 flex-1 px-3 py-2 text-left hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                        <span className="flex items-center gap-2">
                          <span className={`text-[13px] font-semibold ${v.status === 'SUPERSEDED' ? 'text-subtext line-through' : 'text-ink'}`}>{versionLabel(v.label, role)}</span>
                          <StatusChip kind="version" value={v.status} size="sm" />
                          {v.status === 'APPROVED' && autoApproved?.(v.id) && <StatusChip tone="gray" label={t('workspace.autoApproved')} size="sm" />}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-ink-2">{v.title}</span>
                        <span className="block text-[11px] tabular-nums text-subtext">{t(`status.stage.${v.version_type}`)} · {formatTime(v.created_at)}</span>
                      </button>
                      {canCompare(v) && (
                        <button type="button" role="menuitem" onClick={() => { onCompare(v.id); close(); }} title={t('ws.compareWith', { label: versionLabel(v.label, role) })}
                          aria-label={t('ws.compareWith', { label: versionLabel(v.label, role) })}
                          className={`${outlineBtn} h-6 text-[11px] font-medium`}>
                          {t('compare.title')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {download && (
                <div className="mt-1 border-t border-line pt-1">
                  <button type="button" role="menuitem" className={menuItem} onClick={() => { download.run(); close(); }}>
                    <Download className="h-4 w-4 text-subtext" />{download.label}
                  </button>
                </div>
              )}
            </div>
          )}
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
        <span className={`hidden shrink-0 whitespace-nowrap text-xs lg:inline ${reviewNote.soon ? 'font-medium text-accent-text' : 'text-ink-2'}`}>{reviewNote.text}</span>
      )}

      <Stepper size="sm" steps={tList('steps.workspace')} current={step} className="mx-auto hidden min-w-[300px] max-w-[420px] flex-1 xl:flex" />
      <div className="ml-auto flex shrink-0 items-center gap-2 xl:ml-0">
        {secondary}
        {primary}
        <button type="button" onClick={onOpenRight} aria-label={t('workspace.comments')} className={`${iconBtn} relative lg:hidden`}>
          <MessageSquare className="h-5 w-5" />
          <CountBadge n={openComments} className="absolute -right-1 -top-1" />
        </button>
        <span aria-hidden className="mx-1 hidden h-6 w-px bg-line sm:block" />
        <UserMenus role={role} showBadge={false} />
      </div>
    </header>
  );
}
