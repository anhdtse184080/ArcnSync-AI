import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { apiGet, apiPost, injectSession, loginApi, type LoginResult } from '../support/api.js';
import { env } from '../support/env.js';
import { ContractPaymentPage } from '../pages/contract-payment.page.js';

import { NO_CONTRACT_PROJECT_ID } from '../support/seed-ids.js';

// Read-only no-contract checks need a seed-customer project without a contract.
const PROJECT_ID = NO_CONTRACT_PROJECT_ID;
const NONEXISTENT_MILESTONE_ID = '00000000-0000-4000-8000-000000000000';

async function loginSeedCustomer(): Promise<LoginResult> {
  const email = process.env.DESIGN_CUSTOMER_EMAIL?.trim();
  const password = process.env.DESIGN_CUSTOMER_PASSWORD;
  if (!email || !password) throw new Error('Missing DESIGN_CUSTOMER_EMAIL/PASSWORD in e2e/.env.e2e');
  const response = await apiPost('/auth/login', { email, password });
  if (!response.ok) throw new Error(`Customer login failed: HTTP ${response.status}`);
  const session = await response.json() as LoginResult;
  if (session.user.email.toLowerCase() !== email.toLowerCase() || session.user.role !== 'CUSTOMER') {
    throw new Error('Seed customer login returned an unexpected account or role');
  }
  return session;
}

test.describe('Contract and payment read-only flows', () => {
  test.describe.configure({ retries: 0 });
  let staffContext: BrowserContext;
  let customerContext: BrowserContext;
  let staffPage: Page;
  let customerPage: Page;
  let staff: LoginResult;
  let customer: LoginResult;
  let supplier: LoginResult;
  let designer: LoginResult;

  test.beforeAll(async ({ browser }) => {
    staff = await loginApi('staff');
    customer = await loginSeedCustomer();
    supplier = await loginApi('supplier');
    designer = await loginApi('designer');
    staffContext = await browser.newContext();
    customerContext = await browser.newContext();
    await injectSession(staffContext, staff);
    await injectSession(customerContext, customer);
    staffPage = await staffContext.newPage();
    customerPage = await customerContext.newPage();
  });

  test.afterAll(async () => {
    await staffContext?.close();
    await customerContext?.close();
  });

  test('Staff can open transaction history and sees records or its empty state', async () => {
    const payments = new ContractPaymentPage(staffPage);
    await payments.openPaymentHistory();
    const empty = payments.paymentHistoryEmptyState();
    const table = staffPage.getByRole('table');
    // Wait for the list to finish loading; checking isVisible() once raced the request.
    await expect(empty.or(table).first()).toBeVisible();
    if (!(await empty.isVisible())) await expect(table).toBeVisible();
  });

  test('Customer sees the seeded project payment page and its no-contract state', async () => {
    const payments = new ContractPaymentPage(customerPage);
    await payments.openHomeownerPayments(PROJECT_ID);
    await expect(payments.homeownerNoContractState()).toBeVisible();
  });

  test('Customer sees the project-contract empty state without creating a contract', async () => {
    const payments = new ContractPaymentPage(customerPage);
    await payments.openProjectContract(PROJECT_ID);
    await expect(payments.projectContractEmptyState()).toBeVisible();
  });

  test('Forbidden roles cannot read payment transactions or create a milestone payment @api-only', async ({ request }) => {
    const supplierResponse = await request.get(new URL('/payment-transactions', env.apiURL).toString(), {
      headers: { Authorization: `Bearer ${supplier.accessToken}` },
    });
    const designerResponse = await request.post(
      new URL(`/payment-milestones/${NONEXISTENT_MILESTONE_ID}/payments`, env.apiURL).toString(),
      { headers: { Authorization: `Bearer ${designer.accessToken}` } },
    );
    expect([401, 403]).toContain(supplierResponse.status());
    expect([401, 403]).toContain(designerResponse.status());
  });

  test('Staff creates a contract after survey confirmation @destructive @api-only', async () => {
    test.skip(true, 'Cần project DRAFT có căn hộ; hiện bị chặn bởi bug khảo sát 500 (bedroom_count).');
  });
});
