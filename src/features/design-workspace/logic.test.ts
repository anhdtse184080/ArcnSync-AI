import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorText, t } from '../../i18n/index.ts';
import { approveBlockers, budgetTone, projectedBudget, can, defaultPanelTab, isDiscontinuedItem, isNotChosenItem, isQuietOptionsError, itemChoice, markDiscontinued, unavailableProducts, dropPatch, hintStorageKey, leftTabsFor, ribbonGroupsFor, elementName, elementSubline, isSystemNote, reopenNotes, statusMatches, waitingForMe, firstOwnRoom, fitLightModel, nextUnchosen, sameCategoryIds, ignoredByRoom, latestVersion, lightHeightMm, newUploadRow, pickCompareTarget, revisionMode, roundsTone, selectionProgress, stepHint, uploadFloorRefs, uploadFloors, uploadRowErrors, versionLabel } from './logic.ts';
import type { CanCtx, UploadRow } from './logic.ts';
import type { Comment, DesignElement } from './types.ts';

test('homeowners read "Design N", everyone else the internal label', () => {
  assert.equal(versionLabel('v3', 'homeowner'), 'Design 3');
  assert.equal(versionLabel('v1.2', 'homeowner'), 'Design 1.2');
  assert.equal(versionLabel('v3', 'designer'), 'v3');
});

test('latest version: highest number, then newest; none for an empty list', () => {
  const a = { version_no: 2, created_at: '2026-01-01T00:00:00Z' };
  const b = { version_no: 2, created_at: '2026-01-02T00:00:00Z' };
  const c = { version_no: 1, created_at: '2026-03-01T00:00:00Z' };
  assert.equal(latestVersion([a, c, b]), b);
  assert.equal(latestVersion([]), undefined);
});

test('compare target: the wanted version, else the one before current, else the first', () => {
  const v3 = { id: 'v3', version_no: 3 }, v1 = { id: 'v1', version_no: 1 };
  assert.equal(pickCompareTarget([v3, v1], { version_no: 4 }, 'v1'), v1);
  assert.equal(pickCompareTarget([v3, v1], { version_no: 2 }, 'gone'), v1);
  assert.equal(pickCompareTarget([v3], { version_no: 2 }, null), v3);
  assert.equal(pickCompareTarget([], { version_no: 2 }, null), null);
});

const row = (r: Partial<UploadRow<string>>): UploadRow<string> =>
  ({ key: 'k', floor_id: null, level: 1, name: 'Floor 1', floor_height_mm: 3000, file: 'plan.dxf', ...r });

test('upload rows: existing floors are not checked, new floors are', () => {
  const errors = uploadRowErrors([
    row({ key: 'old', floor_id: 'f1', name: '', file: null }),
    row({ key: 'a', level: 2, name: 'Attic' }),
    row({ key: 'b', level: 2, name: ' attic ', floor_height_mm: 1500, file: null }),
  ]);
  assert.equal(errors.old, undefined);
  assert.deepEqual(Object.keys(errors.b).sort(), ['file', 'height', 'level', 'name']);
  assert.deepEqual(Object.keys(errors.a).sort(), ['level', 'name']);
});

test('upload refs: only rows with a file, existing floors by id', () => {
  assert.deepEqual(uploadFloorRefs([
    row({ floor_id: 'f1' }),
    row({ key: 'n', level: 2, name: ' Roof ', file: 'roof.dxf' }),
    row({ key: 'x', level: 3, file: null }),
  ]), [{ floorId: 'f1' }, { level: 2, name: 'Roof', floorHeightMm: 3000 }]);
});

const L1 = { id: 'f1', level: 1, name: 'Floor 1', floor_height_mm: 3000 };
const L2 = { id: 'f2', level: 2, name: 'Floor 2', floor_height_mm: 3200 };

test('upload floors: every floor of the home, once, by level; the version marks the drawn ones', () => {
  const floors = uploadFloors([L2, L1], [L1]);
  assert.deepEqual(floors.map((f) => [f.id, f.drawn]), [['f1', true], ['f2', false]]);
  assert.deepEqual(uploadFloors([], [L1]).map((f) => f.id), ['f1']);
});

test('add floor goes above every floor of the home, and a surveyed floor is sent by id', () => {
  const rows: UploadRow<string>[] = uploadFloors([L1, L2], [L1])
    .map((f) => ({ key: f.id, floor_id: f.id, level: f.level, name: f.name, floor_height_mm: f.floor_height_mm, file: null, drawn: f.drawn }));
  const added = newUploadRow(rows);
  assert.equal(added.level, 3);
  assert.equal(added.floor_id, null);
  rows[1].file = 'floor2.dxf';
  assert.deepEqual(uploadFloorRefs(rows), [{ floorId: 'f2' }]);
});

const ctx = (c: Partial<CanCtx>): CanCtx => ({
  role: 'homeowner', projectRole: null, project: { status: 'IN_DESIGN' },
  version: { status: 'SUBMITTED', version_type: 'LAYOUT_2D' }, ...c,
});

test('a layout reopened by the homeowner is locked until the designer submits it', () => {
  const awaiting = ctx({ version: { status: 'SUBMITTED', version_type: 'LAYOUT_2D', awaiting_designer: true }, openCount: 1 });
  assert.equal(can('approveLayout', awaiting).ok, false);
  assert.equal(can('approveLayout', awaiting).reason, undefined);
  assert.equal(can('requestChanges', awaiting).ok, false);
  assert.equal(can('approveLayout', ctx({})).ok, true);
  assert.deepEqual(approveBlockers('approveLayout', { role: 'designer', awaitingDesigner: true }).length, 1);
  assert.deepEqual(approveBlockers('approveLayout', { role: 'homeowner', awaitingDesigner: true }), []);
});

test('save mode: only the first save of the Products version is "first"; a reopened layout follows the normal rules', () => {
  const products = { awaiting_designer: true, version_type: 'RENDER_3D' };
  const reopened = { awaiting_designer: true, version_type: 'LAYOUT_2D' };
  assert.equal(revisionMode(products), 'first');
  // merging moved items no longer forces Major: the Lead picks
  assert.equal(revisionMode(reopened), 'pick');
  assert.equal(revisionMode({ awaiting_designer: false, version_type: 'RENDER_3D' }), 'pick');
  assert.equal(revisionMode({ awaiting_designer: false, version_type: 'LAYOUT_2D' }), 'pick');
  assert.equal(revisionMode(null), 'pick');
});

test('go back to the layout: homeowner, approved or older layout, at Products or Quotation', () => {
  const at = (status: string, project: string, role: CanCtx['role'] = 'homeowner') =>
    can('reopenLayout', ctx({ role, version: { status: status as never, version_type: 'LAYOUT_2D' }, project: { status: project as never } })).ok;
  assert.equal(at('APPROVED', 'PRODUCT_SELECTION'), true);
  assert.equal(at('SUPERSEDED', 'PRODUCT_SELECTION'), true);
  assert.equal(at('APPROVED', 'QUOTING'), true);
  assert.equal(at('SUPERSEDED', 'QUOTING'), true);
  assert.equal(at('APPROVED', 'IN_DESIGN'), false);
  assert.equal(at('APPROVED', 'COMPLETED'), false);
  assert.equal(at('SUBMITTED', 'IN_DESIGN'), false);
  assert.equal(at('APPROVED', 'PRODUCT_SELECTION', 'designer'), false);
  assert.equal(can('reopenLayout', ctx({ version: { status: 'APPROVED', version_type: 'RENDER_3D' }, project: { status: 'PRODUCT_SELECTION' } })).ok, false);
});

test('go back to the layout uses a major layout round: none left shows why, some left or unknown is allowed', () => {
  const reopen = (project: string, revisionsLeft: number | undefined, role: CanCtx['role'] = 'homeowner') =>
    can('reopenLayout', ctx({ role, version: { status: 'APPROVED', version_type: 'LAYOUT_2D' }, project: { status: project as never }, revisionsLeft }));
  for (const project of ['PRODUCT_SELECTION', 'QUOTING']) {
    const none = reopen(project, 0);
    assert.equal(none.ok, false, project);
    assert.equal(none.reason, 'No major layout revisions are left, so the layout can\'t be reopened.', project);
    assert.deepEqual(reopen(project, 2), { ok: true }, project);
    assert.deepEqual(reopen(project, undefined), { ok: true }, project);
  }
  // not the homeowner's action at all: hidden, no reason
  assert.deepEqual(reopen('PRODUCT_SELECTION', 0, 'designer'), { ok: false });
});

test('comments close on a layout once the project is past Layout', () => {
  const closed = ctx({ project: { status: 'PRODUCT_SELECTION' }, version: { status: 'SUPERSEDED', version_type: 'LAYOUT_2D' }, revisionsLeft: 0 });
  for (const a of ['comment', 'reply', 'respond'] as const) {
    assert.equal(can(a, closed).ok, false, a);
    assert.equal(can(a, ctx({})).ok, true, a);
  }
});

test('at Products only products change: no DXF upload for the Lead or a Member', () => {
  const products = { project: { status: 'PRODUCT_SELECTION' as const }, version: { status: 'SUBMITTED' as const, version_type: 'RENDER_3D' as const } };
  assert.equal(can('upload', ctx({ role: 'designer', projectRole: 'LEAD', ...products })).ok, false);
  assert.equal(can('uploadFirst', ctx({ role: 'designer', projectRole: 'LEAD', ...products })).ok, false);
  const member = { role: 'designer' as const, projectRole: 'MEMBER' as const, assignedRoomIds: ['r1'] };
  assert.equal(can('uploadRoomDxf', ctx({ ...member, ...products })).ok, false);
  assert.equal(can('saveRoomDraft', ctx({ ...member, ...products })).ok, true);
  assert.equal(can('uploadRoomDxf', ctx(member)).ok, true);
});

test('changes left out of the Lead\'s upload, grouped by room in the order listed; same name on two floors stays apart', () => {
  const c = (floor_id: string, room_id: string, room_name: string, block_name: string) =>
    ({ floor_id, room_id, room_name, block_name, op: 'MOVE' as const, reason: 'ROOM_ASSIGNED_TO_MEMBER' });
  const groups = ignoredByRoom([c('f1', 'r1', 'Bedroom', 'BED-0001'), c('f1', 'r2', 'Kitchen', 'TABLE-01'), c('f1', 'r1', 'Bedroom', 'LAMP-01'), c('f2', 'r9', 'Bedroom', 'SOFA-01')]);
  assert.deepEqual(groups.map((g) => [g.room_id, g.items.map((i) => i.block_name)]), [['r1', ['BED-0001', 'LAMP-01']], ['r2', ['TABLE-01']], ['r9', ['SOFA-01']]]);
  assert.deepEqual(ignoredByRoom([]), []);
});

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('a light model is scaled the same on all three axes, the largest that fits its frame', () => {
  // a 0.2 × 0.1 × 0.2 downlight in a 0.6 × 0.3 × 0.6 frame: width, height and depth all allow ×3
  const ceiling = fitLightModel({ x: -0.1, y: 0, z: -0.1 }, { x: 0.1, y: 0.1, z: 0.1 }, { w: 0.6, h: 0.3, d: 0.6 }, 'ceiling');
  near(ceiling.scale, 3);
  // a tall pendant in a wide flat frame: height decides, the footprint is not stretched
  const pendant = fitLightModel({ x: -0.1, y: 0, z: -0.1 }, { x: 0.1, y: 1, z: 0.1 }, { w: 0.6, h: 0.5, d: 0.6 }, 'ceiling');
  near(pendant.scale, 0.5);
});

test('a ceiling light hangs with its top at the ceiling; a wall light is centred on its mount height; both centred in x/z', () => {
  const min = { x: 1, y: 2, z: -1 }, max = { x: 3, y: 4, z: 1 };
  const frame = { w: 1, h: 0.5, d: 1 };
  const ceiling = fitLightModel(min, max, frame, 'ceiling');
  near(ceiling.scale, 0.25);
  near(ceiling.x, -0.5);
  near(ceiling.z, 0);
  near(max.y * ceiling.scale + ceiling.y, frame.h);
  const wall = fitLightModel(min, max, frame, 'wall');
  near(((min.y + max.y) / 2) * wall.scale + wall.y, 0);
});

test('a model with no size keeps scale 1; a flat model is scaled by its other sides', () => {
  assert.equal(fitLightModel({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { w: 1, h: 1, d: 1 }, 'wall').scale, 1);
  assert.equal(fitLightModel({ x: 0, y: 0, z: 0 }, { x: 0.5, y: 0, z: 0.25 }, { w: 1, h: 0.3, d: 1 }, 'ceiling').scale, 2);
});

test('a light with no height is as tall as it is narrow, 300 mm when no size is known', () => {
  assert.equal(lightHeightMm(600, 200), 200);
  assert.equal(lightHeightMm(450, null), 450);
  assert.equal(lightHeightMm(undefined, 0), 300);
});

test('use for all: items of the same category the viewer may change, each once', () => {
  const sofa = { id: 'c-sofa', code: 'SOFA', name: 'Sofa' }, lamp = { id: 'c-lamp', code: 'LAMP', name: 'Lamp' };
  const el = (id: string, room_id: string | null, category: typeof sofa | null) => ({ id, room_id, category });
  const items = [
    el('s1', 'r1', sofa), el('s2', 'r2', sofa), el('l1', 'r1', lamp), el('s3', null, sofa), el('x', 'r1', null), el('s1', 'r1', sofa),
  ];
  // a Member with room r1 only
  assert.deepEqual(sameCategoryIds(items, 'c-sofa', (room) => room === 'r1'), ['s1']);
  // the Lead, every room
  assert.deepEqual(sameCategoryIds(items, 'c-sofa', () => true), ['s1', 's2', 's3']);
  assert.deepEqual(sameCategoryIds(items, 'c-lamp', () => true), ['l1']);
  assert.deepEqual(sameCategoryIds(items, 'c-none', () => true), []);
  assert.deepEqual(sameCategoryIds(items, 'c-sofa', () => false), []);
});

const floorOf = (id: string, level: number, rooms: (string | null)[]) => ({ id, level, scene_json: { rooms: rooms.map((room_id) => ({ room_id })) } });

test('first own room: lowest floor first, drawing order, none without rooms', () => {
  const floors = [floorOf('f2', 2, ['r3', 'r4']), floorOf('f1', 1, [null, 'r1', 'r2'])];
  assert.deepEqual(firstOwnRoom(floors, ['r4', 'r2']), { floorId: 'f1', roomId: 'r2' });
  assert.deepEqual(firstOwnRoom(floors, ['r4']), { floorId: 'f2', roomId: 'r4' });
  assert.equal(firstOwnRoom(floors, []), null);
  assert.equal(firstOwnRoom(floors, ['gone']), null);
});

const pick = (id: string, chosen: boolean, room = 'a', category = true) =>
  ({ id, room, category: category ? { id: 'c', code: 'C', name: 'Chair' } : null, product: chosen ? ({ id: `p-${id}` } as never) : null });

test('next unchosen: wraps around, skips chosen, non-editable and category-less items', () => {
  const els = [pick('1', false), pick('2', true), pick('3', false, 'b'), pick('4', false), pick('5', false, 'a', false)];
  const mine = (e: { room: string }) => e.room === 'a';
  assert.equal(nextUnchosen(els, null, mine)?.id, '1');
  assert.equal(nextUnchosen(els, '1', mine)?.id, '4');
  assert.equal(nextUnchosen(els, '4', mine)?.id, '1');
  assert.equal(nextUnchosen(els, 'gone', mine)?.id, '1');
  assert.equal(nextUnchosen([pick('1', false)], '1', () => true), null);
  assert.equal(nextUnchosen([pick('1', true)], null, () => true), null);
});

test('selection progress counts only items the viewer may choose for', () => {
  const els = [pick('1', false), pick('2', true), pick('3', true, 'b'), pick('4', false, 'a', false)];
  assert.deepEqual(selectionProgress(els, (e) => e.room === 'a'), { done: 1, total: 2 });
  assert.deepEqual(selectionProgress([], () => true), { done: 0, total: 0 });
});

test('drop patch removes one item and keeps the object when there is nothing to drop', () => {
  const p = { a: { name: 'x' }, b: { name: 'y' } };
  assert.deepEqual(dropPatch(p, 'a'), { b: { name: 'y' } });
  assert.equal(dropPatch(p, 'z'), p);
});

test('step hint per role and stage', () => {
  const base = { isLead: false, projectStatus: 'IN_DESIGN', versionType: 'LAYOUT_2D' as const, versionStatus: 'SUBMITTED', awaiting: false };
  assert.equal(stepHint({ ...base, role: 'homeowner' }), 'ws.hint.ownerLayout');
  assert.equal(stepHint({ ...base, role: 'homeowner', projectStatus: 'PRODUCT_SELECTION', versionType: 'RENDER_3D', awaiting: true }), 'ws.hint.ownerWaiting');
  assert.equal(stepHint({ ...base, role: 'homeowner', projectStatus: 'PRODUCT_SELECTION', versionType: 'RENDER_3D' }), 'ws.hint.ownerProducts');
  assert.equal(stepHint({ ...base, role: 'designer', isLead: true }), 'ws.hint.leadLayout');
  assert.equal(stepHint({ ...base, role: 'designer', isLead: true, projectStatus: 'PRODUCT_SELECTION' }), 'ws.hint.leadProducts');
  assert.equal(stepHint({ ...base, role: 'designer' }), 'ws.hint.memberLayout');
  assert.equal(stepHint({ ...base, role: 'designer', projectStatus: 'PRODUCT_SELECTION' }), 'ws.hint.memberProducts');
  assert.equal(stepHint({ ...base, role: 'staff' }), 'ws.hint.viewOnly');
  assert.equal(stepHint({ ...base, role: 'admin', projectStatus: 'COMPLETED' }), 'ws.hint.viewOnly');
  assert.equal(stepHint({ ...base, role: 'designer', projectStatus: 'COMPLETED' }), null);
  assert.equal(stepHint({ ...base, role: 'homeowner', versionStatus: 'APPROVED' }), null);
});

const item = (over: Partial<DesignElement>): DesignElement => ({
  id: 'e', floor_id: 'f', room_id: null, dxf_handle: null, block_name: 'ARMCHAIR-0002', name: 'ARMCHAIR-0002', element_type: 'FURNITURE',
  category: { id: 'c', code: 'ARMCHAIR', name: 'Armchair' }, default_model_url: null, position: { x: 0, y: 0, rotation_deg: 0 },
  width_mm: 1, depth_mm: 1, height_mm: 1, overrides: null, choice: null, product: null, line_total: null, ...over,
});

test('homeowner never reads a block code', () => {
  assert.equal(elementName(item({}), 'homeowner'), 'Armchair');
  assert.equal(elementSubline(item({}), 'homeowner'), '');
  const chosen = item({ product: { name: 'Lounge chair', supplier_name: 'Hoa Phat' } as DesignElement['product'] });
  assert.equal(elementName(chosen, 'homeowner'), 'Lounge chair');
  assert.equal(elementSubline(chosen, 'homeowner'), 'Hoa Phat');
  assert.notEqual(elementName(item({ category: null }), 'homeowner'), 'ARMCHAIR-0002');
  // the designer keeps the block name and the category line
  assert.equal(elementName(item({}), 'designer'), 'ARMCHAIR-0002');
  assert.equal(elementSubline(item({}), 'designer'), 'Armchair');
});

test('rounds chip tone: neutral with two or more left, amber on the last, rose with none', () => {
  assert.equal(roundsTone(3), 'neutral');
  assert.equal(roundsTone(2), 'neutral');
  assert.equal(roundsTone(1), 'amber');
  assert.equal(roundsTone(0), 'rose');
});

test('ribbon: the homeowner gets view, navigate, layers, day/night, comment pins and Compare; no export', () => {
  assert.deepEqual(ribbonGroupsFor('homeowner'), { groups: ['view', 'navigate', 'display', 'review'], layers: true, compare: true });
  for (const role of ['designer', 'staff', 'admin'] as const) {
    assert.deepEqual(ribbonGroupsFor(role), { groups: ['view', 'navigate', 'display', 'review', 'export'], layers: true, compare: true });
  }
});

test('left rail: the homeowner gets Floors & rooms only (no tab strip)', () => {
  assert.deepEqual(leftTabsFor('homeowner', { isRender: true, aiTab: true }), [{ id: 'floors', enabled: true }, { id: 'quantities', enabled: true }]);
});

test('left rail: designers always get the same three tabs, the ones this step lacks greyed with a reason', () => {
  const ids = (r: ReturnType<typeof leftTabsFor>) => r.map((x) => x.id);
  const layout = leftTabsFor('designer', { isRender: false, aiTab: false });
  assert.deepEqual(ids(layout), ['floors', 'library', 'ai', 'quantities']);
  assert.deepEqual(layout.slice(1), [
    { id: 'library', enabled: false, reason: 'ws.libraryAtProducts' },
    { id: 'ai', enabled: false, reason: 'ws.aiOff' },
    { id: 'quantities', enabled: true },
  ]);
  assert.deepEqual(leftTabsFor('designer', { isRender: true, aiTab: true }), [
    { id: 'floors', enabled: true }, { id: 'library', enabled: true }, { id: 'ai', enabled: true }, { id: 'quantities', enabled: true },
  ]);
  // staff read the AI tab but never pick products
  assert.deepEqual(leftTabsFor('staff', { isRender: true, aiTab: true })[1], { id: 'library', enabled: false, reason: 'ws.libraryTeamOnly' });
});

test('the right panel opens on Comments for the homeowner and on Details for the design team', () => {
  assert.equal(defaultPanelTab('homeowner'), 'comments');
  assert.equal(defaultPanelTab('designer'), 'details');
  assert.equal(defaultPanelTab('staff'), 'details');
  assert.equal(defaultPanelTab('admin'), 'details');
});

test('a step hint is dismissed per project and per step', () => {
  assert.equal(hintStorageKey('p1', 'ws.hint.ownerLayout'), 'ws.hint.p1.ws.hint.ownerLayout');
  assert.notEqual(hintStorageKey('p1', 'ws.hint.ownerLayout'), hintStorageKey('p2', 'ws.hint.ownerLayout'));
  assert.notEqual(hintStorageKey('p1', 'ws.hint.ownerLayout'), hintStorageKey('p1', 'ws.hint.ownerProducts'));
});

test('discontinued product: counts as not chosen in progress and in "next unchosen"', () => {
  const gone = { ...pick('2', true), product: { id: 'p-2', unavailable: true } as never };
  const els = [pick('1', true), gone, pick('3', true)];
  assert.deepEqual(selectionProgress(els, () => true), { done: 2, total: 3 });
  assert.equal(nextUnchosen(els, null, () => true)?.id, '2');
});

test('isNotChosenItem / itemChoice: a discontinued product is Not chosen, with its own chip', () => {
  const el = (product: unknown, choice: DesignElement['choice'] = 'CHOSEN') =>
    ({ id: 'e', category: { id: 'c', code: 'C', name: 'Chair' }, product, choice }) as unknown as DesignElement;
  assert.equal(isNotChosenItem(el({ id: 'p' })), false);
  assert.equal(isNotChosenItem(el({ id: 'p', unavailable: true })), true);
  assert.equal(isNotChosenItem(el(null, 'NOT_CHOSEN')), true);
  assert.equal(isDiscontinuedItem(el({ id: 'p', unavailable: true })), true);
  assert.equal(itemChoice(el({ id: 'p', unavailable: true })), 'DISCONTINUED');
  assert.equal(itemChoice(el({ id: 'p' })), 'CHOSEN');
  assert.equal(itemChoice(el(null, 'NOT_CHOSEN')), 'NOT_CHOSEN');
  assert.equal(itemChoice({ ...el(null), category: null }), 'UNIDENTIFIED');
});

test('unavailableProducts reads 422 PRODUCTS_UNAVAILABLE; markDiscontinued flags those items only', () => {
  const err = { code: 'PRODUCTS_UNAVAILABLE', status: 422, details: { elements: [{ elementId: 'e2', productId: 'p2', productName: 'Sofa Oslo' }] } };
  assert.deepEqual(unavailableProducts(err), [{ elementId: 'e2', productId: 'p2', productName: 'Sofa Oslo' }]);
  assert.deepEqual(unavailableProducts({ code: 'PRODUCTS_NOT_CHOSEN', details: {} }), []);
  assert.deepEqual(unavailableProducts(null), []);
  assert.equal(errorText(err), 'Some products are no longer available: Sofa Oslo. Your designer will replace them.');

  const els = [{ id: 'e1', product: { id: 'p1' } }, { id: 'e2', product: { id: 'p2' } }, { id: 'e3', product: null }] as Pick<DesignElement, 'id' | 'product'>[];
  const marked = markDiscontinued(els, ['e2', 'e3']);
  assert.equal(marked[0], els[0]);
  assert.equal(marked[1].product?.unavailable, true);
  assert.equal(marked[2].product, null);
  assert.equal(markDiscontinued(els, []), els);
  assert.equal(markDiscontinued(els, ['gone']), els);
});

test('product options before the layout payment: PREVIOUS_MILESTONE_UNPAID is quiet, other errors are not', () => {
  assert.equal(isQuietOptionsError({ code: 'PREVIOUS_MILESTONE_UNPAID', status: 422 }), true);
  assert.equal(isQuietOptionsError({ code: 'PROJECT_NOT_FOUND', status: 404 }), false);
  assert.equal(isQuietOptionsError(null), false);
});

test('whole DXF download: Lead and Admin only; a Member uses the room file (403 USE_ROOM_FILE)', () => {
  assert.equal(can('download', ctx({ role: 'designer', projectRole: 'LEAD' })).ok, true);
  assert.equal(can('download', ctx({ role: 'admin' })).ok, true);
  assert.equal(can('download', ctx({ role: 'designer', projectRole: 'MEMBER', assignedRoomIds: ['r1'] })).ok, false);
  assert.equal(can('download', ctx({ role: 'homeowner' })).ok, false);
  assert.equal(errorText({ code: 'DOWNLOAD_FORBIDDEN', status: 403, details: { reason: 'USE_ROOM_FILE' } }), "Download your rooms' file instead");
});

// ---- reopen reason note (systemKind REOPEN_REASON) ----
const noteComment = (over: Partial<Comment> = {}): Comment => ({
  id: 'n1', design_version_id: 'v5', content: '  Bigger kitchen please  ', created_at: '2026-12-01T10:00:00Z',
  author: { id: 'h1', name: 'Homeowner', role: 'homeowner' }, version_label: 'v5', kind: 'GENERAL', status: 'RESOLVED',
  floor_id: null, room_id: null, pin_position: null, element: null, current_element: null, addressed_in_version_id: null,
  proposed_product: null, system_kind: 'REOPEN_REASON', replies: [], ...over,
});

test('isSystemNote: REOPEN_REASON, CHANGE_REQUEST and OVER_BUDGET_REASON; null or a missing field (older backend) is an ordinary comment', () => {
  assert.equal(isSystemNote(noteComment()), true);
  assert.equal(isSystemNote(noteComment({ system_kind: 'OVER_BUDGET_REASON' })), true);
  assert.equal(isSystemNote(noteComment({ system_kind: null })), false);
  assert.equal(isSystemNote({}), false);
});

test('statusMatches: a reopen note never counts as open, and shows under All', () => {
  // even an OPEN note (written before the backend made it RESOLVED) stays out of the Open filter
  for (const status of ['OPEN', 'RESOLVED'] as const) {
    assert.equal(statusMatches(noteComment({ status }), 'UNRESOLVED'), false);
    assert.equal(statusMatches(noteComment({ status }), 'ALL'), true);
  }
  assert.equal(statusMatches(noteComment({ status: 'OPEN', system_kind: null }), 'UNRESOLVED'), true);
});

test('waitingForMe: a reopen note never waits on anyone', () => {
  const open = noteComment({ status: 'OPEN' });
  assert.equal(waitingForMe(open, 'designer'), false);
  assert.equal(waitingForMe(noteComment({ status: 'ADDRESSED' }), 'homeowner'), false);
  // the same comment without the system kind does wait on the designer
  assert.equal(waitingForMe({ ...open, system_kind: null }, 'designer'), true);
});

test('reopenNotes: notes of this version only, labelled with the version it was copied from', () => {
  const threads = [
    { root: noteComment() },
    { root: noteComment({ id: 'n0', design_version_id: 'v4' }) },
    { root: noteComment({ id: 'c1', system_kind: null }) },
  ];
  const labels = { v4: 'Layout v4', v5: 'Layout v5' };
  assert.deepEqual(reopenNotes(threads, { id: 'v5', parent_version_id: 'v4' }, labels),
    [{ id: 'n1', text: 'Homeowner went back to Layout v4: “Bigger kitchen please”' }]);
  assert.deepEqual(reopenNotes(threads, { id: 'v5', parent_version_id: null }, labels).map((n) => n.text),
    ['Homeowner went back to an earlier layout: “Bigger kitchen please”']);
  assert.deepEqual(reopenNotes(threads, { id: 'v6', parent_version_id: 'v5' }, labels), []);
  // the Lead's over-budget note reads as the designer's note, with the backend text as is
  const over = [{ root: noteComment({ id: 'o1', system_kind: 'OVER_BUDGET_REASON', content: 'Vượt 5%. Lý do: sofa da' }) }];
  assert.deepEqual(reopenNotes(over, { id: 'v5', parent_version_id: 'v4' }, labels).map((n) => n.text),
    ['Over the budget limit, designer’s note: Vượt 5%. Lý do: sofa da']);
});

test('isSystemNote / reopenNotes: a CHANGE_REQUEST note shows why the homeowner asked for changes', () => {
  const note = noteComment({ id: 'n2', system_kind: 'CHANGE_REQUEST', content: ' Swap the sofa ' });
  assert.equal(isSystemNote(note), true);
  assert.deepEqual(reopenNotes([{ root: note }], { id: 'v5', parent_version_id: 'v4' }, {}),
    [{ id: 'n2', text: 'Homeowner asked for changes: “Swap the sofa”' }]);
});

test('reopenDone toast tells the homeowner what to do next', () => {
  assert.equal(t('workspace.reopenDone'), "The layout is open again. Approve it when you're happy, or leave a comment for changes.");
});

test('budgetTone and projectedBudget: green / amber / red, and what saving the unsaved change would add', () => {
  assert.equal(budgetTone('WITHIN'), 'green');
  assert.equal(budgetTone('NEAR'), 'amber');
  assert.equal(budgetTone('OVER'), 'red');
  const budget = { chosenTotal: '48000000.00', designFee: '10000000.00', limit: '60000000.00' };
  assert.equal(projectedBudget(budget, null), null);
  assert.equal(projectedBudget(budget, '0.00'), null);
  assert.deepEqual(projectedBudget(budget, '5000000.00'), { total: 63000000, over: true, blocked: false, usedPercent: 105 });
  assert.deepEqual(projectedBudget(budget, '-8000000.00'), { total: 50000000, over: false, blocked: false, usedPercent: 83.3 });
  // exactly 30% over still saves with a reason; past it the backend refuses (OVER_BUDGET_LIMIT)
  assert.equal(projectedBudget(budget, '20000000.00')?.blocked, false);
  assert.equal(projectedBudget(budget, '20100000.00')?.blocked, true);
  assert.equal(projectedBudget({ chosenTotal: '0.00', designFee: '10000.00', limit: '3299970.30' }, '52600000.00')?.blocked, true);
});
