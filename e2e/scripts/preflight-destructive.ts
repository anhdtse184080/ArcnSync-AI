import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), 'e2e/.env.e2e') });

const projectId = '09fbcc50-e81a-420e-b633-e27522375458';
const layoutVersionId = '06453a27-0717-4de7-a877-5b4660d165a4';
const seedCustomerEmail = 'customer@fa26se095.local';

interface PreflightRow {
  role: string;
  endpoints: string;
  status: string;
  projectStatus: string;
  openComments: string;
  renderOpenComments: string;
  quotationState: string;
  contractState: string;
  milestoneCount: string;
  versions: Record<string, unknown>[];
  elements: Array<{ versionId: string; elementId: string; blockName: string; optionCount: string }>;
}
interface LoginResult { accessToken: string; user: { email: string; role: string } }

const apiURL = process.env.E2E_API_URL ?? 'http://localhost:3000';
const pacingUrl = new URL('../support/auth-pacing.ts', import.meta.url);
const { paceAuthLogin } = await import(pacingUrl.href) as { paceAuthLogin: () => Promise<void> };

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Thiếu ${name} trong e2e/.env.e2e`);
  return value;
}

async function login(email: string, password: string): Promise<LoginResult> {
  await paceAuthLogin();
  const response = await fetch(new URL('/auth/login', apiURL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error(`Login thất bại: HTTP ${response.status}`);
  return response.json() as Promise<LoginResult>;
}

async function get(pathname: string, token: string): Promise<Response> {
  return fetch(new URL(pathname, apiURL), { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
}

async function bodyJson(response: Response): Promise<unknown> {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) as unknown : null; } catch { return null; }
}

function itemsFrom(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (isRecord(payload) && Array.isArray(payload.items)) return payload.items.filter(isRecord);
  return [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function openCommentCount(value: unknown): number {
  const ids = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!isRecord(node)) return;
    if (node.status === 'OPEN' && typeof node.id === 'string') ids.add(node.id);
    Object.values(node).forEach(visit);
  };
  visit(value);
  return ids.size;
}

async function loginSeedCustomer(): Promise<LoginResult> {
  const email = required('DESIGN_CUSTOMER_EMAIL');
  const password = required('DESIGN_CUSTOMER_PASSWORD');
  if (email.toLowerCase() !== seedCustomerEmail) throw new Error('DESIGN_CUSTOMER_EMAIL phải là customer seed đã chỉ định');
  const session = await login(email, password);
  if (session.user.email.toLowerCase() !== seedCustomerEmail || !['CUSTOMER', 'HOMEOWNER'].includes(session.user.role.toUpperCase()))
    throw new Error('Đăng nhập không trả về đúng customer seed');
  return session;
}

async function inspectRole(role: string, session: LoginResult): Promise<PreflightRow> {
  const meResponse = await get('/users/me', session.accessToken);
  if (meResponse.status !== 200) throw new Error(`token role ${role} không hợp lệ: GET /users/me HTTP ${meResponse.status}`);
  await bodyJson(meResponse);

  const projectResponse = await get(`/projects/${projectId}`, session.accessToken);
  const projectPayload = await bodyJson(projectResponse);
  const projectStatus = projectResponse.status === 200 && isRecord(projectPayload) && typeof projectPayload.status === 'string'
    ? projectPayload.status : 'Chưa xác định';

  const quotationResponse = await get(`/projects/${projectId}/quotations`, session.accessToken);
  const quotationPayload = await bodyJson(quotationResponse);
  const quotations = quotationResponse.status === 200 ? itemsFrom(quotationPayload) : [];
  const quotationState = quotations.map((quotation) => String(quotation.status ?? 'UNKNOWN')).join(', ') ||
    (quotationResponse.status === 200 ? 'Không có' : `HTTP ${quotationResponse.status}`);

  const contractResponse = await get(`/projects/${projectId}/contract`, session.accessToken);
  const contractPayload = await bodyJson(contractResponse);
  const contractState = contractResponse.status === 200 && isRecord(contractPayload)
    ? String(contractPayload.status ?? 'UNKNOWN') : `HTTP ${contractResponse.status}`;
  const milestones = contractResponse.status === 200 && isRecord(contractPayload) && Array.isArray(contractPayload.milestones)
    ? contractPayload.milestones.filter(isRecord) : [];

  const versionsResponse = await get(`/projects/${projectId}/design-versions`, session.accessToken);
  const versionsPayload = await bodyJson(versionsResponse);
  const layoutResponse = await get(`/projects/${projectId}/design-versions?versionType=LAYOUT_2D`, session.accessToken);
  const layoutPayload = await bodyJson(layoutResponse);
  const renderResponse = await get(`/projects/${projectId}/design-versions?versionType=RENDER_3D`, session.accessToken);
  const renderPayload = await bodyJson(renderResponse);
  const versions = versionsResponse.status === 200 ? itemsFrom(versionsPayload) : [];
  const layoutVersions = layoutResponse.status === 200 ? itemsFrom(layoutPayload) : [];
  const renderVersions = renderResponse.status === 200 ? itemsFrom(renderPayload) : [];
  const combined = new Map<string, Record<string, unknown>>();
  [...versions, ...layoutVersions, ...renderVersions].forEach((version) => {
    if (typeof version.id === 'string') combined.set(version.id, version);
  });

  const commentsResponse = await get(`/design-versions/${layoutVersionId}/comments`, session.accessToken);
  const commentsPayload = await bodyJson(commentsResponse);
  const opens = commentsResponse.status === 200 ? String(openCommentCount(commentsPayload)) : 'Chưa đọc được';
  let renderOpens = 0;
  let renderCommentsStatus = '200';
  for (const version of renderVersions) {
    if (typeof version.id !== 'string') continue;
    const renderCommentsResponse = await get(`/design-versions/${version.id}/comments`, session.accessToken);
    const renderCommentsPayload = await bodyJson(renderCommentsResponse);
    if (renderCommentsResponse.status !== 200) renderCommentsStatus = String(renderCommentsResponse.status);
    else renderOpens += openCommentCount(renderCommentsPayload);
  }

  const elements: PreflightRow['elements'] = [];
  for (const version of renderVersions) {
    if (typeof version.id !== 'string') continue;
    const detailResponse = await get(`/design-versions/${version.id}`, session.accessToken);
    const detailPayload = await bodyJson(detailResponse);
    const designElements = detailResponse.status === 200 && isRecord(detailPayload) && Array.isArray(detailPayload.elements)
      ? detailPayload.elements.filter(isRecord) : [];
    for (const element of designElements) {
      if (typeof element.id !== 'string') continue;
      const optionsResponse = await get(`/design-elements/${element.id}/product-options?page=1&limit=100`, session.accessToken);
      const optionsPayload = await bodyJson(optionsResponse);
      elements.push({
        versionId: version.id,
        elementId: element.id,
        blockName: String(element.blockName ?? 'UNKNOWN'),
        optionCount: optionsResponse.status === 200 ? String(itemsFrom(optionsPayload).length) : `HTTP ${optionsResponse.status}`,
      });
    }
  }

  const statuses = [meResponse.status, projectResponse.status, quotationResponse.status, contractResponse.status, versionsResponse.status, layoutResponse.status, renderResponse.status, commentsResponse.status, renderCommentsStatus].join(' / ');
  return {
    role,
    endpoints: 'GET /users/me · project · quotations · contract/milestones · versions unfiltered · versions LAYOUT_2D · versions RENDER_3D · comments',
    status: statuses,
    projectStatus,
    openComments: opens,
    renderOpenComments: String(renderOpens),
    quotationState,
    contractState,
    milestoneCount: String(milestones.length),
    versions: [...combined.values()],
    elements,
  };
}

async function main(): Promise<void> {
  const customer = await loginSeedCustomer();
  const designer = await login(required('DESIGNER_EMAIL'), required('DESIGNER_PASSWORD'));
  if (designer.user.role.toUpperCase() !== 'DESIGNER') throw new Error('Đăng nhập designer trả về role khác dự kiến');
  const staff = await login(required('STAFF_EMAIL'), required('STAFF_PASSWORD'));
  if (staff.user.role.toUpperCase() !== 'STAFF') throw new Error('Đăng nhập staff trả về role khác dự kiến');

  const rows = [
    await inspectRole('CUSTOMER', customer),
    await inspectRole('DESIGNER', designer),
    await inspectRole('STAFF', staff),
  ];

  const headers = ['Role', 'Endpoint', 'HTTP status theo thứ tự endpoint', 'Project', 'Quotation', 'Contract', 'Milestones', 'LAYOUT OPEN', 'RENDER OPEN'];
  const data = rows.map((row) => [row.role, row.endpoints, row.status, row.projectStatus, row.quotationState, row.contractState, row.milestoneCount, row.openComments, row.renderOpenComments]);
  const widths = headers.map((header, i) => Math.max(header.length, ...data.map((row) => row[i].length)));
  const format = (row: string[]) => `| ${row.map((cell, i) => cell.padEnd(widths[i])).join(' | ')} |`;
  console.log(format(headers));
  console.log(`|-${widths.map((width) => '-'.repeat(width)).join('-|-')}-|`);
  data.forEach((row) => console.log(format(row)));

  console.log('\nVersions: Role | id | loại | trạng thái | label | awaitingDesigner');
  for (const row of rows) {
    if (!row.versions.length) console.log(`${row.role} | — | — | — | — | —`);
    for (const version of row.versions) {
      console.log(`${row.role} | ${String(version.id ?? '—')} | ${String(version.versionType ?? '—')} | ${String(version.status ?? '—')} | ${String(version.label ?? '—')} | ${String(version.awaitingDesigner ?? '—')}`);
    }
  }
  console.log('\nRENDER_3D elements: Role | version id | element id | block | product-options');
  for (const row of rows) {
    if (!row.elements.length) console.log(`${row.role} | — | — | — | —`);
    for (const element of row.elements) console.log(`${row.role} | ${element.versionId} | ${element.elementId} | ${element.blockName} | ${element.optionCount}`);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Lỗi preflight không xác định';
  console.error(`[e2e:preflight] ${message}`);
  process.exitCode = 1;
});
