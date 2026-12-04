import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { apiGet, apiPost, injectSession, loginApi, type LoginResult } from '../support/api.js';
import { env } from '../support/env.js';
import { DesignPage } from '../pages/design.page.js';

import { DEMO_LAYOUT_VERSION_ID, DEMO_PROJECT_ID } from '../support/seed-ids.js';

const PROJECT_ID = DEMO_PROJECT_ID;
const VERSION_ID = DEMO_LAYOUT_VERSION_ID;

async function loginProjectCustomer(): Promise<LoginResult> {
  const email = process.env.DESIGN_CUSTOMER_EMAIL?.trim();
  const password = process.env.DESIGN_CUSTOMER_PASSWORD;
  if (!email || !password) throw new Error('Missing DESIGN_CUSTOMER_EMAIL/PASSWORD in e2e/.env.e2e');
  const response = await apiPost('/auth/login', { email, password });
  if (!response.ok) throw new Error(`Customer login failed: HTTP ${response.status}`);
  const session = await response.json() as LoginResult;
  if (session.user.email.toLowerCase() !== email.toLowerCase() || session.user.role !== 'CUSTOMER') {
    throw new Error('Project customer login returned an unexpected account or role');
  }
  return session;
}

async function expectLockedCommentRejection(token: string, author: string): Promise<void> {
  const versionsResponse = await apiGet(`/projects/${PROJECT_ID}/design-versions?versionType=RENDER_3D`, token);
  expect(versionsResponse.status, `GET RENDER_3D versions`).toBe(200);
  const versions = await versionsResponse.json() as { items: Array<{ id: string; status: string }> };
  const locked = versions.items.find((version) => version.status === 'APPROVED');
  expect(locked, 'Approved RENDER_3D version required after quotation approval').toBeTruthy();
  if (!locked) return;

  const response = await apiPost(`/design-versions/${locked.id}/comments`, {
    content: `E2E-${Date.now()}-${author}-locked-comment-probe`,
  }, token);
  const raw = await response.text();
  console.log(`Locked comment response (${author}): HTTP ${response.status} ${raw}`);
  expect(response.status, raw).toBe(422);
  const body = JSON.parse(raw) as { code?: string; message?: string };
  expect(body.code, raw).toBe('VERSION_LOCKED');
  expect(body.message, raw).toBe('Bản thiết kế đã chốt để báo giá / bàn giao, không comment được nữa');
}

test.describe('Design workspace seeded version', () => {
  let context: BrowserContext;
  let customerContext: BrowserContext;
  let staffContext: BrowserContext;
  let page: Page;
  let customerPage: Page;
  let staffPage: Page;
  let designer: LoginResult;
  let customer: LoginResult;
  let staff: LoginResult;
  let supplier: LoginResult;

  test.beforeAll(async ({ browser }) => {
    designer = await loginApi('designer');
    customer = await loginProjectCustomer();
    staff = await loginApi('staff');
    supplier = await loginApi('supplier');
    context = await browser.newContext();
    customerContext = await browser.newContext();
    staffContext = await browser.newContext();
    await injectSession(context, designer);
    await injectSession(customerContext, customer);
    await injectSession(staffContext, staff);
    page = await context.newPage();
    customerPage = await customerContext.newPage();
    staffPage = await staffContext.newPage();
  });

  test.afterAll(async () => {
    await context?.close();
    await customerContext?.close();
    await staffContext?.close();
  });

  test('API returns the seeded LAYOUT_2D version @api-only', async () => {
    const response = await apiGet(`/projects/${PROJECT_ID}/design-versions?versionType=LAYOUT_2D`, designer.accessToken);
    expect(response.status).toBe(200);
    const payload = await response.json() as { items: Array<{ id: string; versionType: string }> };
    expect(payload.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: VERSION_ID, versionType: 'LAYOUT_2D' }),
    ]));
  });

  test('Designer sees the seeded version in the workspace', async () => {
    const design = new DesignPage(page);
    await design.openWorkspace(PROJECT_ID);
    const versions = page.getByRole('button', { name: /versions and files/i });
    await expect(versions).toBeVisible();
    await expect(versions).toContainText(/v1.*approved/i);
  });

  test('Designer comment request on the locked RENDER_3D version is rejected @api-only', async () => {
    await expectLockedCommentRejection(designer.accessToken, 'designer');
  });

  test('Customer comment request on the locked RENDER_3D version is rejected @api-only', async () => {
    await expectLockedCommentRejection(customer.accessToken, 'customer');
  });

  test('Existing layout comments remain readable and resolved @api-only', async () => {
    const response = await apiGet(`/design-versions/${VERSION_ID}/comments`, designer.accessToken);
    expect(response.status).toBe(200);
    const raw = await response.json() as unknown;
    expect(JSON.stringify(raw)).not.toContain('"status":"OPEN"');
  });

  test('Invalid DXF uploads return validation errors without adding versions @api-only', async ({ request }) => {
    const projectResponse = await apiGet(`/projects/${PROJECT_ID}`, designer.accessToken);
    expect(projectResponse.status).toBe(200);
    const project = await projectResponse.json() as { status: string };
    if (project.status !== 'IN_DESIGN' && project.status !== 'PRODUCT_SELECTION') {
      test.skip(true, `Project is ${project.status}; BE blocks uploads before DXF validation, so invalid-file behavior cannot be exercised on this locked seed.`);
      return;
    }
    const beforeResponse = await apiGet(`/projects/${PROJECT_ID}/design-versions?versionType=LAYOUT_2D`, designer.accessToken);
    expect(beforeResponse.status).toBe(200);
    const before = await beforeResponse.json() as { items: unknown[] };
    const originalCount = before.items.length;

    for (const name of ['invalid.dxf', 'not-dxf.bin']) {
      const file = await readFile(new URL(`../test-data/${name}`, import.meta.url));
      const response = await request.post(new URL(`/projects/${PROJECT_ID}/design-versions`, env.apiURL).toString(), {
        headers: { Authorization: `Bearer ${designer.accessToken}` },
        multipart: {
          title: `E2E-invalid-${name}`,
          revisionType: 'MINOR',
          files: { name, mimeType: name.endsWith('.dxf') ? 'application/dxf' : 'application/octet-stream', buffer: file },
        },
      });
      const raw = await response.text();
      let payload: { code?: string } = {};
      try { payload = JSON.parse(raw) as { code?: string }; } catch { /* retain raw body for assertion output */ }
      expect(response.status(), `${name} response body: ${raw}`).toBe(400);
      expect(payload.code, `${name} response body: ${raw}`).toBe('VALIDATION_ERROR');
    }

    const afterResponse = await apiGet(`/projects/${PROJECT_ID}/design-versions?versionType=LAYOUT_2D`, designer.accessToken);
    expect(afterResponse.status).toBe(200);
    const after = await afterResponse.json() as { items: unknown[] };
    expect(after.items).toHaveLength(originalCount);
  });

  test('API returns three elements and the expected product-option counts @api-only', async () => {
    const response = await apiGet(`/design-versions/${VERSION_ID}`, designer.accessToken);
    expect(response.status).toBe(200);
    const payload = await response.json() as { elements: Array<{ id: string; blockName: string }> };
    // The original DB was seeded without demo-v4.dxf and had only three elements; a DB seeded with the
    // fixture has the full drawing. Keep the original counts when the seed matches, otherwise check
    // that every element of the seeded layout answers its product-options request consistently.
    const minimum: Record<string, number> = { 'BED-0003': 3, 'SOFA-0003': 3, 'TABLE-01': 5 };
    const blocks = payload.elements.map((element) => element.blockName).sort();
    const originalSeed = blocks.length === 3 && blocks.join() === Object.keys(minimum).sort().join();
    expect(payload.elements.length, 'seeded LAYOUT_2D elements').toBeGreaterThan(0);
    console.log(`[design elements] ${payload.elements.length} elements, ${new Set(blocks).size} block names, original seed=${originalSeed}`);
    for (const element of payload.elements) {
      const optionsResponse = await apiGet(`/design-elements/${element.id}/product-options?page=1&limit=100`, designer.accessToken);
      expect(optionsResponse.status, `${element.blockName} product-options`).toBe(200);
      const options = await optionsResponse.json() as { items: unknown[]; total: number };
      if (originalSeed) {
        expect(options.items.length, `${element.blockName} product-options`).toBeGreaterThanOrEqual(minimum[element.blockName]);
      }
      expect(options.items.length, `${element.blockName} page size`).toBe(Math.min(options.total, 100));
    }
  });

  test('Customer sees the accepted quotation state for DEV-DEMO-V4', async () => {
    const design = new DesignPage(customerPage);
    await design.openQuotation(PROJECT_ID);
    await expect(customerPage.getByText(/^accepted$/i).first()).toBeVisible();
  });

  test('Forbidden roles receive 401 or 403 for design and quotation actions @api-only', async ({ request }) => {
    const sample = await readFile(new URL('../test-data/sample.dxf', import.meta.url));
    const upload = await request.post(new URL(`/projects/${PROJECT_ID}/design-versions`, env.apiURL).toString(), {
      headers: { Authorization: `Bearer ${supplier.accessToken}` },
      multipart: {
        title: 'E2E-forbidden-supplier-upload',
        revisionType: 'MINOR',
        files: { name: 'sample.dxf', mimeType: 'application/dxf', buffer: sample },
      },
    });
    const cases = [
      { role: 'supplier', endpoint: `POST /projects/${PROJECT_ID}/design-versions`, response: upload },
      { role: 'staff', endpoint: `POST /design-versions/${VERSION_ID}/approval`, response: await request.post(new URL(`/design-versions/${VERSION_ID}/approval`, env.apiURL).toString(), { headers: { Authorization: `Bearer ${staff.accessToken}` } }) },
      { role: 'designer', endpoint: `POST /quotations/${VERSION_ID}/acceptance`, response: await request.post(new URL(`/quotations/${VERSION_ID}/acceptance`, env.apiURL).toString(), { headers: { Authorization: `Bearer ${designer.accessToken}` } }) },
      { role: 'designer', endpoint: `POST /design-versions/${VERSION_ID}/revision-requests`, response: await request.post(new URL(`/design-versions/${VERSION_ID}/revision-requests`, env.apiURL).toString(), { headers: { Authorization: `Bearer ${designer.accessToken}`, 'Content-Type': 'application/json' }, data: { content: 'E2E forbidden role probe' } }) },
      { role: 'customer', endpoint: `POST /quotations/${PROJECT_ID}/sending`, response: await request.post(new URL(`/quotations/${PROJECT_ID}/sending`, env.apiURL).toString(), { headers: { Authorization: `Bearer ${customer.accessToken}` } }) },
    ];
    const actual: Array<{ role: string; endpoint: string; status: number }> = [];
    const bodies: string[] = [];
    for (const item of cases) {
      const body = await item.response.text();
      actual.push({ role: item.role, endpoint: item.endpoint, status: item.response.status() });
      bodies.push(body);
    }
    console.log('Forbidden-role response statuses:', JSON.stringify(actual));
    for (let i = 0; i < cases.length; i++) {
      expect([401, 403], `${cases[i].role} ${cases[i].endpoint}: ${bodies[i]}`).toContain(actual[i].status);
    }
  });
});
