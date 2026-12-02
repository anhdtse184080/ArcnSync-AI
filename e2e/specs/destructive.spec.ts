import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { apiGet, apiPatch, apiPost, injectSession, loginApi, type LoginResult } from '../support/api.js';
import { DesignPage } from '../pages/design.page.js';

const PROJECT_ID = '09fbcc50-e81a-420e-b633-e27522375458';
const LAYOUT_VERSION_ID = '06453a27-0717-4de7-a877-5b4660d165a4';

interface ProjectState { id: string; status: string; }
interface VersionSummary {
  id: string;
  versionType: string;
  versionNo: number;
  status: string;
  awaitingDesigner: boolean;
}
interface VersionDetail extends VersionSummary {
  elements: Array<{
    id: string;
    blockName: string;
    selection: { productId: string; name: string } | null;
  }>;
}
interface ProductOption { id: string; name: string; fit?: string; }
interface QuotationSummary {
  id: string;
  status: string;
  revisionNo: number;
  totalAmount: string;
}
interface QuotationDetail extends QuotationSummary {
  items: Array<{ id: string; productName: string; lineTotal: string }>;
}
interface ProjectContract { milestones: Array<{ stageType: string; status: string }> }
interface ApiResult<T> { status: number; body: T | null; raw: string; }

interface VersionListResponse { items: VersionSummary[]; }

async function readJsonResponse<T>(response: Response): Promise<ApiResult<T>> {
  const raw = await response.text();
  let payload: T | null = null;
  try { payload = raw ? JSON.parse(raw) as T : null; } catch { /* retain raw response for diagnostic assertions */ }
  return { status: response.status, body: payload, raw };
}

async function loginSeedCustomer(): Promise<LoginResult> {
  const email = process.env.DESIGN_CUSTOMER_EMAIL?.trim();
  const password = process.env.DESIGN_CUSTOMER_PASSWORD;
  if (!email || !password) throw new Error('Missing DESIGN_CUSTOMER_EMAIL/PASSWORD in e2e/.env.e2e');
  if (email.toLowerCase() !== 'customer@fa26se095.local') {
    throw new Error('DESIGN_CUSTOMER_EMAIL must identify the customer seed account');
  }
  const session = await loginApi('homeowner', { email, password });
  if (session.user.email.toLowerCase() !== email.toLowerCase() || !['CUSTOMER', 'HOMEOWNER'].includes(session.user.role.toUpperCase()))
    throw new Error('Seed customer login returned an unexpected account or role');
  return session;
}

async function assertTokenRole(role: string, session: LoginResult, expectedRole: string, expectedEmail?: string): Promise<void> {
  if (session.user.role.toUpperCase() !== expectedRole && !(expectedRole === 'CUSTOMER' && session.user.role.toUpperCase() === 'HOMEOWNER'))
    throw new Error(`token role ${role} không hợp lệ: login trả về role khác dự kiến`);
  if (expectedEmail && session.user.email.toLowerCase() !== expectedEmail.toLowerCase())
    throw new Error(`token role ${role} không hợp lệ: login trả về account khác seed dự kiến`);
  const response = await apiGet('/users/me', session.accessToken);
  if (response.status !== 200) throw new Error(`token role ${role} không hợp lệ: GET /users/me HTTP ${response.status}`);
}

async function getProjectAndVersions(token: string) {
  const projectResponse = await readJsonResponse<ProjectState>(await apiGet(`/projects/${PROJECT_ID}`, token));
  if (projectResponse.status !== 200 || !projectResponse.body)
    throw new Error(`GET /projects/${PROJECT_ID} HTTP ${projectResponse.status}; BE body: ${projectResponse.raw}`);
  const [layoutResponse, renderResponse] = await Promise.all([
    apiGet(`/projects/${PROJECT_ID}/design-versions?versionType=LAYOUT_2D`, token),
    apiGet(`/projects/${PROJECT_ID}/design-versions?versionType=RENDER_3D`, token),
  ]);
  const layout = await readJsonResponse<VersionListResponse>(layoutResponse);
  const render = await readJsonResponse<VersionListResponse>(renderResponse);
  if (layout.status !== 200 || !layout.body)
    throw new Error(`GET design-versions LAYOUT_2D HTTP ${layout.status}; BE body: ${layout.raw}`);
  if (render.status !== 200 || !render.body)
    throw new Error(`GET design-versions RENDER_3D HTTP ${render.status}; BE body: ${render.raw}`);
  const combined = new Map<string, VersionSummary>();
  [...(layout.body.items ?? []), ...(render.body.items ?? [])].forEach((version) => combined.set(version.id, version));
  return { project: projectResponse.body, versions: [...combined.values()] };
}

function latestVersion(versions: VersionSummary[]): VersionSummary | undefined {
  return [...versions].sort((a, b) => b.versionNo - a.versionNo)[0];
}

async function getQuotationList(token: string): Promise<QuotationSummary[] | null> {
  const response = await readJsonResponse<QuotationSummary[]>(await apiGet(`/projects/${PROJECT_ID}/quotations`, token));
  if (response.status !== 200 || !response.body)
    throw new Error(`GET /projects/${PROJECT_ID}/quotations HTTP ${response.status}; BE body: ${response.raw}`);
  return response.body;
}

async function readOpenCommentIds(versionId: string, token: string): Promise<string[]> {
  const response = await apiGet(`/design-versions/${versionId}/comments`, token);
  if (!response.ok) {
    const raw = await response.text();
    let detail = '';
    try {
      const problem = JSON.parse(raw) as { code?: unknown; message?: unknown };
      detail = [problem.code, problem.message].filter((value): value is string => typeof value === 'string').join(' ');
    } catch { /* do not echo arbitrary response text into test output */ }
    throw new Error(`GET comments returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  const payload = await response.json() as unknown;
  const ids = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== 'object') return;
    const item = value as Record<string, unknown>;
    // The BE exposes status only on root comments; replies have status=null.
    if (item.status === 'OPEN' && typeof item.id === 'string') ids.add(item.id);
    Object.values(item).forEach(visit);
  };
  visit(payload);
  return [...ids];
}

async function resolveOpenComment(id: string, designerToken: string, customerToken: string): Promise<void> {
  const addressed = await readJsonResponse(await apiPatch(`/comments/${id}/status`, { action: 'ADDRESS' }, designerToken));
  expect(addressed.status, `PATCH ADDRESS comment ${id}: ${addressed.raw}`).toBe(200);
  const accepted = await readJsonResponse(await apiPatch(`/comments/${id}/status`, { action: 'ACCEPT' }, customerToken));
  expect(accepted.status, `PATCH ACCEPT comment ${id}: ${accepted.raw}`).toBe(200);
}

test.describe('Irreversible design and quotation path @destructive', () => {
  test.describe.configure({ mode: 'serial', retries: 0 });

  let customerContext: BrowserContext;
  let staffContext: BrowserContext;
  let customerPage: Page;
  let staffPage: Page;
  let designer: LoginResult;
  let customer: LoginResult;
  let staff: LoginResult;
  let quotationId = '';

  test.beforeAll(async ({ browser }) => {
    designer = await loginApi('designer');
    customer = await loginSeedCustomer();
    staff = await loginApi('staff');
    await assertTokenRole('DESIGNER', designer, 'DESIGNER');
    await assertTokenRole('CUSTOMER', customer, 'CUSTOMER', 'customer@fa26se095.local');
    await assertTokenRole('STAFF', staff, 'STAFF');
    customerContext = await browser.newContext();
    staffContext = await browser.newContext();
    await injectSession(customerContext, customer);
    await injectSession(staffContext, staff);
    customerPage = await customerContext.newPage();
    staffPage = await staffContext.newPage();
  });

  test.afterAll(async () => {
    await customerContext?.close();
    await staffContext?.close();
  });

  test('Customer approves LAYOUT_2D; project moves to PRODUCT_SELECTION and RENDER_3D is created', async () => {
    const before = await getProjectAndVersions(customer.accessToken);
    const layout = before?.versions.find((version) => version.id === LAYOUT_VERSION_ID);
    if (before?.project.status === 'PRODUCT_SELECTION' && layout?.status === 'APPROVED') {
      test.skip(true, 'Bước layout đã được duyệt ngày 2/12/2026; project hiện ở PRODUCT_SELECTION.');
      return;
    }
    if (!before || before.project.status !== 'IN_DESIGN' || layout?.status !== 'SUBMITTED') {
      test.skip(true, 'Precondition not met: project must be IN_DESIGN and the seeded LAYOUT_2D version must be SUBMITTED.');
      return;
    }
    if (before.versions.some((version) => version.versionType === 'RENDER_3D')) {
      test.skip(true, 'Precondition not met: no RENDER_3D version may exist before layout approval.');
      return;
    }

    const openComments = await readOpenCommentIds(LAYOUT_VERSION_ID, designer.accessToken);
    for (const id of openComments) await resolveOpenComment(id, designer.accessToken, customer.accessToken);

    const design = new DesignPage(customerPage);
    await design.openWorkspace(PROJECT_ID);
    const approveLayout = customerPage.getByRole('button', { name: /^approve design/i });
    await expect(approveLayout).toBeEnabled();
    await approveLayout.click();
    const confirmation = customerPage.getByRole('dialog');
    await expect(confirmation).toBeVisible();
    const approvalResponsePromise = customerPage.waitForResponse((response) =>
      response.url().endsWith(`/design-versions/${LAYOUT_VERSION_ID}/approval`) && response.request().method() === 'POST');
    await confirmation.getByRole('button', { name: /^approve$/i }).click();
    const approvalResponse = await approvalResponsePromise;
    const approvalRaw = await approvalResponse.text();
    expect(approvalResponse.status(), `POST /design-versions/${LAYOUT_VERSION_ID}/approval HTTP ${approvalResponse.status()}; BE body: ${approvalRaw}`).toBe(200);
    await expect(customerPage.getByText(/layout approved/i)).toBeVisible();

    const after = await getProjectAndVersions(customer.accessToken);
    expect(after?.project.status).toBe('PRODUCT_SELECTION');
    expect(after?.versions).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: LAYOUT_VERSION_ID, status: 'APPROVED', versionType: 'LAYOUT_2D' }),
      expect.objectContaining({ versionType: 'RENDER_3D', status: 'SUBMITTED' }),
    ]));
  });

  test('Designer saves active product choices for all three RENDER_3D elements @api-only', async () => {
    const before = await getProjectAndVersions(designer.accessToken);
    const renderVersions = before?.versions.filter((version) => version.versionType === 'RENDER_3D') ?? [];
    const current = latestVersion(renderVersions);
    if (!before || before.project.status !== 'PRODUCT_SELECTION' || !current || current.status !== 'SUBMITTED') {
      test.skip(true, 'Precondition not met: project must be PRODUCT_SELECTION with a submitted RENDER_3D version.');
      return;
    }

    const detailResponse = await readJsonResponse<VersionDetail>(await apiGet(`/design-versions/${current.id}`, designer.accessToken));
    if (detailResponse.status !== 200)
      throw new Error(`GET /design-versions/${current.id} HTTP ${detailResponse.status}; BE body: ${detailResponse.raw}`);
    if (!detailResponse.body || detailResponse.body.elements.length !== 3) {
      test.skip(true, 'Precondition not met: the current render version must have exactly three design elements.');
      return;
    }
    if (!current.awaitingDesigner && detailResponse.body.elements.every((element) => element.selection?.productId)) {
      test.skip(true, 'Bước chọn sản phẩm đã hoàn tất trên RENDER_3D hiện tại.');
      return;
    }

    const contractResponse = await apiGet(`/projects/${PROJECT_ID}/contract`, designer.accessToken);
    if (contractResponse.status !== 200 && contractResponse.status !== 404) {
      const contractRaw = await contractResponse.text();
      throw new Error(`GET project contract HTTP ${contractResponse.status}; BE body: ${contractRaw}`);
    }
    if (contractResponse.status === 200) {
      const contract = await readJsonResponse<ProjectContract>(contractResponse);
      const layoutMilestone = contract.body?.milestones.find((milestone) => milestone.stageType === 'LAYOUT_2D');
      if (layoutMilestone && !['PAID', 'CANCELLED'].includes(layoutMilestone.status)) {
        test.skip(true, `Precondition not met: LAYOUT_2D milestone is ${layoutMilestone.status}; BE requires it paid before RENDER_3D edits.`);
        return;
      }
    }

    const selections: Array<{ elementId: string; productId: string }> = [];
    let changedSelection = false;
    for (const element of detailResponse.body.elements) {
      const options = await readJsonResponse<{ items: ProductOption[] }>(await apiGet(`/design-elements/${element.id}/product-options?page=1&limit=100`, designer.accessToken));
      if (options.status !== 200)
        throw new Error(`GET product-options for ${element.blockName} HTTP ${options.status}; BE body: ${options.raw}`);
      if (!options.body?.items?.length) {
        test.skip(true, `Precondition not met: no active product option is available for element ${element.blockName}.`);
        return;
      }
      // This endpoint returns only products that are currently choosable/ACTIVE; prefer a size-fit result when available.
      const alternatives = options.body.items.filter((item) => item.id !== element.selection?.productId);
      const option = (alternatives.find((item) => item.fit === 'FITS') ?? alternatives[0])
        ?? options.body.items.find((item) => item.id === element.selection?.productId)
        ?? options.body.items[0];
      if (option.id !== element.selection?.productId) changedSelection = true;
      selections.push({ elementId: element.id, productId: option.id });
    }
    if (!changedSelection) {
      test.skip(true, 'Không có lựa chọn sản phẩm khác với selection hiện tại; POST edits sẽ bị từ chối NO_CHANGES.');
      return;
    }

    const saved = await readJsonResponse(await apiPost(`/design-versions/${current.id}/edits`, {
      title: `E2E-Product selections ${Date.now()}`, revisionType: 'MINOR', selections, chooseAllRemaining: false,
    }, designer.accessToken));
    expect(saved.status, `POST /design-versions/${current.id}/edits HTTP ${saved.status}; BE body: ${saved.raw}`).toBe(201);

    const after = await getProjectAndVersions(designer.accessToken);
    const editedVersion = after ? latestVersion(after.versions.filter((version) => version.versionType === 'RENDER_3D')) : undefined;
    expect(after?.project.status).toBe('PRODUCT_SELECTION');
    expect(editedVersion).toBeTruthy();
    if (!editedVersion) return;
    expect(editedVersion.awaitingDesigner).toBe(false);
    const savedDetail = await readJsonResponse<VersionDetail>(await apiGet(`/design-versions/${editedVersion.id}`, designer.accessToken));
    expect(savedDetail.status, `GET edited RENDER_3D HTTP ${savedDetail.status}; BE body: ${savedDetail.raw}`).toBe(200);
    expect(savedDetail.body?.elements).toHaveLength(3);
    expect(savedDetail.body?.elements.every((element) => element.selection?.productId)).toBe(true);
  });

  test('Customer approves RENDER_3D; DRAFT quotation has three BOM lines and positive total', async () => {
    const before = await getProjectAndVersions(customer.accessToken);
    const current = before ? latestVersion(before.versions.filter((version) => version.versionType === 'RENDER_3D')) : undefined;
    const quotationsBefore = await getQuotationList(staff.accessToken);
    if (before?.project.status === 'QUOTING' || quotationsBefore?.some((quotation) => quotation.status === 'DRAFT')) {
      test.skip(true, 'Bước duyệt RENDER_3D đã hoàn tất hoặc quotation DRAFT đã được tạo.');
      return;
    }
    const detail = current
      ? await readJsonResponse<VersionDetail>(await apiGet(`/design-versions/${current.id}`, customer.accessToken))
      : null;
    if (detail && detail.status !== 200)
      throw new Error(`GET /design-versions/${current?.id ?? 'missing'} HTTP ${detail.status}; BE body: ${detail.raw}`);
    if (!before || before.project.status !== 'PRODUCT_SELECTION' || !current || current.status !== 'SUBMITTED' || current.awaitingDesigner ||
        !detail?.body || detail.body.elements.length !== 3 || detail.body.elements.some((element) => !element.selection) ||
        !quotationsBefore || quotationsBefore.length !== 0) {
      test.skip(true, 'Precondition not met: latest RENDER_3D must be submitted with three selected products and no quotation may exist.');
      return;
    }

    const openRenderComments = await readOpenCommentIds(current.id, customer.accessToken);
    if (openRenderComments.length) {
      test.skip(true, `Precondition not met: RENDER_3D has ${openRenderComments.length} OPEN comment(s).`);
      return;
    }

    const approval = await readJsonResponse(await apiPost(`/design-versions/${current.id}/approval`, undefined, customer.accessToken));
    expect(approval.status, `POST /design-versions/${current.id}/approval HTTP ${approval.status}; BE body: ${approval.raw}`).toBe(200);

    const after = await getProjectAndVersions(customer.accessToken);
    expect(after?.project.status, `GET project after RENDER_3D approval: ${after?.project.status ?? 'missing'}`).toBe('QUOTING');
    const quotations = await getQuotationList(staff.accessToken);
    const draft = quotations?.find((quotation) => quotation.status === 'DRAFT');
    expect(draft, `GET quotations after approval: ${JSON.stringify(quotations)}`).toBeTruthy();
    if (!draft) return;
    quotationId = draft.id;
    const quotationDetail = await readJsonResponse<QuotationDetail>(await apiGet(`/quotations/${quotationId}`, staff.accessToken));
    expect(quotationDetail.status, `GET quotation HTTP ${quotationDetail.status}; BE body: ${quotationDetail.raw}`).toBe(200);
    expect(quotationDetail.body?.status, `GET quotation body: ${quotationDetail.raw}`).toBe('DRAFT');
    expect(quotationDetail.body?.items, `GET quotation body: ${quotationDetail.raw}`).toHaveLength(3);
    expect(Number(quotationDetail.body?.totalAmount ?? 0), `GET quotation body: ${quotationDetail.raw}`).toBeGreaterThan(0);

    const quotationPage = new DesignPage(staffPage);
    await quotationPage.openQuotation(PROJECT_ID);
    const bomTable = staffPage.getByRole('table');
    await expect(bomTable).toBeVisible();
    const lineCount = await bomTable.locator('tbody tr').evaluateAll((rows) =>
      rows.filter((row) => row.querySelectorAll('td').length >= 5).length,
    );
    expect(lineCount).toBe(3);
    await expect(staffPage.getByText(/draft/i).first()).toBeVisible();
  });

  test('Staff sends quotation and customer sees SENT status @acceptance-path', async () => {
    const before = await getQuotationList(staff.accessToken);
    if (before?.some((quotation) => quotation.status === 'SENT' || quotation.status === 'ACCEPTED')) {
      test.skip(true, 'Bước gửi báo giá đã hoàn tất; trạng thái hiện tại đã là SENT hoặc ACCEPTED.');
      return;
    }
    const draft = before?.find((quotation) => quotation.status === 'DRAFT');
    if (!before || !draft) {
      test.skip(true, 'Precondition not met: a DRAFT quotation must exist before sending.');
      return;
    }
    quotationId = draft.id;

    const sent = await apiPost(`/quotations/${quotationId}/sending`, undefined, staff.accessToken);
    const sentRaw = await sent.text();
    expect(sent.status, `POST /quotations/${quotationId}/sending HTTP ${sent.status}; BE body: ${sentRaw}`).toBe(200);
    const after = await readJsonResponse<QuotationSummary>(await apiGet(`/quotations/${quotationId}`, staff.accessToken));
    expect(after.status, `GET quotation HTTP ${after.status}; BE body: ${after.raw}`).toBe(200);
    expect(after.body?.status, `GET quotation response: ${after.raw}`).toBe('SENT');

    const quotationPage = new DesignPage(customerPage);
    await quotationPage.openQuotation(PROJECT_ID);
    await expect(customerPage.getByText(/awaiting homeowner|waiting for the homeowner to answer/i).first()).toBeVisible();
  });

  test('Customer accepts quotation and downloads its CSV @acceptance-path', async () => {
    const before = await getQuotationList(customer.accessToken);
    if (before?.some((quotation) => quotation.status === 'ACCEPTED')) {
      test.skip(true, 'Bước chấp nhận báo giá đã hoàn tất; quotation hiện đã ACCEPTED.');
      return;
    }
    const sent = before?.find((quotation) => quotation.status === 'SENT');
    if (!before || !sent) {
      test.skip(true, 'Precondition not met: a SENT quotation must exist before acceptance.');
      return;
    }
    quotationId = sent.id;

    const accepted = await apiPost(`/quotations/${quotationId}/acceptance`, undefined, customer.accessToken);
    const acceptedRaw = await accepted.text();
    expect(accepted.status, `POST /quotations/${quotationId}/acceptance HTTP ${accepted.status}; BE body: ${acceptedRaw}`).toBe(200);
    const after = await readJsonResponse<QuotationSummary>(await apiGet(`/quotations/${quotationId}`, customer.accessToken));
    expect(after.status, `GET quotation HTTP ${after.status}; BE body: ${after.raw}`).toBe(200);
    expect(after.body?.status, `GET quotation response: ${after.raw}`).toBe('ACCEPTED');

    const quotationPage = new DesignPage(customerPage);
    await quotationPage.openQuotation(PROJECT_ID);
    await expect(customerPage.getByText(/^accepted$/i).first()).toBeVisible();

    const file = await apiGet(`/quotations/${quotationId}/file?format=csv`, customer.accessToken);
    expect(file.status, `GET quotation CSV HTTP ${file.status}; BE body: ${file.status === 200 ? '' : await file.text()}`).toBe(200);
    expect(file.headers.get('content-type')).toMatch(/text\/csv/i);
  });

  test('Customer requests quotation changes instead of accepting @destructive-alt', async () => {
    const before = await getQuotationList(customer.accessToken);
    const sent = before?.find((quotation) => quotation.status === 'SENT');
    if (!before || !sent) {
      test.skip(true, 'Precondition not met: alternative path requires a SENT quotation after the default send step.');
      return;
    }
    if (process.env.E2E_DESTRUCTIVE_ALT !== '1') {
      test.skip(true, 'Default skip: run this alternative branch only after DB reset, instead of the acceptance test.');
      return;
    }
    quotationId = sent.id;

    const revision = await apiPost(`/quotations/${quotationId}/revision-requests`, { reason: `E2E-${Date.now()} request quotation changes` }, customer.accessToken);
    const revisionRaw = await revision.text();
    expect(revision.status, `POST revision-requests body: ${revisionRaw}`).toBe(201);
    const after = await readJsonResponse<QuotationSummary>(await apiGet(`/quotations/${quotationId}`, customer.accessToken));
    expect(after.status).toBe(200);
    expect(after.body?.status).toBe('CHANGES_REQUESTED');

    const quotationPage = new DesignPage(customerPage);
    await quotationPage.openQuotation(PROJECT_ID);
    await expect(customerPage.getByText(/you asked for changes/i)).toBeVisible();
  });
});
