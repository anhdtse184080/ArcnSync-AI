import { errorText, formatDateTime, formatMoney, t } from '../../i18n/index.ts';
import { sumMoney } from './rooms.ts';
import type { DesignerOption, ProjectTeam } from '../projects/projectApi';
import type { Comment, CommentReply, CommentTarget, DesignElement, DesignVersion, Floor, Product, Project, ProjectRole, Role, RoomDraft, VersionSummary } from './types';
import type { PaymentMilestoneResponse } from '../projects/services/contractsApi';

/** Money and time formatting live in src/i18n; re-exported for the workspace components. */
export const formatVnd = formatMoney;
export const formatTime = formatDateTime;

/** "W × D × H mm" of a product, or null when the supplier gave no size. */
export const productSize = (p: Pick<Product, 'width_mm' | 'depth_mm' | 'height_mm'>) =>
  [p.width_mm, p.depth_mm, p.height_mm].some((v) => v != null) ? t('ws.sizeMm', { w: p.width_mm ?? '—', d: p.depth_mm ?? '—', h: p.height_mm ?? '—' }) : null;

/**
 * Version label by viewer: homeowners read "Design 3" (v1.2 → "Design 1.2"), everyone else keeps the internal "v3".
 * One function for the project pages and the workspace (version menu, compare switch, decision).
 */
export const versionLabel = (label: string, role: string) =>
  role === 'homeowner' ? label.replace(/^v(?=\d)/i, t('cards.designPrefix')) : label;

/** What a version name needs: the BE label (per stage: "v4.1"), its stage, its parent and its order. */
export type VersionRef = Pick<VersionSummary, 'id' | 'version_type' | 'label' | 'parent_version_id' | 'version_no' | 'created_at'>;
export interface VersionName {
  /** 2D = LAYOUT_2D, 3D = RENDER_3D; null for any other stage (shown as its BE label). */
  kind: '2d' | '3d' | null;
  /** Next to the type badge, where room is short: "v4.1", "v4.1-a", "#3". */
  short: string;
  /** Everywhere else: "Layout v4.1", "3D v4.1-a", "3D #3". */
  full: string;
  /** The layout a 3D version was made from (null: a layout itself, or the parent is not in the list). */
  layoutId: string | null;
}

const byAge = (a: VersionRef, b: VersionRef) => a.version_no - b.version_no || a.created_at.localeCompare(b.created_at);
/** 0 → a, 25 → z, 26 → aa. */
const letters = (i: number): string => (i < 26 ? String.fromCharCode(97 + i) : letters(Math.floor(i / 26) - 1) + letters(i % 26));

/**
 * The layout a 3D version belongs to: the first 3D of a round is made from the approved layout (its parent), later
 * saves point at the 3D before them, so the chain up always ends at the layout. null when a link is missing.
 */
export function parentLayoutId(v: VersionRef, byId: ReadonlyMap<string, VersionRef>): string | null {
  const seen = new Set<string>();
  let at: VersionRef | undefined = v;
  while (at && !seen.has(at.id)) {
    seen.add(at.id);
    const up: VersionRef | undefined = at.parent_version_id ? byId.get(at.parent_version_id) : undefined;
    if (!up) return null;
    if (up.version_type === 'LAYOUT_2D') return up.id;
    at = up;
  }
  return null;
}

/**
 * Names that never collide between the two stages (the BE numbers each stage on its own, so both have a "v1.1"):
 * layouts keep their number, "Layout v4.1"; a 3D version takes its layout's number and a letter in the order it was
 * made, "3D v4.1-a", "3D v4.1-b". A 3D whose layout is unknown is "3D #n" (n = its place among all 3D versions).
 * The same for every role, in every place a version is named in the workspace.
 */
export function versionNames(all: readonly VersionRef[]): Map<string, VersionName> {
  const byId = new Map(all.map((v) => [v.id, v]));
  const names = new Map<string, VersionName>();
  const renders = all.filter((v) => v.version_type === 'RENDER_3D').sort(byAge);
  const perLayout = new Map<string, number>();
  for (const v of all) {
    if (v.version_type === 'LAYOUT_2D') names.set(v.id, { kind: '2d', short: v.label, full: t('ws.ver.layout', { n: v.label }), layoutId: null });
    else if (v.version_type !== 'RENDER_3D') names.set(v.id, { kind: null, short: v.label, full: v.label, layoutId: null });
  }
  renders.forEach((v, i) => {
    const layoutId = parentLayoutId(v, byId);
    if (!layoutId) {
      names.set(v.id, { kind: '3d', short: `#${i + 1}`, full: t('ws.ver.renderOrphan', { n: i + 1 }), layoutId: null });
      return;
    }
    const k = perLayout.get(layoutId) ?? 0;
    perLayout.set(layoutId, k + 1);
    const short = `${byId.get(layoutId)!.label}-${letters(k)}`;
    names.set(v.id, { kind: '3d', short, full: t('ws.ver.render', { n: short }), layoutId });
  });
  return names;
}

/** One version's display name ("Layout v4.1", "3D v4.1-a"), worked out against all the project's versions. */
export const versionDisplayLabel = (v: VersionRef, all: readonly VersionRef[]) => versionNames(all).get(v.id)?.full ?? v.label;

export interface VersionGroup<T> { layout: T | null; renders: T[] }
/**
 * The version menu: the newest version pinned on top ("Current"), then one group per layout, newest first, each
 * with the 3D versions made from it under it, newest first. 3D versions whose layout is unknown come last, in a
 * group without a header. The pinned version is not repeated below, unless it is a layout that has 3D versions
 * (it then still heads them).
 */
export function versionMenu<T extends VersionRef>(all: readonly T[]): { current: T | null; groups: VersionGroup<T>[] } {
  const names = versionNames(all);
  const newest = (a: T, b: T) => b.created_at.localeCompare(a.created_at) || b.version_no - a.version_no;
  const current = [...all].sort(newest)[0] ?? null;
  const rendersOf = (id: string | null) => all.filter((v) => v.version_type === 'RENDER_3D' && (names.get(v.id)?.layoutId ?? null) === id && v.id !== current?.id).sort(newest);
  const groups: VersionGroup<T>[] = all.filter((v) => v.version_type === 'LAYOUT_2D').sort(newest)
    .map((layout) => ({ layout, renders: rendersOf(layout.id) }))
    .filter((g) => g.layout.id !== current?.id || g.renders.length > 0);
  const orphans = rendersOf(null);
  if (orphans.length) groups.push({ layout: null, renders: orphans });
  return { current, groups };
}

/** Block không khớp products.block_code hay mã danh mục. */
export const isUnknownItem = (e: DesignElement) => !e.category;
/**
 * Only the designer works with block names; everyone else reads "Unidentified item".
 * The homeowner reads the product, or the category ("Armchair") until one is chosen: never a block code.
 */
export const elementName = (e: DesignElement, role: Role) =>
  role !== 'designer' && isUnknownItem(e) ? t('items.unidentified')
    : role === 'homeowner' ? e.product?.name ?? e.category?.name ?? t('items.unidentified')
    : e.product?.name ?? e.name ?? e.block_name;
export const elementCategory = (e: DesignElement, role: Role) =>
  e.category?.name ?? (role === 'designer' ? e.block_name : t('items.unidentified'));
/** Second line of an item in a list: the homeowner reads the supplier (the name line already says the category), others the category. */
export const elementSubline = (e: DesignElement, role: Role) =>
  role === 'homeowner' ? e.product?.supplier_name ?? '' : elementCategory(e, role);

/** A sliding door (balcony): glass panels that stay in the wall, in 2D and 3D; it has no swing. */
export const isSlider = (o: { type: string; code?: string | null }) => o.type === 'door' && /SLIDE|TRUOT|TRƯỢT/i.test(o.code ?? '');
/** Mount height set for the item or given by its product (m); undefined: the usual place of its kind. */
export const mountOverride = (e: DesignElement) => e.overrides?.mountHeight ?? (e.product?.specifications?.mountHeight as number | undefined);
/**
 * Size an item is drawn at in 3D (m). A chosen product keeps its own size: stretched to the block of the drawing, a
 * 60 x 120 table in an 80 x 80 block became a square. turned: the block is drawn along the other side, so the product
 * lies across it (w and d are still the product's). Kitchen units are built to the drawing and lights fit their own frame.
 */
export function drawnSize(e: Pick<DesignElement, 'width_mm' | 'depth_mm' | 'element_type' | 'category' | 'product'>): { w: number; d: number; turned: boolean } {
  const bw = e.width_mm / 1000, bd = Math.max(e.depth_mm / 1000, 0.03);
  const pw = (e.product?.width_mm ?? 0) / 1000, pd = (e.product?.depth_mm ?? 0) / 1000;
  if (!pw || !pd || e.element_type === 'LIGHTING' || e.category?.code.startsWith('KITCHEN_')) return { w: bw, d: bd, turned: false };
  const along = (w: number, d: number) => (w > d * 1.15 ? 1 : d > w * 1.15 ? -1 : 0);
  return { w: pw, d: pd, turned: along(bw, bd) * along(pw, pd) === -1 };
}
/** Where the underside of an item hangs over the floor (m): furniture 0, ceiling lights under the ceiling, wall items 1.2. */
export const mountY = (e: DesignElement, wallH: number, h: number) => {
  if (e.element_type === 'FURNITURE') return 0;
  const m = mountOverride(e);
  if (m != null) return m;
  return e.element_type === 'LIGHTING' ? wallH - h : 1.2;
};

/** Versions that can sit next to `current` in Compare: same stage, drawn on the floor in view, newest first. */
export const compareCandidates = <T extends Pick<VersionSummary, 'id' | 'version_no' | 'created_at'> & { version_type: string; floors: readonly { id: string }[] }>(versions: readonly T[], current: { id: string; version_type: string }, floorId: string): T[] =>
  versions
    .filter((v) => v.version_type === current.version_type && v.id !== current.id && (!floorId || v.floors.some((f) => f.id === floorId)))
    .sort((a, b) => b.version_no - a.version_no || b.created_at.localeCompare(a.created_at));

/** The requested version if it is still valid, otherwise the one just before `current`. candidates: newest first. */
export const pickCompareTarget = <T extends Pick<VersionSummary, 'id' | 'version_no'>>(candidates: readonly T[], current: Pick<VersionSummary, 'version_no'>, wanted: string | null): T | null =>
  candidates.find((v) => v.id === wanted) ?? candidates.find((v) => v.version_no < current.version_no) ?? candidates[0] ?? null;

const LIGHT_SIZE_MM = 300;
/** Height of a light the backend gives none for: as tall as it is narrow (min of width and depth), 300 mm when neither is known. */
export const lightHeightMm = (widthMm: number | null | undefined, depthMm: number | null | undefined) => {
  const known = [widthMm, depthMm].filter((v): v is number => typeof v === 'number' && v > 0);
  return known.length ? Math.min(...known) : LIGHT_SIZE_MM;
};

type Vec3 = { x: number; y: number; z: number };
/**
 * Puts a light's model in its frame (w × h × d metres, item origin at the bottom centre) without stretching it: one scale
 * for all three axes, the largest that fits. Centred in x/z. A ceiling light hangs with its top at the top of the frame
 * (the ceiling); a light with a mount height (wall light) has its centre at the item origin, the mount height.
 * min/max: the model's bounds at scale 1. Returns the scale and the model's position inside the item.
 */
export function fitLightModel(min: Vec3, max: Vec3, frame: { w: number; h: number; d: number }, hang: 'ceiling' | 'wall') {
  const ratios = [[frame.w, max.x - min.x], [frame.h, max.y - min.y], [frame.d, max.z - min.z]]
    .filter(([, size]) => size > 1e-9).map(([room, size]) => room / size);
  const s = ratios.length ? Math.min(...ratios) : 1;
  const mid = (a: number, b: number) => ((a + b) / 2) * s;
  return {
    scale: s,
    x: -mid(min.x, max.x),
    y: hang === 'ceiling' ? frame.h - max.y * s : -mid(min.y, max.y),
    z: -mid(min.z, max.z),
  };
}

/** Limits of UploadFloorDto in the backend. */
const FLOOR_HEIGHT_MIN_MM = 2000;
const FLOOR_HEIGHT_MAX_MM = 10000;
const NEW_FLOOR_HEIGHT_MM = 3000;

/** A floor row in the Upload dialog: floor_id null = a floor being added. drawn: the version already has a drawing of it. */
export interface UploadRow<F = unknown> { key: string; floor_id: string | null; level: number; name: string; floor_height_mm: number; file: F | null; drawn?: boolean }
export interface UploadRowError { name?: string; level?: string; height?: string; file?: string }

/**
 * Floors of the Upload dialog: every floor of the home (site survey) plus those of the version, once each, by level.
 * A floor of the home the version has not drawn yet is an existing floor (sent by id), never a new one: the backend
 * answers FLOOR_LEVEL_EXISTS to a new floor on a level the home already has.
 */
export function uploadFloors(apartment: readonly Floor[], drawn: readonly Floor[]): (Floor & { drawn: boolean })[] {
  const byId = new Map<string, Floor & { drawn: boolean }>();
  for (const f of apartment) byId.set(f.id, { id: f.id, level: f.level, name: f.name, floor_height_mm: f.floor_height_mm, drawn: false });
  for (const f of drawn) byId.set(f.id, { id: f.id, level: f.level, name: f.name, floor_height_mm: f.floor_height_mm, drawn: true });
  return [...byId.values()].sort((a, b) => a.level - b.level);
}

/**
 * Changes the Lead's upload left out (rooms assigned to Members), one group per room, in the order the backend lists
 * them. Keyed by floor and room id: rooms on different floors may share a name.
 */
export function ignoredByRoom<C extends { floor_id: string; room_id: string; room_name: string }>(changes: readonly C[]) {
  const groups = new Map<string, { floor_id: string; room_id: string; room_name: string; items: C[] }>();
  for (const c of changes) {
    const key = `${c.floor_id}|${c.room_id}`;
    const g = groups.get(key) ?? { floor_id: c.floor_id, room_id: c.room_id, room_name: c.room_name, items: [] };
    g.items.push(c);
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** A new floor goes one level above the highest row; the rows hold every floor of the home (uploadFloors). */
export const newUploadRow = <F,>(rows: readonly UploadRow<F>[]): UploadRow<F> => {
  const level = Math.max(0, ...rows.map((r) => r.level)) + 1;
  return { key: `new-${level}`, floor_id: null, level, name: t('upload.newFloorName', { n: level }), floor_height_mm: NEW_FLOOR_HEIGHT_MM, file: null };
};

/** `floors` field of the upload, in the same order as `files`. Rows without a file are not sent: the backend copies those floors. */
export const uploadFloorRefs = <F,>(rows: readonly UploadRow<F>[]) => rows.filter((r) => r.file).map((r) => (
  r.floor_id ? { floorId: r.floor_id } : { level: r.level, name: r.name.trim(), floorHeightMm: r.floor_height_mm }
));

/** Problems per row key, only for floors being added: existing floors cannot be edited here. */
export function uploadRowErrors<F>(rows: readonly UploadRow<F>[]): Record<string, UploadRowError> {
  const nameOf = (r: UploadRow<F>) => r.name.trim().toLowerCase();
  const out: Record<string, UploadRowError> = {};
  for (const r of rows) {
    if (r.floor_id) continue;
    const others = rows.filter((x) => x.key !== r.key);
    const e: UploadRowError = {};
    if (!r.name.trim()) e.name = t('upload.errFloorName');
    else if (others.some((x) => nameOf(x) === nameOf(r))) e.name = t('upload.errFloorNameTaken');
    if (others.some((x) => x.level === r.level)) e.level = t('upload.errFloorLevelTaken', { n: r.level });
    if (!Number.isInteger(r.floor_height_mm) || r.floor_height_mm < FLOOR_HEIGHT_MIN_MM || r.floor_height_mm > FLOOR_HEIGHT_MAX_MM) {
      e.height = t('upload.errFloorHeight', { min: FLOOR_HEIGHT_MIN_MM, max: FLOOR_HEIGHT_MAX_MM });
    }
    if (!r.file) e.file = t('upload.errNewFloorFile');
    if (Object.keys(e).length) out[r.key] = e;
  }
  return out;
}

/** Newest by version number, then by creation time. Does not rely on the order the API returns. */
export const latestVersion = <T extends Pick<VersionSummary, 'version_no' | 'created_at'>>(items: readonly T[]): T | undefined =>
  items.reduce<T | undefined>((best, v) => (!best || v.version_no > best.version_no || (v.version_no === best.version_no && v.created_at > best.created_at) ? v : best), undefined);

export interface QuickAnchor { target: CommentTarget; x: number; y: number; w: number; h: number }
export interface HintAnchor { x: number; y: number; w: number; h: number }
/** What the viewer is pointing at on the canvas. It belongs to one version and one floor. */
export interface CanvasUi {
  selEl: string | null;
  selComment: string | null;
  /** The comment popover: the only way to comment on an item or a spot (comment mode). */
  quick: QuickAnchor | null;
  hint: HintAnchor | null;
  commentMode: boolean;
}
/** State after changing version or floor. */
export const CLEAR_CANVAS: CanvasUi = { selEl: null, selComment: null, quick: null, hint: null, commentMode: false };
/** At Products a comment on an item is a request to change its model, colour or material. */
export const commentPlaceholder = (target: CommentTarget | null, isRender: boolean) =>
  t(isRender && target?.kind === 'element' ? 'comments.placeholderItem' : 'comments.placeholder');
/** A comment must not carry an element id from another version. */
export const targetInVersion = (target: CommentTarget, elements: readonly Pick<DesignElement, 'id'>[]) =>
  target.kind !== 'element' || elements.some((e) => e.id === target.element.id);
/**
 * The chosen product is no longer sold: INACTIVE, or its supplier is not active (backend `selection.available`, or the
 * items of a 422 PRODUCTS_UNAVAILABLE). It must be replaced before approval, so it counts as not chosen.
 */
export const isDiscontinuedItem = (e: Pick<DesignElement, 'product'>) => !!e.product?.unavailable;
/** Có danh mục (model minh hoạ) nhưng chưa chọn sản phẩm, hoặc sản phẩm đã ngừng kinh doanh. */
export const isNotChosenItem = (e: DesignElement) => e.choice === 'NOT_CHOSEN' || isDiscontinuedItem(e);
/** The item's choice chip: Unidentified, Discontinued, Chosen or Not chosen. */
export const itemChoice = (e: DesignElement): 'UNIDENTIFIED' | 'DISCONTINUED' | 'CHOSEN' | 'NOT_CHOSEN' =>
  isUnknownItem(e) ? 'UNIDENTIFIED' : isDiscontinuedItem(e) ? 'DISCONTINUED' : e.product ? 'CHOSEN' : 'NOT_CHOSEN';

export interface UnavailableProduct { elementId: string; productId: string; productName: string }
/** Items of a 422 PRODUCTS_UNAVAILABLE (`details.elements`); [] for any other error. */
export function unavailableProducts(e: unknown): UnavailableProduct[] {
  const err = (e ?? {}) as { code?: string; details?: { elements?: unknown } };
  if (err.code !== 'PRODUCTS_UNAVAILABLE' || !Array.isArray(err.details?.elements)) return [];
  return (err.details.elements as Partial<UnavailableProduct>[])
    .filter((x): x is UnavailableProduct => typeof x?.elementId === 'string')
    .map((x) => ({ elementId: x.elementId, productId: String(x.productId ?? ''), productName: String(x.productName ?? '') }));
}
/** Marks the products of these items as no longer sold (the backend said so on approve). Same array when none match. */
export function markDiscontinued<T extends Pick<DesignElement, 'id' | 'product'>>(elements: T[], ids: readonly string[]): T[] {
  if (!ids.length || !elements.some((e) => e.product && !e.product.unavailable && ids.includes(e.id))) return elements;
  return elements.map((e) => (e.product && !e.product.unavailable && ids.includes(e.id) ? { ...e, product: { ...e.product, unavailable: true } } : e));
}
/**
 * Product options the homeowner may not see yet: 422 PREVIOUS_MILESTONE_UNPAID (the layout installment is not paid).
 * Shown as a quiet line, not as an error.
 */
export const isQuietOptionsError = (e: unknown) => (e as { code?: string } | null)?.code === 'PREVIOUS_MILESTONE_UNPAID';

export type DiffKind = 'added' | 'removed' | 'moved' | 'replaced' | 'changed';
/** Compare arrows: blue, apart from the orange, green and red of the items they point at. */
export const MOVE_COLOR = '#1d4ed8';
export const DIFF_COLORS: Record<DiffKind, string> = { added: '#16a34a', removed: '#dc2626', moved: '#d97706', replaced: '#7c3aed', changed: '#2563eb' };

export type CommentKind = 'element' | 'point' | 'general';
export const commentKind = (c: Comment): CommentKind => (c.kind === 'ELEMENT' ? 'element' : c.kind === 'POINT' ? 'point' : 'general');

/**
 * A note the system wrote: the homeowner's reason for going back to a layout (systemKind REOPEN_REASON) or for asking
 * for changes (CHANGE_REQUEST), or the Lead's reason for sending a version over the budget limit (OVER_BUDGET_REASON).
 * Never a task: it has no Mark as addressed / Accept / Not yet, and never counts as open or waiting. A missing field
 * (older backend) is not a note.
 */
export const isSystemNote = (c: Partial<Pick<Comment, 'system_kind'>>) =>
  c.system_kind === 'REOPEN_REASON' || c.system_kind === 'CHANGE_REQUEST' || c.system_kind === 'OVER_BUDGET_REASON';

export interface ReopenNote { id: string; text: string }

/**
 * System notes written on this version, oldest first. A reopen reads "Homeowner went back to {label}: “{reason}”", where the
 * label is the version this one was copied from, as the version list names it ("an earlier layout" when that version is
 * unknown). A change request reads "Homeowner asked for changes: “{reason}”". An over-budget note reads "Over the
 * budget limit, designer’s note: {text}", the text as the backend wrote it (overrun and the Lead's reason).
 */
export function reopenNotes(
  threads: Pick<CommentThread, 'root'>[], version: Pick<VersionSummary, 'id' | 'parent_version_id'>, labels: Record<string, string>,
): ReopenNote[] {
  const source = version.parent_version_id ? labels[version.parent_version_id] : undefined;
  return threads
    .filter((x) => isSystemNote(x.root) && x.root.design_version_id === version.id)
    .map(({ root }) => ({
      id: root.id,
      text: root.system_kind === 'CHANGE_REQUEST'
        ? t('comments.changeRequestNote', { reason: root.content.trim() })
        : root.system_kind === 'OVER_BUDGET_REASON'
        ? t('comments.overBudgetNote', { text: root.content.trim() })
        : t('comments.reopenNote', { label: source ?? t('comments.anEarlierLayout'), reason: root.content.trim() }),
    }));
}

export interface CommentThread {
  root: Comment;
  replies: CommentReply[];
  /** Món của comment trong version đang xem (backend tìm theo tầng + dxf_handle); null nếu món đã bị xoá. */
  element: DesignElement | null;
  carried: boolean;
  num: number | null;
}

/** Backend đã gom comment (gồm comment chưa xong của bản trước). Ở đây chỉ gắn món và đánh số ghim theo thứ tự viết. */
export function commentThreads(comments: Comment[], version: Pick<DesignVersion, 'id' | 'elements'>): CommentThread[] {
  const byId = new Map(version.elements.map((e) => [e.id, e]));
  let n = 0;
  return comments.map((root) => ({
    root,
    replies: root.replies,
    element: root.current_element ? byId.get(root.current_element.id) ?? null : null,
    carried: root.design_version_id !== version.id,
    num: commentKind(root) === 'general' ? null : ++n,
  }));
}

/** The other side of the conversation: a designer waits on the homeowner and vice versa. Staff and admin wait on no one. */
const OTHER: Partial<Record<Role, Role>> = { designer: 'homeowner', homeowner: 'designer' };

/**
 * The designer marked it addressed: the homeowner has to accept it or say not yet.
 * Otherwise a thread is waiting for me when it is still OPEN and its latest message (the root or the newest reply)
 * was written by the other side. Shared by the project list ("Needs your action") and the workspace filter.
 */
export function waitingForMe(c: Pick<Comment, 'status' | 'author' | 'created_at' | 'replies'> & Partial<Pick<Comment, 'system_kind'>>, me: Role): boolean {
  if (isSystemNote(c)) return false;
  if (me === 'homeowner' && c.status === 'ADDRESSED') return true;
  const other = OTHER[me];
  if (!other || c.status !== 'OPEN') return false;
  const last = [c, ...c.replies].reduce((a, b) => (b.created_at > a.created_at ? b : a));
  return last.author.role === other;
}
export const countWaitingForMe = (comments: Comment[], me: Role) => comments.filter((c) => waitingForMe(c, me)).length;

/** Same count for the project list; a Member only answers for the rooms assigned to them. */
export function awaitingInScope(comments: Comment[], me: Role, project: Pick<Project, 'myProjectRole' | 'myRooms'>) {
  if (project.myProjectRole !== 'MEMBER') return countWaitingForMe(comments, me);
  const mine = new Set((project.myRooms ?? []).map((r) => r.id));
  return countWaitingForMe(comments.filter((c) => !!c.room_id && mine.has(c.room_id)), me);
}

/**
 * The viewer's role on the design team. When the backend says nothing, only the project's own designer counts as Lead:
 * anyone else gets no team rights.
 */
export const resolveProjectRole = (project: Pick<Project, 'myProjectRole' | 'designer' | 'members'>, viewerId: string): ProjectRole | null => {
  if (project.myProjectRole !== undefined) return project.myProjectRole;
  if (!viewerId) return null;
  if (project.designer?.id === viewerId) return 'LEAD';
  return project.members?.some((m) => m.designerId === viewerId) ? 'MEMBER' : null;
};

/**
 * People Staff can pick for the team: the available designers, plus whoever is on the team now
 * (they may have stopped taking projects, but they stay listed so they can be kept or removed).
 */
export function teamOptions(available: readonly DesignerOption[], team: ProjectTeam | null): DesignerOption[] {
  const seen = new Set(available.map((d) => d.id));
  const current = team ? [...(team.lead ? [team.lead] : []), ...team.members] : [];
  const extra = current.filter((p) => !seen.has(p.userId))
    .map((p): DesignerOption => ({ id: p.userId, fullName: p.name, email: p.email, isAvailable: false, activeProjectCount: 0 }));
  return [...available, ...extra];
}

/** A designer opening a project they are not on (any more) gets 404: they were taken off the team. */
export const isOffTeam = (e: unknown, role: Role) => {
  const err = e as { status?: number; code?: string } | null;
  return role === 'designer' && err?.status === 404 && (!err.code || err.code === 'PROJECT_NOT_FOUND');
};

export type StatusFilter = 'UNRESOLVED' | 'ALL';
export const statusMatches = (c: Pick<Comment, 'status'> & Partial<Pick<Comment, 'system_kind'>>, f: StatusFilter) => f === 'ALL' || (c.status !== 'RESOLVED' && !isSystemNote(c));

/**
 * Ghim 2D: bỏ RESOLVED trừ khi đang chọn thẻ đó. Comment theo món luôn có pin_position (backend lấy vị trí món), nên
 * món đã bị xoá ở bản sau vẫn có ghim: pinPoint rơi về pin_position khi thread.element là null.
 */
export const pinsToShow = (threads: CommentThread[], selectedId: string | null) =>
  threads.filter((t) => t.num !== null && (t.root.status !== 'RESOLVED' || t.root.id === selectedId));

export const pinPoint = (t: CommentThread) =>
  t.element ? { x: t.element.position.x, y: t.element.position.y } : t.root.pin_position;

export type Action =
  | 'upload' | 'download' | 'comment' | 'reply' | 'respond' | 'requestChanges'
  | 'approveLayout' | 'approveProducts'
  /** Lead saves a new version of the products (and merges room drafts). */
  | 'editItems'
  /** Change one item, the one in ctx.roomId. One designer per room: the Lead unless the room is someone else's, a Member only in their rooms. */
  | 'editItem'
  /** Member keeps a per-room draft. With ctx.roomId: that room. Without: the draft bar shows, and says so if no room is assigned yet. */
  | 'saveRoomDraft'
  /** Member uploads the DXF they edited in AutoCAD; only changes in their own rooms reach their drafts. */
  | 'uploadRoomDxf'
  /** Member hands a room draft to the Lead (Products and Layout). */
  | 'markRoomReady'
  /** Lead reads, previews and merges the Members' drafts. */
  | 'reviewDrafts'
  /** Lead takes a room from another designer, with their unmerged changes. */
  | 'takeOverRoom'
  /** Staff/Admin set or change the Lead (PUT /projects/:id/designer). Members and rooms are managed by the Lead. */
  | 'manageTeam'
  /** Lead gives rooms to people on the team. Work with no version yet. */
  | 'assignRooms'
  /** Lead uploads the first drawing: no version exists yet. */
  | 'uploadFirst'
  /** Lead closes a comment that needed no drawing change. */
  | 'addressComment'
  /** Choosing Major when creating a version: uses one change round. */
  | 'majorRevision'
  /** Download DXF, export .glb, save .png: only the project's design team (skill ui-nghiep-vu §7). */
  | 'exportFiles'
  /** Throw away a room draft (DELETE room-drafts/:roomId): the Lead any draft, a Member the drafts of their rooms. */
  | 'discardRoomDraft'
  /** Homeowner suggests another product of the same category in an item comment, at Products. */
  | 'suggestProduct'
  /** Homeowner at Products or Quotation goes back to an earlier layout (POST /design-versions/:id/layout-reopening). */
  | 'reopenLayout';

export interface CanCtx {
  role: Role;
  /** Null: the project has no version yet. awaiting_designer absent = false. */
  version: (Pick<DesignVersion, 'status' | 'version_type'> & { awaiting_designer?: boolean }) | null;
  project: Pick<Project, 'status'>;
  /** Null or absent: not on the design team, so no team rights. Never assumed to be Lead. */
  projectRole?: ProjectRole | null;
  assignedRoomIds?: readonly string[];
  /** Room of the item or draft being asked about. Null: the item is in no room. */
  roomId?: string | null;
  /** That room is assigned to someone other than the viewer. */
  roomOwnedByOther?: boolean;
  openCount?: number;
  unknownCount?: number;
  notChosenCount?: number;
  /** Major change rounds left in this version's stage; undefined = not known yet. */
  revisionsLeft?: number;
}

/**
 * Why a change in an uploaded DXF did not reach the draft, worded for the Member.
 * `owner`: who has the room, for OUTSIDE_ASSIGNED_ROOMS (the backend only names the room).
 */
export function ignoredReasonText(reason: string, room: string | null, owner?: string | null): string {
  switch (reason) {
    case 'OUTSIDE_ASSIGNED_ROOMS':
      return room && owner ? t('drafts.ignoredReason.outsideOwned', { room, name: owner }) : room ? t('drafts.ignoredReason.outside', { room }) : t('drafts.ignoredReason.outsideNoRoom');
    case 'MOVED_OUT_OF_ROOM': return t('drafts.ignoredReason.movedOut');
    case 'STRUCTURE_LEAD_ONLY': return t('drafts.ignoredReason.structure');
    case 'BLOCK_NOT_IN_BASE': return t('drafts.ignoredReason.blockNotInBase');
    case 'UNKNOWN_ROOM': return t('drafts.ignoredReason.unknownRoom');
    default: return reason;
  }
}

/**
 * Items of one category the viewer may change, for "Use for all": each id once, in the order given.
 * canEdit: the editItem right for the item's room (a Member only in their rooms).
 */
export function sameCategoryIds(elements: readonly Pick<DesignElement, 'id' | 'room_id' | 'category'>[], categoryId: string, canEdit: (roomId: string | null) => boolean): string[] {
  const ids = new Set<string>();
  for (const e of elements) if (e.category?.id === categoryId && canEdit(e.room_id)) ids.add(e.id);
  return [...ids];
}

/**
 * Why this version cannot be approved yet, one line each, worded for the viewer.
 * awaitingDesigner: a system-made version the Lead has not submitted yet (the Products version, or a layout the
 * homeowner reopened). The homeowner gets its own line in the decision block (awaitingNotice) instead; designers and
 * staff read it here.
 */
export function approveBlockers(action: 'approveLayout' | 'approveProducts', { role, openCount = 0, unknownCount = 0, notChosenCount = 0, awaitingDesigner = false }: Pick<CanCtx, 'role' | 'openCount' | 'unknownCount' | 'notChosenCount'> & { awaitingDesigner?: boolean }): string[] {
  const unknown = role !== 'designer' ? t('reasons.unknownCustomer')
    : action === 'approveLayout' ? `${t('reasons.unknownItems', { n: unknownCount })}: ${t('reasons.unknownHint')}`
    : t('reasons.unknownItems', { n: unknownCount });
  return [
    awaitingDesigner && role !== 'homeowner' ? t('reasons.awaitingDesigner') : '',
    openCount ? t('reasons.openComments', { n: openCount }) : '',
    unknownCount ? unknown : '',
    action === 'approveProducts' && notChosenCount ? t('reasons.notChosen', { n: notChosenCount }) : '',
  ].filter(Boolean);
}

/**
 * ok=false + reason: hiện nút mờ kèm lý do; ok=false không reason: ẩn.
 *
 * approveProducts, đã đối chiếu backend (src/modules/designs, 09/11):
 * - POST /design-versions/:id/edits nhận addressedCommentIds, gồm cả comment gốc OPEN chuyển từ bản trước
 *   (design-products.service.ts saveEdit); backend không tự chuyển OPEN → ADDRESSED khi tạo version EDIT.
 * - approve chặn COMMENTS_OPEN ở cả 2 giai đoạn, theo comment gốc OPEN hiện ở version được duyệt: viết ở bản đó
 *   hoặc từ bản cũ hơn cùng giai đoạn (comments.repository.ts rootsInScope). openCount đọc cùng phạm vi đó.
 */
export function can(action: Action, { role, version, project, projectRole = null, assignedRoomIds = [], roomId, roomOwnedByOther = false, openCount = 0, unknownCount = 0, notChosenCount = 0, revisionsLeft }: CanCtx): { ok: boolean; reason?: string } {
  const yes = { ok: true }, no = { ok: false };
  const customer = role === 'homeowner';
  const lead = role === 'designer' && projectRole === 'LEAD', member = role === 'designer' && projectRole === 'MEMBER';
  const closed = project.status === 'COMPLETED' || project.status === 'CANCELLED';
  if (action === 'manageTeam') return (role === 'staff' || role === 'admin') && !closed ? yes : no;
  if (action === 'assignRooms') return lead && !closed ? yes : no;
  if (action === 'uploadFirst') return lead && project.status === 'IN_DESIGN' ? yes : no;
  // Backend GET /design-versions/:id/file: the Lead and Admin (Customer / Staff → 403 DOWNLOAD_FORBIDDEN; a Member → 403
  // DOWNLOAD_FORBIDDEN reason USE_ROOM_FILE: Members get GET /design-versions/:id/room-file, their rooms' items only).
  if (action === 'download') return lead || role === 'admin' ? yes : no;
  if (action === 'exportFiles') return lead || member ? yes : no;
  if (action === 'majorRevision') return !lead ? no : revisionsLeft === 0 ? { ok: false, reason: t('reasons.noMajorLeft') } : yes;
  if (!version) return no;
  const layout = version.version_type === 'LAYOUT_2D', render = version.version_type === 'RENDER_3D';
  const inRoom = roomId != null && assignedRoomIds.includes(roomId);
  // Backend: CUSTOMER, LAYOUT_2D already approved (or one before it), project at Products or Quotation (Quotation: the
  // quotation is cancelled; else 422 PROJECT_NOT_REOPENABLE, or QUOTATION_ALREADY_ACCEPTED). Uses one Major round of
  // LAYOUT_2D (revisionsLeft is that stage's, the version being a layout): none left → 422 REVISION_LIMIT_REACHED.
  if (action === 'reopenLayout') {
    const reopenable = customer && layout && (project.status === 'PRODUCT_SELECTION' || project.status === 'QUOTING')
      && (version.status === 'APPROVED' || version.status === 'SUPERSEDED');
    if (!reopenable) return no;
    return revisionsLeft === 0 ? { ok: false, reason: t('workspace.reopenNoRounds') } : yes;
  }
  const approving = action === 'approveLayout' || action === 'approveProducts';
  // Out of change rounds the customer may go back and approve an earlier version (backend: SUPERSEDED → APPROVED).
  const earlierApprovable = approving && version.status === 'SUPERSEDED' && revisionsLeft === 0 && project.status === (layout ? 'IN_DESIGN' : 'PRODUCT_SELECTION');
  const locked = closed || (version.status === 'SUPERSEDED' && !earlierApprovable) || version.status === 'APPROVED';
  if (locked) return no;
  const choosing = render && project.status === 'PRODUCT_SELECTION';
  // Backend 422 VERSION_NOT_SUBMITTED_BY_DESIGNER on approve and on revision requests until the Lead's first save
  // (the system-made Products version, and the layout made when the homeowner reopens it).
  const awaiting = !!version.awaiting_designer;
  // Room drafts: product swaps at Products; at Layout only the Members' DXF uploads (backend lockDraftableVersion).
  const layoutOpen = layout && project.status === 'IN_DESIGN';
  const drafting = choosing || layoutOpen;
  // A layout past Layout is closed: no comments, replies or answers (backend 409/422 VERSION_LOCKED).
  const layoutClosed = layout && !layoutOpen;
  const ctx = { role, openCount, unknownCount, notChosenCount };
  const blocked = (a: 'approveLayout' | 'approveProducts') => {
    const why = approveBlockers(a, ctx);
    return why.length ? { ok: false, reason: why.join('. ') } : yes;
  };
  switch (action) {
    case 'upload': return lead && layout && project.status === 'IN_DESIGN' ? yes : no;
    // Backend POST /design-versions/:id/comments: Customer, Designer, Staff of the project (Admin views only).
    case 'comment':
    case 'reply': return !layoutClosed && (lead || member || customer || role === 'staff') ? yes : no;
    case 'respond': return customer && !layoutClosed ? yes : no;
    case 'editItems': return lead && choosing ? yes : no;
    case 'reviewDrafts': return lead && drafting ? yes : no;
    case 'takeOverRoom': return lead && choosing && roomOwnedByOther ? yes : no;
    case 'editItem': return choosing && ((lead && !roomOwnedByOther) || (member && inRoom)) ? yes : no;
    case 'saveRoomDraft': return member && choosing && (roomId === undefined || inRoom) ? yes : no;
    // Backend: newest LAYOUT_2D in IN_DESIGN, at least one assigned room (else 403 ROOM_NOT_ASSIGNED). Walls and doors
    // follow the survey and the layout is locked at Products (422 LAYOUT_LOCKED_IN_PRODUCTS): there only products change.
    case 'uploadRoomDxf': return member && layoutOpen && assignedRoomIds.length > 0 ? yes : no;
    case 'markRoomReady': return member && drafting && (roomId === undefined || inRoom) ? yes : no;
    // Backend records ADDRESS on the stage's current version: the newest one still awaiting review.
    case 'addressComment': return lead && !layoutClosed && (version.status === 'SUBMITTED' || version.status === 'REVISION_REQUESTED') ? yes : no;
    case 'requestChanges':
      // No button when out of rounds; the decision block says why (workspace.noRoundsLeft).
      if (!customer || !(layout || render) || revisionsLeft === 0 || awaiting) return no;
      return openCount ? yes : { ok: false, reason: t('reasons.commentFirst') };
    case 'approveLayout': return customer && layout && !awaiting ? blocked('approveLayout') : no;
    case 'approveProducts': return customer && render && !awaiting ? blocked('approveProducts') : no;
    // Backend DELETE room-drafts/:roomId: the draft owner or the Lead, on the newest version (409 VERSION_NOT_CURRENT).
    case 'discardRoomDraft': return drafting && (lead || (member && inRoom)) ? yes : no;
    // Backend proposedProductId: CUSTOMER, root item comment, RENDER_3D (422 INVALID_PROPOSED_PRODUCT otherwise).
    case 'suggestProduct': return customer && choosing ? yes : no;
  }
  return no;
}

/** Fields of a contract payment milestone the workspace reads (GET /projects/:id/contract). */
export type StageMilestone = Pick<PaymentMilestoneResponse, 'id' | 'stageType' | 'status' | 'amount' | 'dueDate' | 'reviewDeadline' | 'approvedVersionId' | 'autoApproved'>;

/** The payment milestone of a design stage: Layout → LAYOUT_2D, Products → RENDER_3D. Concept has none. */
export const stageMilestone = <M extends Pick<StageMilestone, 'stageType'>>(milestones: readonly M[], versionType: string | null | undefined): M | null =>
  versionType === 'LAYOUT_2D' || versionType === 'RENDER_3D' ? milestones.find((m) => m.stageType === versionType) ?? null : null;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Review deadline of a version awaiting the homeowner: `soon` when less than 24 hours are left. */
export function reviewDue(milestone: Pick<StageMilestone, 'reviewDeadline'> | null, version: Pick<DesignVersion, 'status'>, now = Date.now()): { at: string; soon: boolean } | null {
  if (!milestone?.reviewDeadline || version.status !== 'SUBMITTED') return null;
  return { at: milestone.reviewDeadline, soon: new Date(milestone.reviewDeadline).getTime() - now < DAY_MS };
}

/** Payment shown after a stage is approved. Only the homeowner pays, and only while it is due. */
export function paymentState(milestone: Pick<StageMilestone, 'status'> | null, role: Role): { status: 'INVOICED' | 'OVERDUE' | 'PAID'; canPay: boolean } | null {
  const status = milestone?.status;
  if (status !== 'INVOICED' && status !== 'OVERDUE' && status !== 'PAID') return null;
  return { status, canPay: role === 'homeowner' && status !== 'PAID' };
}

/** The version the scheduler approved when the review window ran out. */
export const isAutoApproved = (versionId: string, milestones: readonly Pick<StageMilestone, 'approvedVersionId' | 'autoApproved'>[]) =>
  milestones.some((m) => m.autoApproved && m.approvedVersionId === versionId);

export const payUrl = (projectId: string, milestoneId: string) =>
  `/homeowner/payments?projectId=${encodeURIComponent(projectId)}&milestoneId=${encodeURIComponent(milestoneId)}`;

/**
 * What the Save dialog shows for Minor / Major.
 * - first: the Lead's first save of the system-made Products version (RENDER_3D). The backend ignores revisionType and
 *   always records MINOR, even when merging drafts with moved items, and uses no change round.
 * - pick: the Lead chooses, also when merging drafts with moved items (Minor still works once the Major rounds are used up).
 * A LAYOUT_2D the homeowner reopened is also awaiting_designer, but it is no 'first': it follows the normal rules, and
 * the designer decides whether the change uses a Major round.
 */
export const revisionMode = (version: { awaiting_designer?: boolean; version_type: string } | null): 'first' | 'pick' =>
  version?.awaiting_designer && version.version_type === 'RENDER_3D' ? 'first' : 'pick';

/** The homeowner's line in the decision block while the designer has not submitted the version yet (Products, or a reopened layout). */
export const awaitingNotice = (role: Role, version: { awaiting_designer?: boolean } | null) =>
  role === 'homeowner' && !!version?.awaiting_designer ? t('workspace.awaitingDesigner') : null;

/**
 * Comments a Member marked addressed in the drafts being merged. The backend marks them ADDRESSED itself when the Lead
 * merges, so the Save dialog lists them read-only instead of sending them. Only comments still OPEN, once each.
 */
export function draftAddressedNotes(drafts: readonly Pick<RoomDraft, 'addressed_comment_ids' | 'designer_name'>[], open: readonly Pick<Comment, 'id' | 'content' | 'status'>[]) {
  const seen = new Set<string>();
  return drafts.flatMap((d) => d.addressed_comment_ids.flatMap((id) => {
    const c = open.find((x) => x.id === id && x.status === 'OPEN');
    if (!c || seen.has(id)) return [];
    seen.add(id);
    return [{ commentId: id, content: c.content, member: d.designer_name }];
  }));
}

/** Suggested price minus the item's current price; null when the item has no product yet. Exact, never as floats. */
export const proposalDelta = (proposedPrice: string, currentPrice: string | null | undefined) =>
  currentPrice ? sumMoney([proposedPrice, currentPrice.startsWith('-') ? currentPrice.slice(1) : `-${currentPrice}`]) : null;

/** Discard draft: these codes mean something else there than in the generic messages. */
export function discardErrorText(e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  return code === 'ROOM_NOT_ASSIGNED' || code === 'ROOM_DRAFT_NOT_FOUND' || code === 'VERSION_NOT_CURRENT' ? t(`drafts.discardErr.${code}`) : errorText(e);
}

/**
 * Category model URLs: an Admin upload is served by the API (/product-categories/:id/model-3d, needs the token);
 * anything else (/models/placeholders/ph-*.glb) is a static file of the frontend.
 */
export const isApiModelPath = (url: string) => url.startsWith('/product-categories/');

/**
 * The first layout needs a chosen concept (backend: 422 CONCEPT_NOT_APPROVED).
 * 'create' = in design, no layout, no concept sent yet; 'waiting' = sent, the homeowner hasn't chosen;
 * null = nothing blocks the layout; undefined = not known yet.
 */
export function conceptGate({ status, hasLayout, approved, submittedCount = 0 }: {
  status: string; hasLayout?: boolean; approved?: boolean; submittedCount?: number;
}): 'create' | 'waiting' | null | undefined {
  if (status !== 'IN_DESIGN' || hasLayout === true || approved === true) return null;
  if (hasLayout === undefined || approved === undefined) return undefined;
  return submittedCount > 0 ? 'waiting' : 'create';
}

/** Member: the first assigned room, lowest floor first, rooms in drawing order. null when none of them is drawn. */
export function firstOwnRoom(floors: readonly { id: string; level: number; scene_json: { rooms: readonly { room_id?: string | null }[] } }[], assignedRoomIds: readonly string[]): { floorId: string; roomId: string } | null {
  if (!assignedRoomIds.length) return null;
  for (const f of [...floors].sort((a, b) => a.level - b.level)) {
    const r = f.scene_json.rooms.find((x) => !!x.room_id && assignedRoomIds.includes(x.room_id));
    if (r?.room_id) return { floorId: f.id, roomId: r.room_id };
  }
  return null;
}

type Pickable = Pick<DesignElement, 'id' | 'category' | 'product'>;
/** Items counted by the product-selection progress: the viewer may edit them and they have a category to choose from. */
const selectable = <T extends Pickable>(elements: readonly T[], canEdit: (e: T) => boolean) => elements.filter((e) => !!e.category && canEdit(e));
/** A product is chosen and still sold: a discontinued one counts as not chosen. */
const hasLiveProduct = (e: Pickable) => !!e.product && !isDiscontinuedItem(e);

/** "Selected done/total": items the viewer may choose a product for, and how many already have one (draft applied). */
export function selectionProgress<T extends Pickable>(elements: readonly T[], canEdit: (e: T) => boolean): { done: number; total: number } {
  const own = selectable(elements, canEdit);
  return { done: own.filter(hasLiveProduct).length, total: own.length };
}

/** The next item still without a product, after `currentId` in list order and wrapping to the start; null when all are chosen. */
export function nextUnchosen<T extends Pickable>(elements: readonly T[], currentId: string | null, canEdit: (e: T) => boolean): T | null {
  const at = currentId ? elements.findIndex((e) => e.id === currentId) : -1;
  const ordered = [...elements.slice(at + 1), ...elements.slice(0, at + 1)];
  return selectable(ordered, canEdit).find((e) => !hasLiveProduct(e) && e.id !== currentId) ?? null;
}

/** The unsaved changes without the ones for `id` (undo one item); the same object when it had none. */
export function dropPatch<T>(patches: Record<string, T>, id: string): Record<string, T> {
  if (!(id in patches)) return patches;
  const { [id]: _gone, ...rest } = patches;
  return rest;
}

export interface StepHintCtx {
  role: Role;
  /** Designer: Lead of the project (false = Member). */
  isLead: boolean;
  projectStatus: string | null | undefined;
  versionType: string | null | undefined;
  versionStatus: string | null | undefined;
  /** System-made version the Lead has not submitted yet. */
  awaiting: boolean;
}
/** What the viewer has to do at this step, as an i18n key under ws.hint; null when there is nothing useful to say. */
export function stepHint({ role, isLead, projectStatus, versionType, versionStatus, awaiting }: StepHintCtx): string | null {
  if (role === 'staff' || role === 'admin') return 'ws.hint.viewOnly';
  if (role === 'homeowner') {
    if (projectStatus === 'PRODUCT_SELECTION' && versionType === 'RENDER_3D' && awaiting) return 'ws.hint.ownerWaiting';
    if (versionStatus !== 'SUBMITTED' || awaiting) return null;
    if (versionType === 'LAYOUT_2D') return 'ws.hint.ownerLayout';
    if (versionType === 'RENDER_3D') return 'ws.hint.ownerProducts';
    return null;
  }
  if (projectStatus === 'IN_DESIGN') return isLead ? 'ws.hint.leadLayout' : 'ws.hint.memberLayout';
  if (projectStatus === 'PRODUCT_SELECTION') return isLead ? 'ws.hint.leadProducts' : 'ws.hint.memberProducts';
  return null;
}

/** Colour of the bar's "Major revisions left" chip: plain with rounds to spare, amber on the last one, rose with none. */
export const roundsTone = (remaining: number): 'neutral' | 'amber' | 'rose' => (remaining <= 0 ? 'rose' : remaining === 1 ? 'amber' : 'neutral');

/** Groups of the workspace ribbon, left to right. */
export type RibbonGroup = 'view' | 'navigate' | 'display' | 'review' | 'export';
export interface RibbonPlan {
  groups: RibbonGroup[];
  /** Display: the furniture and lights layer switches (the homeowner only gets day/night and ceiling). */
  layers: boolean;
  /** Review: the Compare switch and its version picker. */
  compare: boolean;
}
/**
 * Which ribbon groups a role sees. The homeowner gets viewing, navigating, the furniture / lights switches, day/night and
 * ceiling, comment pins and the Compare switch (so a compare opened from the version menu can be turned off); no exports. Inside a group each control still follows its own can() check.
 */
export function ribbonGroupsFor(role: Role): RibbonPlan {
  if (role === 'homeowner') return { groups: ['view', 'navigate', 'display', 'review'], layers: true, compare: true };
  return { groups: ['view', 'navigate', 'display', 'review', 'export'], layers: true, compare: true };
}

/** Tabs of the workspace's left rail. */
export type LeftTab = 'floors' | 'library' | 'ai' | 'quantities';
/** One tab of the left rail; enabled false = shown greyed with the reason (an i18n key) as its tooltip. */
export interface LeftTabState { id: LeftTab; enabled: boolean; reason?: string }
/**
 * The left rail's tabs. The design team and staff always get the same four in the same order, the ones this step
 * does not offer greyed out: Library at Products for designers, AI where the AI tab is offered (aiTab: Products, not the
 * homeowner). Quantities & estimate is open to everyone at both steps. The homeowner gets Floors & rooms and Quantities.
 */
export function leftTabsFor(role: Role, { isRender, aiTab }: { isRender: boolean; aiTab: boolean }): LeftTabState[] {
  if (role === 'homeowner') return [{ id: 'floors', enabled: true }, { id: 'quantities', enabled: true }];
  const library = isRender && role === 'designer';
  return [
    { id: 'floors', enabled: true },
    library ? { id: 'library', enabled: true } : { id: 'library', enabled: false, reason: isRender ? 'ws.libraryTeamOnly' : 'ws.libraryAtProducts' },
    aiTab ? { id: 'ai', enabled: true } : { id: 'ai', enabled: false, reason: 'ws.aiOff' },
    { id: 'quantities', enabled: true },
  ];
}

/** Budget chip tone: green under 90% of the limit, amber from 90%, red past it. */
export const budgetTone = (state: 'WITHIN' | 'NEAR' | 'OVER') => (state === 'OVER' ? 'red' : state === 'NEAR' ? 'amber' : 'green');

/** Same as the backend (DesignQuantitiesService): past this many percent over the limit, saving is refused. */
export const MAX_OVER_BUDGET_PERCENT = 30;

/**
 * What the budget would read once the unsaved changes are saved: the chosen total plus the unsaved change (the merge
 * summary's delta) plus the design fee, against the limit. Estimates of unchosen items are left out, as the backend
 * checks only chosen items when the Lead sends the version. Null when there is nothing unsaved.
 * blocked: more than MAX_OVER_BUDGET_PERCENT past the limit (rounded to 0.1 as the backend does), so it can't be saved.
 */
export function projectedBudget(budget: { chosenTotal: string; designFee: string; limit: string }, unsavedDelta: string | null) {
  const delta = Number(unsavedDelta ?? 0);
  if (!delta) return null;
  const total = Number(budget.chosenTotal) + delta + Number(budget.designFee);
  const limit = Number(budget.limit);
  const overPercent = limit > 0 ? Math.round(((total - limit) / limit) * 1000) / 10 : 100;
  return {
    total, over: total > limit, blocked: total > limit && overPercent > MAX_OVER_BUDGET_PERCENT,
    usedPercent: limit > 0 ? Math.round((total / limit) * 1000) / 10 : 0,
  };
}

export type PanelTab = 'comments' | 'details';
/** The right panel is Comments | Details for every role: the homeowner opens on Comments, the design team on Details. */
export const defaultPanelTab = (role: Role): PanelTab => (role === 'homeowner' ? 'comments' : 'details');

/** Where the dismissal of a step hint is kept: per project and per step, so the next step's hint shows again. */
export const hintStorageKey = (projectId: string, hintKey: string) => `ws.hint.${projectId}.${hintKey}`;
/** A step hint the viewer closed (key: hintStorageKey). Private mode: never stored, so shown again after a reload. */
export const isHintHidden = (key: string) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
export const hideHint = (key: string) => { try { localStorage.setItem(key, '1'); } catch { /* private mode */ } };
