import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { Armchair, Box, ChevronDown, GitCompare, Hand, House, Lamp, Layers, MapPin, Moon, Rotate3d, Scan, Sparkles, Users } from 'lucide-react';
import { StatusChip } from '@/components/ui';
import { t } from '@/i18n';
import { Dropdown, menuItem } from './WorkspaceBar';
import { Divider, Segment } from './wsUi';
import { ribbonBtn, ribbonOutline } from './wsClasses';
import type { RibbonGroup, RibbonPlan } from './logic';
import type { NavMode } from './Scene3D';

export interface CompareOption { id: string; label: string; status: string }

/** One export of the version on screen (DXF of the floor, the Member's room file, GLB, PNG). threeD: only works in 3D. */
export interface ExportAction { key: string; label: string; icon: ReactNode; run: () => void; threeD?: boolean }

interface Props {
  /** Which groups this role sees (ribbonGroupsFor). */
  plan: RibbonPlan;
  /**
   * The version has a 3D view (Products). Its 3D-only tools then stay in place in 2D, disabled, so nothing jumps when
   * switching; without 3D (Layout) they are left out.
   */
  has3d: boolean;
  mode: '2d' | '3d';
  /** null = 3D not available (Layout stage is 2D only). */
  onMode: ((m: '2d' | '3d') => void) | null;
  nav: NavMode;
  onNav: (n: NavMode) => void;
  /** Whole-house switch and cut level (more than one floor); null hides them. cut: highest level drawn, null = all. */
  house?: { on: boolean; toggle: () => void; cut: number | null; onCut: (level: number | null) => void; levels: { level: number; name: string }[] } | null;
  /** View all (3D): clears the room and frames everything. */
  onViewAll?: (() => void) | null;
  /** Furniture and lights layers (2D and 3D, view only). Lights on turns furniture on too. */
  layers: { furniture: boolean; lights: boolean; onFurniture: (v: boolean) => void; onLights: (v: boolean) => void };
  /** Night view and ceiling (3D, remembered for the tab). */
  scene?: { night: boolean; ceiling: boolean; ceilingOff: boolean; onNight: () => void; onCeiling: () => void; highQuality: boolean; onQuality: () => void; overview: boolean; onOverview: () => void } | null;
  /** Comment mode (shortcut C): clicks on the drawing open a comment box. null = viewer can't comment. */
  comment: { on: boolean; toggle: () => void } | null;
  /** "Show designers": who is in charge of each room, as chips on the 2D plan and a legend (2D only). null = hidden. */
  designers?: { on: boolean; toggle: () => void } | null;
  /** Compare switch and version picker (2D); null when there is nothing to compare with. options: newest first. */
  compare: { on: boolean; toggle: () => void; selected: CompareOption; options: CompareOption[]; onPick: (id: string) => void } | null;
  exports: ExportAction[];
}

const icon = 'h-4 w-4';

/** A group of tools; its name is for screen readers only (the toolbar shows no labels). */
function Group({ label, children }: { label: string; children: ReactNode }) {
  return <div role="group" aria-label={label} className="flex items-center gap-0.5">{children}</div>;
}

/** Icon-only tool: the English label is its name, the tooltip adds the shortcut or why it is off. */
function Tool({ label, title, pressed, disabled, keys, onClick, children }: {
  label: string; title?: string; pressed?: boolean; disabled?: boolean; keys?: string; onClick?: () => void; children: ReactNode;
}) {
  return (
    <button type="button" aria-label={label} title={title ?? label} aria-pressed={pressed} aria-disabled={disabled || undefined} aria-keyshortcuts={keys}
      onClick={disabled ? undefined : onClick} className={ribbonBtn(!!pressed && !disabled)}>
      {children}
    </button>
  );
}

/** Tooltip of a tool that only works in the other mode. */
const offIn = (label: string, why: string) => `${label} · ${why}`;

/** The tools of the canvas, in one floating bar at its top centre: view, navigate, display, review, export. */
export function WorkspaceRibbon({ plan, has3d, mode, onMode, nav, onNav, house, onViewAll, layers, scene, comment, designers, compare, exports }: Props) {
  const in2d = mode === '2d';
  const only3d = t('ws.only3d');
  // the top floor is never offered: cutting above it draws everything
  const cuts = house ? house.levels.slice(0, -1) : [];
  const cutName = house?.cut == null ? t('scene.allFloors') : house.levels.find((l) => l.level === house.cut)?.name ?? t('scene.allFloors');
  const shownExports = exports.filter((x) => !x.threeD || has3d);
  const content: Record<RibbonGroup, ReactNode> = {
    view: (onMode || house || (has3d && onViewAll)) && (
      <Group label={t('ws.ribbon.view')}>
        {onMode && <Segment size="md" label={t('workspace.viewMode')} value={mode} onChange={onMode} items={[{ id: '2d', label: '2D' }, { id: '3d', label: '3D' }]} />}
        {house && (
          <Tool label={t('scene.wholeHouse')} title={in2d ? offIn(t('scene.wholeHouse'), only3d) : t('scene.wholeHouseHint')} pressed={house.on} disabled={in2d} onClick={house.toggle}>
            <Layers aria-hidden className={icon} />
          </Tool>
        )}
        {house?.on && !in2d && cuts.length > 0 && (
          <Dropdown label={t('scene.cutAbove')} align="left" className={ribbonOutline} menuWidth="min-w-[180px]"
            button={<>{cutName}<ChevronDown aria-hidden className="h-3.5 w-3.5 text-subtext" /></>}>
            {(close) => [{ level: null, name: t('scene.allFloors') }, ...cuts].map((l) => (
              <button key={l.level ?? 'all'} type="button" role="menuitemradio" aria-checked={house.cut === l.level} className={menuItem} onClick={() => { house.onCut(l.level); close(); }}>
                <span className={`min-w-0 flex-1 truncate ${house.cut === l.level ? 'font-semibold text-brand' : 'font-medium'}`}>{l.name}</span>
              </button>
            ))}
          </Dropdown>
        )}
        {has3d && onViewAll && (
          <Tool label={t('scene.viewAll')} title={in2d ? offIn(t('scene.viewAll'), only3d) : t('scene.viewAllHint')} disabled={in2d} onClick={onViewAll}><Scan aria-hidden className={icon} /></Tool>
        )}
      </Group>
    ),
    // 2D drags always pan; Orbit is 3D only, so with a 3D view it stays in place, disabled, in 2D
    navigate: (
      <Group label={t('ws.ribbon.navigate')}>
        <Tool label={t('ws.pan')} title={t(in2d ? 'ws.panHint2d' : 'ws.panHint')} keys={in2d ? undefined : 'h'} pressed={in2d || nav === 'pan'} onClick={() => { if (!in2d) onNav('pan'); }}>
          <Hand aria-hidden className={icon} />
        </Tool>
        {has3d && (
          <Tool label={t('ws.orbit')} title={in2d ? offIn(t('ws.orbit'), only3d) : t('ws.orbitHint')} keys={in2d ? undefined : 'o'} pressed={!in2d && nav === 'orbit'} disabled={in2d} onClick={() => onNav('orbit')}>
            <Rotate3d aria-hidden className={icon} />
          </Tool>
        )}
      </Group>
    ),
    display: (plan.layers || (has3d && scene) || designers) && (
      <Group label={t('ws.ribbon.display')}>
        {designers && (
          <Tool label={t('ws.showDesigners')} title={in2d ? t('ws.showDesigners') : offIn(t('ws.showDesigners'), t('ws.only2d'))}
            pressed={in2d && designers.on} disabled={!in2d} onClick={designers.toggle}><Users aria-hidden className={icon} /></Tool>
        )}
        {plan.layers && <>
          <Tool label={t('ws.showFurniture')} pressed={layers.furniture} onClick={() => layers.onFurniture(!layers.furniture)}><Armchair aria-hidden className={icon} /></Tool>
          <Tool label={t('ws.showLights')} pressed={layers.lights && layers.furniture}
            onClick={() => { const v = !(layers.lights && layers.furniture); layers.onLights(v); if (v) layers.onFurniture(true); }}><Lamp aria-hidden className={icon} /></Tool>
        </>}
        {has3d && scene && <>
          <Tool label={t('ws.lights')} title={in2d ? offIn(t('ws.lights'), only3d) : t('ws.lightsHint')} pressed={scene.night} disabled={in2d} onClick={scene.onNight}><Moon aria-hidden className={icon} /></Tool>
          <Tool label={t('ws.ceiling')} title={in2d ? offIn(t('ws.ceiling'), only3d) : t(scene.ceilingOff ? 'scene.ceilingOffInHouse' : 'ws.ceilingHint')}
            pressed={scene.ceiling} disabled={in2d || scene.ceilingOff} onClick={scene.onCeiling}>
            <House aria-hidden className={icon} />
          </Tool>
          <Tool label={t('ws.overview')} title={in2d ? offIn(t('ws.overview'), only3d) : t('ws.overviewHint')}
            pressed={scene.overview} disabled={in2d} onClick={scene.onOverview}><Box aria-hidden className={icon} /></Tool>
          <Tool label={t('ws.quality')} title={in2d ? offIn(t('ws.quality'), only3d) : t(scene.highQuality ? 'ws.qualityHighHint' : 'ws.qualityLowHint')}
            pressed={scene.highQuality} disabled={in2d} onClick={scene.onQuality}><Sparkles aria-hidden className={icon} /></Tool>
        </>}
      </Group>
    ),
    review: (comment || (plan.compare && compare)) && (
      <Group label={t('ws.ribbon.review')}>
        {comment && (
          <Tool label={t('ws.commentMode')} title={t('ws.commentModeHint')} keys="c" pressed={comment.on} onClick={comment.toggle}><MapPin aria-hidden className={icon} /></Tool>
        )}
        {plan.compare && compare && <>
          <Tool label={t('ws.compareWith', { label: compare.selected.label })} title={in2d ? t('ws.compareWith', { label: compare.selected.label }) : offIn(t('compare.title'), t('ws.only2d'))}
            pressed={in2d && compare.on} disabled={!in2d} onClick={compare.toggle}><GitCompare aria-hidden className={icon} /></Tool>
          {in2d && (
            <Dropdown label={t('ws.compareVersion')} align="left" className={ribbonOutline}
              button={<>{compare.selected.label}<ChevronDown aria-hidden className="h-3.5 w-3.5 text-subtext" /></>}>
              {(close) => compare.options.map((o) => (
                <button key={o.id} type="button" role="menuitem" aria-current={o.id === compare.selected.id || undefined} className={menuItem} onClick={() => { compare.onPick(o.id); close(); }}>
                  <span className={`min-w-0 flex-1 truncate ${o.id === compare.selected.id ? 'font-semibold text-brand' : 'font-medium'}`}>{o.label}</span>
                  <StatusChip kind="version" value={o.status} size="sm" />
                </button>
              ))}
            </Dropdown>
          )}
        </>}
      </Group>
    ),
    export: shownExports.length > 0 && (
      <Group label={t('ws.ribbon.export')}>
        {shownExports.map((x) => {
          const off = !!x.threeD && in2d;
          return <Tool key={x.key} label={x.label} title={off ? offIn(x.label, only3d) : x.label} disabled={off} onClick={x.run}>{x.icon}</Tool>;
        })}
      </Group>
    ),
  };
  const shown = plan.groups.map((g) => [g, content[g]] as const).filter(([, node]) => !!node);
  return (
    <div role="toolbar" aria-label={t('ws.ribbon.label')} aria-orientation="horizontal"
      className="pointer-events-auto flex min-h-10 max-w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-1 rounded-lg border border-line bg-surface/95 p-1 shadow-float backdrop-blur-sm">
      {shown.map(([g, node], i) => <Fragment key={g}>{i > 0 && <Divider />}{node}</Fragment>)}
    </div>
  );
}
