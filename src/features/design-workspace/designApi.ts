import { apiRequest, apiUpload, downloadFile, getCurrentUser } from '@/services/authService';
import { projectApi } from '@/features/projects/projectApi';
import { lightHeightMm, uploadFloorRefs } from './logic';
import { editsBody, roomDraftBody, uploadListFields } from './payloads';
import type { SaveEditsInput } from './payloads';
import type {
  Comment, CommentReply, ComparedElement, DesignElement, DesignVersion, DraftProduct, DraftLastUpload, DraftLayoutChange, LayoutMerge, ElementRef, Opening, Product, ProductOption,
  Project, RevisionLimit, Role, RoomDraft, RoomDraftInput, RoomDraftUploadResult, SceneJson, UploadIgnoredChange, UploadInput, VersionComparison, VersionFloor, VersionQuantities, VersionSummary, VersionType, Viewer,
} from './types';

export interface DesignApi {
  getViewer(): Viewer;
  getProject(projectId: string): Promise<Project>;
  listVersions(projectId: string, versionType: VersionType): Promise<{ items: VersionSummary[]; revisionLimit: RevisionLimit }>;
  getVersion(versionId: string): Promise<DesignVersion>;
  /**
   * ignored_changes: changes inside rooms assigned to Members, left out of the version (their drafts stay as they are).
   * merged_draft_ids: Member drafts (input.room_draft_ids) merged into the version and removed; layout_merge.skipped:
   * their changes that could not be laid on the file. layout_merge is null when no draft was sent.
   */
  uploadDxf(projectId: string, input: UploadInput): Promise<DesignVersion & { ignored_changes: UploadIgnoredChange[]; merged_draft_ids: string[]; layout_merge: LayoutMerge | null }>;
  listComments(versionId: string): Promise<Comment[]>;
  /** proposed_product_id: homeowner only, on an item comment at Products (else 422 INVALID_PROPOSED_PRODUCT). */
  createComment(versionId: string, input: { content: string; floor_id: string | null; design_element_id: string | null; pin_position: { x: number; y: number } | null; proposed_product_id?: string | null }): Promise<void>;
  replyComment(versionId: string, parentId: string, content: string): Promise<void>;
  /** viewVersionId: the version on screen, so the backend answers with the thread as seen from it. */
  acceptComment(commentId: string, viewVersionId: string): Promise<void>;
  reopenComment(commentId: string, reply: string, viewVersionId: string): Promise<void>;
  requestChanges(versionId: string, content: string): Promise<void>;
  /** Duyệt layout hoặc sản phẩm (theo loại version). Trả bản đã duyệt. */
  approve(versionId: string): Promise<VersionSummary>;
  /** Homeowner at Products goes back to this layout: a new LAYOUT_2D, the project back IN_DESIGN, every 3D version SUPERSEDED. */
  reopenLayout(versionId: string, reason: string): Promise<VersionSummary>;
  listProductOptions(elementId: string): Promise<ProductOption[]>;
  /** choose_all_remaining: món chưa chọn giữ model hiện tại (sản phẩm có block_code trùng tên block). */
  saveEdits(versionId: string, input: SaveEditsInput): Promise<DesignVersion & { skipped_room_ids: string[]; layout_merge: LayoutMerge | null }>;
  /** Lead: every draft of the version. Member: their own. */
  listRoomDrafts(versionId: string): Promise<RoomDraft[]>;
  /** Replaces the whole draft of the room and puts it back to DRAFT. */
  saveRoomDraft(versionId: string, roomId: string, input: RoomDraftInput): Promise<void>;
  markRoomDraftReady(versionId: string, roomId: string): Promise<void>;
  /** Draft owner or Lead throws away the room's draft (product swaps and DXF moves). 204. */
  deleteRoomDraft(versionId: string, roomId: string): Promise<void>;
  /** Member: the edited DXF of their rooms goes into the room drafts. No version is made. floorId is required on a multi-floor version. */
  uploadRoomDrafts(versionId: string, file: File, floorId: string | null, onProgress?: (fraction: number) => void): Promise<RoomDraftUploadResult>;
  /**
   * Member: DXF of one floor with only the items of their assigned rooms (walls and doors whole); edit it and upload it
   * back. GET /design-versions/:id/room-file?floorId=.
   */
  downloadRoomFile(versionId: string, floorId: string, fileName?: string): Promise<void>;
  /** Path of the DXF the Member last uploaded into the room's draft (for downloadFile). */
  roomDraftFilePath(versionId: string, roomId: string): string;
  /** Designer: comment needed no drawing change (e.g. a question). */
  addressComment(commentId: string, addressedInVersionId: string, viewVersionId: string): Promise<void>;
  compare(versionId: string, withId: string, floorId?: string): Promise<VersionComparison>;
  /** Quantities and cost estimate of a Layout / Products version (anyone who can see the version). */
  quantities(versionId: string): Promise<VersionQuantities>;
  /** The same table as a CSV file (opens in Excel). */
  downloadQuantities(versionId: string, fileName: string): Promise<void>;
  /** Đường dẫn model 3D của món theo sản phẩm (route theo dự án, mọi vai). */
  elementModelPath(elementId: string, productId: string): string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = any;

const ROLE: Record<string, Role> = { CUSTOMER: 'homeowner', DESIGNER: 'designer', STAFF: 'staff', ADMIN: 'admin' };
const author = (a: Raw) => ({ id: a.id, name: a.fullName, role: ROLE[a.role] ?? 'staff' });
const floorRef = (f: Raw) => ({ id: f.id, level: f.level, name: f.name, floor_height_mm: f.floorHeightMm });

const scene = (s: Raw): SceneJson => ({
  unit_scale: s.unitScale, wall_height: s.wallHeight, wall_thickness: s.wallThickness,
  walls: s.walls ?? [], wall_segments: s.wallSegments ?? [], warnings: s.warnings ?? [],
  rooms: (s.rooms ?? []).map((r: Raw) => ({
    name: r.name, area: r.area, label: r.label, room_id: r.roomId ?? null, has_name: r.hasName ?? true,
    boundary: r.boundary?.length >= 3 ? r.boundary : null, room_type: r.roomType ?? r.room_type ?? null,
  })),
  railings: (s.railings ?? []).filter((r: Raw) => r?.points?.length >= 2).map((r: Raw) => ({ points: r.points, closed: !!r.closed })),
  railing_height: s.railingHeight ?? 1.1,
  slabs: (s.slabs ?? []).filter((p: Raw) => p?.length >= 3),
  stairs: (s.stairs ?? []).filter((p: Raw) => p?.length >= 3),
  sunken: (s.sunken ?? []).filter((p: Raw) => p?.outline?.length >= 3 && p.depth > 0).map((p: Raw) => ({ outline: p.outline, depth: p.depth })),
  openings: (s.openings ?? []).map((o: Raw): Opening => ({
    handle: o.handle, code: o.blockName, type: o.type === 'DOOR' ? 'door' : 'window', x: o.x, y: o.y,
    rotation: o.rotation, width: o.width, wall_kind: o.wallKind, wall_index: o.wallIndex,
  })),
});

const product = (p: Raw, id: string): Product => ({
  id, name: p.name, sku: p.sku, block_code: p.blockCode, supplier_name: p.supplier?.companyName ?? '',
  unit_price: p.unitPriceSnapshot ?? p.price, thumbnail_url: p.thumbnailUrl, model_3d_url: p.model3dUrl,
  width_mm: p.widthMm, depth_mm: p.depthMm, height_mm: p.heightMm, specifications: p.specifications,
  // selection.available = false: the product is INACTIVE or its supplier is not active (Discontinued chip)
  ...(p.available === false ? { unavailable: true } : {}),
});

const element = (e: Raw): DesignElement => ({
  id: e.id, floor_id: e.floorId, room_id: e.roomId ?? null, dxf_handle: e.dxfHandle, block_name: e.blockName, name: e.name, element_type: e.elementType,
  category: e.category, default_model_url: e.defaultModelUrl, position: e.position,
  // a light with no height would be 800 mm tall: its selection box towered over it
  width_mm: e.widthMm ?? 500, depth_mm: e.depthMm ?? 500, height_mm: e.heightMm ?? (e.elementType === 'LIGHTING' ? lightHeightMm(e.widthMm, e.depthMm) : 800),
  overrides: e.overrides, choice: e.choice,
  product: e.selection ? product(e.selection, e.selection.productId) : null,
  line_total: e.selection?.lineTotal ?? null,
});

const summary = (v: Raw): VersionSummary => ({
  id: v.id, project_id: v.projectId, version_no: v.versionNo, version_type: v.versionType, label: v.label,
  revision_type: v.revisionType, source_type: v.sourceType, status: v.status, title: v.title, description: v.description,
  parent_version_id: v.parentVersionId, created_at: v.createdAt, created_by_name: v.createdBy?.fullName ?? '',
  floors: (v.floors ?? []).map(floorRef),
  awaiting_designer: v.awaitingDesigner ?? false,
});

const detail = (v: Raw): DesignVersion => ({
  ...summary(v),
  floors: (v.floors ?? []).map((f: Raw): VersionFloor => ({ ...floorRef(f), scene_json: scene(f.scene), file_url: f.fileUrl })),
  // món không có vị trí trong DXF thì không vẽ được
  elements: (v.elements ?? []).filter((e: Raw) => e.position).map(element),
  unchosen_count: v.unchosenCount, provisional_total: v.provisionalTotal,
});

const ref = (r: Raw): ElementRef | null => r && { id: r.id, floor_id: r.floorId, dxf_handle: r.dxfHandle, block_name: r.blockName, name: r.name };
const proposed = (p: Raw) => p && {
  id: p.id, name: p.name, price: p.price, supplier_name: p.supplier?.companyName ?? '', thumbnail_url: p.thumbnailUrl ?? null, available: p.available ?? true,
};
const reply = (r: Raw): CommentReply => ({ id: r.id, design_version_id: r.designVersionId, content: r.content, author: author(r.author), created_at: r.createdAt });
const comment = (c: Raw): Comment => ({
  ...reply(c), version_label: c.versionLabel, kind: c.kind, status: c.status, floor_id: c.floorId, room_id: c.roomId ?? null, pin_position: c.pinPosition,
  element: ref(c.element), current_element: ref(c.currentElement), addressed_in_version_id: c.addressedInVersionId,
  proposed_product: proposed(c.proposedProduct) ?? null,
  system_kind: c.systemKind === 'REOPEN_REASON' || c.systemKind === 'CHANGE_REQUEST' || c.systemKind === 'OVER_BUDGET_REASON' ? c.systemKind : null,
  replies: (c.replies ?? []).map(reply),
});
const compared = (e: Raw): ComparedElement => ({ id: e.id, floor_id: e.floorId, dxf_handle: e.dxfHandle, name: e.name });
const change = (c: Raw) => ({ from: compared(c.from), to: compared(c.to) });

const draftProduct = (p: Raw): DraftProduct | null => (p ? { id: p.id, name: p.name, price: p.price ?? null, thumbnail_url: p.thumbnailUrl ?? null, available: p.available ?? true } : null);
const layoutChange = (c: Raw): DraftLayoutChange => ({
  op: c.op, floor_id: c.floorId, handle: c.handle ?? null, block_name: c.blockName, layer: c.layer ?? '',
  insert: c.insert, rotation: c.rotation ?? 0, scale: c.scale ?? { x: 1, y: 1 }, at: c.at,
});
const accepted = (a: Raw) => ({ op: a.op, handle: a.handle ?? null, block_name: a.blockName, room_id: a.roomId, room_name: a.roomName });
const ignored = (i: Raw) => ({ handle: i.handle ?? null, block_name: i.blockName ?? null, room_name: i.roomName ?? null, reason: i.reason });
const ignoredChange = (c: Raw): UploadIgnoredChange => ({
  floor_id: c.floorId, room_id: c.roomId, room_name: c.roomName ?? '', block_name: c.blockName ?? '', op: c.op, reason: c.reason ?? '',
});
/** Drafts' layout changes laid on the file, by Merge & save or by the Lead's upload: null when no draft was merged. */
const layoutMerge = (lm: Raw | null | undefined): LayoutMerge | null => (lm ? {
  skipped: (lm.skipped ?? []).map((x: Raw) => ({ draft_id: x.draftId, op: x.op, handle: x.handle ?? null, block_name: x.blockName, reason: x.reason })),
} : null);
const lastUpload = (u: Raw): DraftLastUpload => ({
  uploaded_at: u.uploadedAt, file_name: u.fileName, accepted: (u.accepted ?? []).map(accepted), ignored: (u.ignored ?? []).map(ignored),
});
const roomDraft = (d: Raw): RoomDraft => ({
  id: d.id, room_id: d.roomId, room_name: d.roomName, designer_id: d.designerId, designer_name: d.designerName, status: d.status,
  selections: (d.selections ?? []).map((s: Raw) => ({ element_id: s.elementId, product_id: s.productId, product: draftProduct(s.product) })),
  overrides: (d.overrides ?? []).map((o: Raw) => ({ element_id: o.elementId, overrides: o.overrides })),
  addressed_comment_ids: d.addressedCommentIds ?? [],
  dropped_changes: (d.droppedChanges ?? []).map((x: Raw) => ({ element_id: x.elementId, floor_id: x.floorId, dxf_handle: x.dxfHandle, product: draftProduct(x.product) })),
  layout_changes: (d.layoutChanges ?? []).map(layoutChange),
  last_upload: d.lastUpload ? lastUpload(d.lastUpload) : null,
  has_source_file: !!d.hasSourceFile,
});

const post = (body: unknown, method = 'POST'): RequestInit => ({ method, body: JSON.stringify(body) });
const qs = (q: Record<string, string | undefined>) => {
  const p = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]));
  return p.toString() ? `?${p}` : '';
};

export const designApi: DesignApi = {
  getViewer() {
    const u = getCurrentUser();
    return { id: u?.id ?? '', role: (u?.role === 'supplier' ? 'staff' : u?.role ?? 'homeowner') as Role, email: u?.email ?? '', name: u?.name ?? '' };
  },
  getProject: (id) => projectApi.get(id),
  async listVersions(projectId, versionType) {
    const r = await apiRequest<Raw>(`/projects/${projectId}/design-versions${qs({ versionType })}`);
    return { items: r.items.map(summary), revisionLimit: r.revisionLimit };
  },
  getVersion: async (id) => detail(await apiRequest<Raw>(`/design-versions/${id}`)),
  async uploadDxf(projectId, input) {
    const form = new FormData();
    form.append('title', input.title);
    if (input.revision_type) form.append('revisionType', input.revision_type);
    form.append('wallHeight', String(input.wall_height_m));
    form.append('floors', JSON.stringify(uploadFloorRefs(input.files.map((f) => ({ ...f, key: f.name })))));
    for (const [name, value] of uploadListFields(input)) form.append(name, value);
    for (const f of input.files) form.append('files', f.file, f.file.name);
    const v = await apiRequest<Raw>(`/projects/${projectId}/design-versions`, { method: 'POST', body: form });
    return {
      ...detail(v), ignored_changes: (v.ignoredChanges ?? []).map(ignoredChange),
      merged_draft_ids: v.mergedDraftIds ?? [], layout_merge: layoutMerge(v.layoutMerge),
    };
  },
  listComments: async (versionId) => (await apiRequest<Raw>(`/design-versions/${versionId}/comments`)).items.map(comment),
  async createComment(versionId, c) {
    await apiRequest(`/design-versions/${versionId}/comments`, post({
      content: c.content,
      ...(c.design_element_id ? { designElementId: c.design_element_id } : {}),
      ...(c.floor_id ? { floorId: c.floor_id } : {}),
      ...(c.pin_position && !c.design_element_id ? { pinPosition: c.pin_position } : {}),
      ...(c.proposed_product_id && c.design_element_id ? { proposedProductId: c.proposed_product_id } : {}),
    }));
  },
  async replyComment(versionId, parentId, content) {
    await apiRequest(`/design-versions/${versionId}/comments`, post({ content, parentCommentId: parentId }));
  },
  async acceptComment(id, viewVersionId) { await apiRequest(`/comments/${id}/status${qs({ viewVersionId })}`, post({ action: 'ACCEPT' }, 'PATCH')); },
  async reopenComment(id, text, viewVersionId) { await apiRequest(`/comments/${id}/status${qs({ viewVersionId })}`, post({ action: 'REOPEN', reply: text }, 'PATCH')); },
  async requestChanges(id, content) { await apiRequest(`/design-versions/${id}/revision-requests`, post({ content })); },
  approve: async (id) => summary(await apiRequest<Raw>(`/design-versions/${id}/approval`, { method: 'POST' })),
  reopenLayout: async (id, reason) => summary(await apiRequest<Raw>(`/design-versions/${id}/layout-reopening`, post({ reason }))),
  async listProductOptions(elementId) {
    const r = await apiRequest<Raw>(`/design-elements/${elementId}/product-options?limit=100`);
    return r.items.map((o: Raw): ProductOption => ({ ...product(o, o.id), fit: o.fit, current: o.current }));
  },
  async addressComment(id, addressedInVersionId, viewVersionId) { await apiRequest(`/comments/${id}/status${qs({ viewVersionId })}`, post({ action: 'ADDRESS', addressedInVersionId }, 'PATCH')); },
  async saveEdits(id, input) {
    const saved = await apiRequest<Raw>(`/design-versions/${id}/edits`, post(editsBody(input)));
    return { ...detail(saved), skipped_room_ids: saved.skippedRoomIds ?? [], layout_merge: layoutMerge(saved.layoutMerge) };
  },
  listRoomDrafts: async (id) => (await apiRequest<Raw>(`/design-versions/${id}/room-drafts`)).items.map(roomDraft),
  async saveRoomDraft(id, roomId, input) {
    await apiRequest(`/design-versions/${id}/room-drafts/${roomId}`, post(roomDraftBody(input), 'PUT'));
  },
  async markRoomDraftReady(id, roomId) { await apiRequest(`/design-versions/${id}/room-drafts/${roomId}`, post({ status: 'READY' }, 'PATCH')); },
  async deleteRoomDraft(id, roomId) { await apiRequest(`/design-versions/${id}/room-drafts/${roomId}`, { method: 'DELETE' }); },
  async uploadRoomDrafts(id, file, floorId, onProgress) {
    const form = new FormData();
    form.append('file', file, file.name);
    if (floorId) form.append('floorId', floorId);
    const r = await apiUpload<Raw>(`/design-versions/${id}/room-drafts/uploads`, form, onProgress);
    return {
      accepted: (r.accepted ?? []).map(accepted), ignored: (r.ignored ?? []).map(ignored),
      drafts: (r.drafts ?? []).map((d: Raw) => ({ room_id: d.roomId, room_name: d.roomName, change_count: d.changeCount, status: d.status })),
    };
  },
  downloadRoomFile: (id, floorId, fileName = 'rooms.dxf') =>
    downloadFile(`/design-versions/${encodeURIComponent(id)}/room-file${qs({ floorId })}`, fileName, { preferFallbackName: true }),
  roomDraftFilePath: (id, roomId) => `/design-versions/${id}/room-drafts/${roomId}/upload-file`,
  quantities: (id) => apiRequest<VersionQuantities>(`/design-versions/${id}/quantities`),
  downloadQuantities: (id, fileName) => downloadFile(`/design-versions/${id}/quantities?format=csv`, fileName),
  async compare(id, withId, floorId) {
    const r = await apiRequest<Raw>(`/design-versions/${id}/comparison${qs({ with: withId, floorId })}`);
    return {
      from: r.from, to: r.to, added: r.added.map(compared), removed: r.removed.map(compared),
      moved: r.moved.map((m: Raw) => ({ ...change(m), distance: m.distance, rotation_deg: m.rotationDeg })),
      replaced: r.replaced.map(change), overrides_changed: r.overridesChanged.map(change),
      walls_changed: r.wallsChanged, openings_changed: r.openingsChanged, totals: r.totals,
    };
  },
  elementModelPath: (elementId, productId) => `/design-elements/${elementId}/model-3d${qs({ productId })}`,
};
