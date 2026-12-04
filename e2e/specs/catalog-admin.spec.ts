import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { injectSession, loginApi, type LoginResult } from '../support/api.js';
import { env } from '../support/env.js';
import {
  AdminCategoriesPage,
  AdminKnowledgePage,
  AdminMasterDataPage,
  AdminProductsPage,
  SupplierCatalogPage,
  SupplierProductFormPage,
} from '../pages/catalog-admin.page.js';

const stamp = Date.now();
const productName = `E2E-${stamp}`;
const productSku = `E2E-${stamp}`;
let productId = '';

test.describe('Supplier catalog and admin read-only pages', () => {
  let supplierContext: BrowserContext;
  let adminContext: BrowserContext;
  let supplierPage: Page;
  let adminPage: Page;
  let supplier: LoginResult;
  let admin: LoginResult;
  let designer: LoginResult;

  test.beforeAll(async ({ browser }) => {
    supplier = await loginApi('supplier');
    admin = await loginApi('admin');
    designer = await loginApi('designer');
    supplierContext = await browser.newContext();
    adminContext = await browser.newContext();
    await injectSession(supplierContext, supplier);
    await injectSession(adminContext, admin);
    supplierPage = await supplierContext.newPage();
    adminPage = await adminContext.newPage();
  });

  test.afterAll(async () => {
    await supplierContext?.close();
    await adminContext?.close();
  });

  test('Supplier opens product catalog and sees the listing', async () => {
    const catalog = new SupplierCatalogPage(supplierPage);
    await catalog.open();
    // The count line changed from "Products (n)" to "n products shown · m total" (SupplierCatalog, 02-03/12).
    await expect(supplierPage.getByText(/^\d+ products shown · \d+ total$/)).toBeVisible();
    await expect(supplierPage.getByRole('table').or(supplierPage.getByText('No products yet.'))).toBeVisible();
  });

  test('Supplier creates an E2E product with a thumbnail', async () => {
    const form = new SupplierProductFormPage(supplierPage);
    await form.openNew();
    await form.name().fill(productName);
    await form.sku().fill(productSku);
    await form.price().fill('2580000');
    const category = supplierPage.getByLabel('Category');
    expect(await category.locator('option').count()).toBeGreaterThan(1);
    await category.selectOption({ index: 1 });
    await supplierPage.getByLabel('Product image').setInputFiles('e2e/test-data/survey-photo.png');

    const createdResponse = supplierPage.waitForResponse((response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/products',
    );
    await form.save(true);
    const response = await createdResponse;
    expect(response.status()).toBe(201);
    const created = await response.json() as { id: string };
    productId = created.id;

    const catalog = new SupplierCatalogPage(supplierPage);
    await catalog.open();
    await catalog.search(productName);
  });

  test('Supplier product form blocks missing required fields without creating', async () => {
    let createRequests = 0;
    supplierPage.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/products') createRequests++;
    });
    const form = new SupplierProductFormPage(supplierPage);
    await form.openNew();
    await form.save(true);
    await expect(form.name()).toHaveJSProperty('validity.valid', false);
    await expect(form.sku()).toHaveJSProperty('validity.valid', false);
    await expect(form.price()).toHaveJSProperty('validity.valid', false);
    expect(createRequests).toBe(0);
  });

  test('Supplier edits the E2E product name and price', async () => {
    expect(productId).not.toBe('');
    const form = new SupplierProductFormPage(supplierPage);
    await form.openEdit(productId);
    const updatedName = `${productName}-edited`;
    await form.name().fill(updatedName);
    await form.price().fill('2790000');
    await form.save(false);
    const catalog = new SupplierCatalogPage(supplierPage);
    await expect(supplierPage).toHaveURL(/\/supplier-catalog$/);
    await catalog.search(updatedName);
  });

  test('Admin reads categories, master data and the E2E product; Designer cannot create products', async ({ request }) => {
    const categories = new AdminCategoriesPage(adminPage);
    await categories.open();
    const categoryRows = adminPage.getByRole('row');
    const noCategories = adminPage.getByText('No categories yet. Add the first one.', { exact: true });
    await expect(categoryRows.nth(1).or(noCategories)).toBeVisible();

    const masterData = new AdminMasterDataPage(adminPage);
    await masterData.open();
    await expect(adminPage.getByRole('heading', { name: 'Design styles' })).toBeVisible();
    const stylesEmpty = adminPage.getByText(/no design styles found\./i);
    await expect(adminPage.locator('article').first().or(stylesEmpty)).toBeVisible();

    const products = new AdminProductsPage(adminPage);
    await products.open();
    await products.search(productName);

    const denied = await request.post(new URL('/products', env.apiURL).toString(), {
      headers: { Authorization: `Bearer ${designer.accessToken}` },
      data: {},
    });
    expect([401, 403]).toContain(denied.status());
  });

  test('Admin AI knowledge page shows the index list or empty state', async () => {
    const knowledge = new AdminKnowledgePage(adminPage);
    await knowledge.open();
    await expect(adminPage.getByRole('heading', { name: 'Index status' })).toBeVisible();
    const empty = adminPage.getByText('No index records were returned for this filter.', { exact: true });
    const firstDataRow = adminPage.getByRole('row').nth(1);
    await expect(empty.or(firstDataRow)).toBeVisible();
  });
});
