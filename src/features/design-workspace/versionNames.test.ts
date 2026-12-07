import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parentLayoutId, versionDisplayLabel, versionMenu, versionNames } from './logic.ts';
import type { VersionRef } from './logic.ts';

let clock = 0;
/** Made in call order: created_at follows it. */
const v = (id: string, type: VersionRef['version_type'], label: string, no: number, parent: string | null = null): VersionRef => ({
  id, version_type: type, label, version_no: no, parent_version_id: parent, created_at: new Date(Date.UTC(2026, 0, 1, 0, clock++)).toISOString(),
});
const full = (all: VersionRef[]) => Object.fromEntries([...versionNames(all)].map(([id, n]) => [id, n.full]));

// The project from the bug report: layouts and products numbered on their own, both with a "v1.1".
clock = 0;
const L1 = v('L1', 'LAYOUT_2D', 'v1', 1);
const L11 = v('L11', 'LAYOUT_2D', 'v1.1', 2, 'L1'); // "đổi layout phòng khách"
const L2 = v('L2', 'LAYOUT_2D', 'v2', 3, 'L11');
const L21 = v('L21', 'LAYOUT_2D', 'v2.1', 4, 'L2');
const R1 = v('R1', 'RENDER_3D', 'v1', 1, 'L21'); // "Chọn sản phẩm từ mặt bằng v2.1": made by the system when v2.1 was approved
const R11 = v('R11', 'RENDER_3D', 'v1.1', 2, 'R1'); // a Lead save on top of it
const L3 = v('L3', 'LAYOUT_2D', 'v3', 5, 'L21'); // layout reopened
const R12 = v('R12', 'RENDER_3D', 'v1.2', 3, 'L3');
const L4 = v('L4', 'LAYOUT_2D', 'v4', 6, 'L3');
const R13 = v('R13', 'RENDER_3D', 'v1.3', 4, 'L4');
const L41 = v('L41', 'LAYOUT_2D', 'v4.1', 7, 'L4');
const R14 = v('R14', 'RENDER_3D', 'v1.4', 5, 'L41');
const L5 = v('L5', 'LAYOUT_2D', 'v5', 8, 'L41');
const project = [L1, L11, L2, L21, R1, R11, L3, R12, L4, R13, L41, R14, L5];

test('the two "v1.1" get different names: a layout and a 3D of layout v2.1', () => {
  const names = full(project);
  assert.equal(names.L11, 'Layout v1.1');
  assert.equal(names.R11, '3D v2.1-b');
  assert.notEqual(names.L11, names.R11);
});

test('every name of the reported list, layouts keep their number', () => {
  assert.deepEqual(full(project), {
    L1: 'Layout v1', L11: 'Layout v1.1', L2: 'Layout v2', L21: 'Layout v2.1', L3: 'Layout v3', L4: 'Layout v4', L41: 'Layout v4.1', L5: 'Layout v5',
    R1: '3D v2.1-a', R11: '3D v2.1-b', R12: '3D v3-a', R13: '3D v4-a', R14: '3D v4.1-a',
  });
  // all different
  assert.equal(new Set(Object.values(full(project))).size, project.length);
});

test('several 3D versions of one layout take letters in the order they were made, whatever the list order', () => {
  clock = 100;
  const L = v('L', 'LAYOUT_2D', 'v2', 1);
  const a = v('a', 'RENDER_3D', 'v1', 1, 'L');
  const b = v('b', 'RENDER_3D', 'v1.1', 2, 'a');
  const c = v('c', 'RENDER_3D', 'v1.2', 3, 'b');
  const names = versionNames([c, L, b, a]);
  assert.deepEqual([names.get('a')!.short, names.get('b')!.short, names.get('c')!.short], ['v2-a', 'v2-b', 'v2-c']);
  assert.equal(names.get('c')!.full, '3D v2-c');
  assert.equal(names.get('c')!.layoutId, 'L');
  assert.equal(names.get('L')!.kind, '2d');
  assert.equal(names.get('c')!.kind, '3d');
});

test('a 3D whose layout is not in the list is "3D #n", n = its place among the 3D versions', () => {
  clock = 200;
  const a = v('a', 'RENDER_3D', 'v1', 1, 'gone');
  const b = v('b', 'RENDER_3D', 'v1.1', 2, null);
  const L = v('L', 'LAYOUT_2D', 'v1', 1);
  const c = v('c', 'RENDER_3D', 'v1.2', 3, 'L');
  const names = full([a, b, L, c]);
  assert.equal(names.a, '3D #1');
  assert.equal(names.b, '3D #2');
  assert.equal(names.c, '3D v1-a');
  assert.equal(versionDisplayLabel(b, [a, b, L, c]), '3D #2');
});

test('a parent loop never hangs: no layout found', () => {
  const x = { ...R1, id: 'x', parent_version_id: 'y' };
  const y = { ...R1, id: 'y', parent_version_id: 'x' };
  assert.equal(parentLayoutId(x, new Map([[x.id, x], [y.id, y]])), null);
});

test('menu: newest pinned as Current, groups per layout newest first with their 3D under them', () => {
  const { current, groups } = versionMenu(project);
  assert.equal(current?.id, 'L5');
  // L5 is pinned and has no 3D: not repeated below
  assert.deepEqual(groups.map((g) => g.layout?.id), ['L41', 'L4', 'L3', 'L21', 'L2', 'L11', 'L1']);
  assert.deepEqual(groups.find((g) => g.layout?.id === 'L21')!.renders.map((r) => r.id), ['R11', 'R1']);
  assert.deepEqual(groups.find((g) => g.layout?.id === 'L41')!.renders.map((r) => r.id), ['R14']);
});

test('menu: a pinned 3D is left out of its group; unknown-layout 3D come last without a header', () => {
  const orphan = { ...R1, id: 'O', parent_version_id: 'gone', created_at: '2025-01-01T00:00:00.000Z' };
  const latest = { ...R14, id: 'R15', parent_version_id: 'R14', version_no: 6, created_at: '2027-01-01T00:00:00.000Z' };
  const { current, groups } = versionMenu([...project, orphan, latest]);
  assert.equal(current?.id, 'R15');
  assert.deepEqual(groups.find((g) => g.layout?.id === 'L41')!.renders.map((r) => r.id), ['R14']);
  assert.equal(groups.at(-1)!.layout, null);
  assert.deepEqual(groups.at(-1)!.renders.map((r) => r.id), ['O']);
  assert.ok(groups.some((g) => g.layout?.id === 'L5'), 'L5 is no longer pinned, so it is listed');
});
