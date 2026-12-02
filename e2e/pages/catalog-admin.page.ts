import { expect, type Locator, type Page } from '@playwright/test';

export class SupplierCatalogPage {
  constructor(readonly page: Page) {}
  async open(): Promise<void> {
    await this.page.goto('/supplier-catalog');
    await expect(this.page.getByRole('heading', { name: /products/i }).first()).toBeVisible();
  }
  async search(query: string): Promise<Locator> {
    await this.page.getByRole('textbox', { name: /search by name or sku/i }).fill(query);
    const cell = this.page.getByRole('cell', { name: query, exact: true }).first();
    await expect(cell).toBeVisible();
    return cell;
  }
}

export class SupplierProductFormPage {
  constructor(readonly page: Page) {}
  async openNew(): Promise<void> {
    await this.page.goto('/supplier-products/new');
    await expect(this.page.getByRole('heading', { name: 'Add product' })).toBeVisible();
  }
  async openEdit(productId: string): Promise<void> {
    await this.page.goto(`/supplier-products/${productId}/edit`);
    await expect(this.page.getByRole('heading', { name: 'Edit product' })).toBeVisible();
  }
  name(): Locator { return this.page.getByLabel('Product name'); }
  sku(): Locator { return this.page.getByLabel('SKU'); }
  price(): Locator { return this.page.getByLabel('Price (VND)'); }
  async save(create: boolean): Promise<void> {
    await this.page.getByRole('button', { name: create ? 'Create product' : 'Save changes' }).click();
  }
}

export class AdminCategoriesPage {
  constructor(readonly page: Page) {}
  async open(): Promise<void> {
    await this.page.goto('/admin/categories');
    await expect(this.page.getByRole('heading', { name: 'Product categories' })).toBeVisible();
  }
}

export class AdminMasterDataPage {
  constructor(readonly page: Page) {}
  async open(): Promise<void> {
    await this.page.goto('/admin-master-data');
    await expect(this.page.getByRole('heading', { name: 'Master data' })).toBeVisible();
  }
}

export class AdminProductsPage {
  constructor(readonly page: Page) {}
  async open(): Promise<void> {
    await this.page.goto('/admin-products');
    await expect(this.page.getByRole('heading', { name: 'Product catalog' })).toBeVisible();
  }
  async search(query: string): Promise<Locator> {
    await this.page.getByRole('textbox', { name: 'Search products' }).fill(query);
    const cell = this.page.getByRole('cell', { name: query, exact: true }).first();
    await expect(cell).toBeVisible();
    return cell;
  }
}

export class AdminKnowledgePage {
  constructor(readonly page: Page) {}
  async open(): Promise<void> {
    await this.page.goto('/admin/ai-knowledge');
    await expect(this.page.getByRole('heading', { name: 'AI knowledge index' })).toBeVisible();
  }
}
