import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approveBlockers, can, fitLightModel, ignoredByRoom, latestVersion, lightHeightMm, newUploadRow, pickCompareTarget, revisionMode, uploadFloorRefs, uploadFloors, uploadRowErrors, versionLabel } from './logic.ts';
import type { CanCtx, UploadRow } from './logic.ts';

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
  assert.equal(revisionMode(products, true), 'first');
  assert.equal(revisionMode(products, false), 'first');
  assert.equal(revisionMode(reopened, true), 'layoutMajor');
  assert.equal(revisionMode(reopened, false), 'pick');
  assert.equal(revisionMode({ awaiting_designer: false, version_type: 'RENDER_3D' }, false), 'pick');
  assert.equal(revisionMode(null, false), 'pick');
});

test('go back to the layout: homeowner, approved or older layout, only at Products', () => {
  const at = (status: string, project: string, role: CanCtx['role'] = 'homeowner') =>
    can('reopenLayout', ctx({ role, version: { status: status as never, version_type: 'LAYOUT_2D' }, project: { status: project as never } })).ok;
  assert.equal(at('APPROVED', 'PRODUCT_SELECTION'), true);
  assert.equal(at('SUPERSEDED', 'PRODUCT_SELECTION'), true);
  assert.equal(at('APPROVED', 'QUOTING'), false);
  assert.equal(at('SUBMITTED', 'IN_DESIGN'), false);
  assert.equal(at('APPROVED', 'PRODUCT_SELECTION', 'designer'), false);
  assert.equal(can('reopenLayout', ctx({ version: { status: 'APPROVED', version_type: 'RENDER_3D' }, project: { status: 'PRODUCT_SELECTION' } })).ok, false);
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
