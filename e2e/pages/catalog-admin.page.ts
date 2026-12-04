import { expect, type Locator, type Page } from '@playwright/test';

export class SupplierCatalogPage {
  constructor(readonly page: Page) {}
  async open(): Promise<void> {
    await this.page.goto('/supplier-catalog');
    await expect(this.page.getByRole('heading', { name: /products/i }).first()).toBeVisible();
    await expect(this.page.getByRole('heading', { name: 'Product catalog' })).toBeVisible();
  }
  async search(query: string): Promise<Locator> {
    await this.page.getByRole('textbox', { name: /search by name or sku/i }).fill(query);
    // The product cell now also shows the block code under the name, so match the row's name button.
    const row = this.page.getByRole('row').filter({ has: this.page.getByRole('button', { name: query, exact: true }) }).first();
    await expect(row).toBeVisible();
    return row;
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
  // The label text is now "Price*" (unit moved to its own field); match the spinbutton's accessible name.
  price(): Locator { return this.page.getByRole('spinbutton', { name: 'Price', exact: true }); }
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
    // The product cell shows more than the name (image, supplier details), so match the row by text.
    const row = this.page.getByRole('row').filter({ hasText: query }).first();
    await expect(row).toBeVisible();
    return row;
  }
}

export class AdminKnowledgePage {
  constructor(readonly page: Page) {}
  async open(): Promise<void> {
    await this.page.goto('/admin/ai-knowledge');
    await expect(this.page.getByRole('heading', { name: 'AI knowledge index' })).toBeVisible();
  }
}
