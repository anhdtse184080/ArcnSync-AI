import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { apiGet, apiPost, injectSession, loginApi, type LoginResult } from '../support/api.js';
import { env } from '../support/env.js';
import {
  ApartmentManagementPage,
  ContactPage,
  CustomerDirectoryPage,
  InquiriesPage,
  ProfileSettingsPage,
  ReviewsPage,
} from '../pages/misc.page.js';

const inquiryMessage = `E2E-${Date.now()}`;
const CUSTOMER_EMAIL = 'customer@fa26se095.local';

async function loginSeedCustomer(): Promise<LoginResult> {
  const email = process.env.DESIGN_CUSTOMER_EMAIL?.trim();
  const password = process.env.DESIGN_CUSTOMER_PASSWORD;
  if (email?.toLowerCase() !== CUSTOMER_EMAIL || !password) {
    throw new Error('DESIGN_CUSTOMER_EMAIL/PASSWORD must configure the requested customer seed account');
  }
  const response = await apiPost('/auth/login', { email, password });
  if (!response.ok) throw new Error(`Seed customer login failed: HTTP ${response.status}`);
  const session = await response.json() as LoginResult;
  if (session.user.role !== 'CUSTOMER' || session.user.email.toLowerCase() !== CUSTOMER_EMAIL) {
    throw new Error('Seed customer login returned an unexpected account or role');
  }
  return session;
}

test.describe('Public contact inquiry and staff review', () => {
  let staffContext: BrowserContext;
  let adminContext: BrowserContext;
  let customerContext: BrowserContext;
  let owner1Context: BrowserContext;
  let staffPage: Page;
  let adminPage: Page;
  let customerPage: Page;
  let owner1Page: Page;
  let staff: LoginResult;
  let admin: LoginResult;
  let customer: LoginResult;
  let owner1: LoginResult;

  test.beforeAll(async ({ browser }) => {
    staff = await loginApi('staff');
    admin = await loginApi('admin');
    customer = await loginSeedCustomer();
    // Global-setup storageState can be revoked by other specs that log into the same account.
    // Acquire one fresh, paced session for this spec and reuse it for the profile flow.
    owner1 = await loginApi('homeowner');
    staffContext = await browser.newContext();
    adminContext = await browser.newContext();
    customerContext = await browser.newContext();
    owner1Context = await browser.newContext();
    await injectSession(staffContext, staff);
    await injectSession(adminContext, admin);
    await injectSession(customerContext, customer);
    await injectSession(owner1Context, owner1);
    staffPage = await staffContext.newPage();
    adminPage = await adminContext.newPage();
    customerPage = await customerContext.newPage();
    owner1Page = await owner1Context.newPage();
  });

  test.afterAll(async () => {
    await staffContext?.close();
    await adminContext?.close();
    await customerContext?.close();
    await owner1Context?.close();
  });

  test('Guest submits a valid contact inquiry and sees success', async ({ page }) => {
    let contactPostCount = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/contact-inquiries')) {
        contactPostCount++;
      }
    });
    const contact = new ContactPage(page);
    await contact.open();
    await contact.fillValidMessage(inquiryMessage);
    await contact.submit();
    await expect(page.getByRole('status').getByRole('heading', { name: 'Message received' })).toBeVisible();
    expect(contactPostCount).toBe(1);
  });

  test('Empty and malformed contact forms show validation without calling API', async ({ page }) => {
    let contactPostCount = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/contact-inquiries')) {
        contactPostCount++;
      }
    });
    const contact = new ContactPage(page);
    await contact.open();
    await contact.submit();
    await expect(page.getByText('Enter your full name.', { exact: true })).toBeVisible();
    await expect(page.getByText('Enter your email address.', { exact: true })).toBeVisible();
    await expect(page.getByText('Enter your message.', { exact: true })).toBeVisible();

    await page.getByLabel('Full name').fill('E2E Invalid Email');
    await page.getByLabel('Email').fill('not-an-email');
    await page.getByLabel('Message').fill('E2E validation check');
    await contact.submit();
    await expect(page.getByText('Enter a valid email address.', { exact: true })).toBeVisible();
    expect(contactPostCount).toBe(0);
  });

  test('Staff sees the newly submitted E2E inquiry', async () => {
    const inquiries = new InquiriesPage(staffPage);
    await inquiries.open();
    const row = await inquiries.search(inquiryMessage);
    await expect(row).toContainText(inquiryMessage);
  });

  test('Staff resolves the E2E inquiry and the UI reflects the status', async () => {
    const inquiries = new InquiriesPage(staffPage);
    await inquiries.open();
    const dialog = await inquiries.openInquiry(inquiryMessage);
    const patchResponse = staffPage.waitForResponse((response) =>
      response.request().method() === 'PATCH' && /\/contact-inquiries\/[^/]+$/.test(new URL(response.url()).pathname),
    );
    await dialog.getByRole('button', { name: /mark resolved/i }).click();
    const response = await patchResponse;
    expect(response.status()).toBe(200);
    await expect(dialog.getByText('Resolved', { exact: true })).toBeVisible();
  });

  test('Staff finds the active customer by seed email', async () => {
    const directory = new CustomerDirectoryPage(staffPage);
    await directory.open();
    const row = await directory.searchByEmail(CUSTOMER_EMAIL);
    await expect(row).toContainText(CUSTOMER_EMAIL);
    await expect(row).toContainText('ACTIVE');
  });

  test('Staff sees the Bcons Garden seed apartment at 80 m²', async () => {
    const apartments = new ApartmentManagementPage(staffPage);
    await apartments.open('/staff-apartments');
    const card = await apartments.apartmentCard('Bcons Garden');
    await expect(card).toContainText(/80(?:\.00)?\s*m²/);
  });

  test('Admin opens the read-only apartment list', async () => {
    const apartments = new ApartmentManagementPage(adminPage);
    await apartments.open('/admin-apartments');
    const card = await apartments.apartmentCard('Bcons Garden');
    await expect(card).toContainText(/80(?:\.00)?\s*m²/);
  });

  test('Seed customer sees only owned apartments', async () => {
    const apartments = new ApartmentManagementPage(customerPage);
    const responsePromise = customerPage.waitForResponse((response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname === '/apartments',
    );
    await apartments.open('/homeowner-apartments');
    const response = await responsePromise;
    expect(response.status()).toBe(200);
    const payload = await response.json() as { items: Array<{ id: string; buildingName: string; netArea: string | number; owner: { id: string } }> };
    expect(payload.items.length).toBeGreaterThan(0);
    expect(payload.items.every((item) => item.owner.id === customer.user.id)).toBe(true);
    const allResponse = await apiGet('/apartments?page=1&limit=100', staff.accessToken);
    expect(allResponse.status).toBe(200);
    const all = await allResponse.json() as { items: Array<{ id: string; owner: { id: string } }> };
    const expectedOwned = all.items.filter((item) => item.owner.id === customer.user.id).map((item) => item.id).sort();
    expect(payload.items.map((item) => item.id).sort()).toEqual(expectedOwned);
    // Several owned apartments can share a building name (two "Bcons Garden" units in a fuller seed).
    const perBuilding = new Map<string, number>();
    for (const item of payload.items) perBuilding.set(item.buildingName, (perBuilding.get(item.buildingName) ?? 0) + 1);
    for (const [buildingName, count] of perBuilding) {
      await expect(customerPage.locator('article').filter({ hasText: buildingName })).toHaveCount(count);
    }
    await expect(apartments.apartmentCards()).toHaveCount(payload.items.length);
  });

  test('Staff reviews page shows its empty state or review list @known-bug', async () => {
    test.fail(true, '@known-bug: BE source has no GET /project-reviews controller although the FE calls it');
    const reviews = new ReviewsPage(staffPage);
    await reviews.open();
    await expect(staffPage.getByRole('alert')).toHaveCount(0);
    const empty = staffPage.getByText('No reviews yet.', { exact: true });
    const firstDataRow = staffPage.getByRole('row').nth(1);
    await expect(empty.or(firstDataRow)).toBeVisible();
  });

  test('Homeowner +owner1 changes and restores profile name', async () => {
    const profile = new ProfileSettingsPage(owner1Page);
    await profile.open();
    const fullName = profile.fullNameInput();
    await expect(fullName).toBeEnabled();
    const originalName = await fullName.inputValue();
    expect(originalName.trim().length).toBeGreaterThan(0);
    const temporaryName = `E2E Owner ${Date.now()}`;

    try {
      await fullName.fill(temporaryName);
      const patch = owner1Page.waitForResponse((response) =>
        response.request().method() === 'PATCH' && new URL(response.url()).pathname === '/users/me',
      );
      await owner1Page.getByRole('button', { name: 'Save changes' }).click();
      expect((await patch).status()).toBe(200);
      await expect(owner1Page.getByRole('status').getByText('Profile updated successfully.')).toBeVisible();
      await owner1Page.reload();
      await expect(profile.fullNameInput()).toHaveValue(temporaryName);
    } finally {
      const currentName = await profile.fullNameInput().inputValue().catch(() => originalName);
      if (currentName !== originalName) {
        await profile.fullNameInput().fill(originalName);
        const restore = owner1Page.waitForResponse((response) =>
          response.request().method() === 'PATCH' && new URL(response.url()).pathname === '/users/me',
        );
        await owner1Page.getByRole('button', { name: 'Save changes' }).click();
        expect((await restore).status()).toBe(200);
        await expect(profile.fullNameInput()).toHaveValue(originalName);
      }
    }
  });
});
