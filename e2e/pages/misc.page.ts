import { expect, type Locator, type Page } from '@playwright/test';

export class ContactPage {
  constructor(readonly page: Page) {}

  async open(): Promise<void> {
    await this.page.goto('/contact');
  }

  async fillValidMessage(message: string): Promise<void> {
    await this.page.getByLabel('Full name').fill('E2E Contact Tester');
    await this.page.getByLabel('Email').fill('e2e-contact@example.com');
    await this.page.getByLabel('Message').fill(message);
  }

  async submit(): Promise<void> {
    await this.page.getByRole('button', { name: /send message/i }).click();
  }

}

export class InquiriesPage {
  constructor(readonly page: Page) {}

  async open(): Promise<void> {
    await this.page.goto('/staff/inquiries');
    await expect(this.page.getByRole('heading', { name: 'Inquiries' })).toBeVisible();
  }

  async search(message: string): Promise<Locator> {
    const input = this.page.getByPlaceholder(/search name, email, phone or message/i);
    await input.fill(message);
    const row = this.page.getByRole('row').filter({ hasText: message });
    await expect(row).toBeVisible();
    return row;
  }

  async openInquiry(message: string): Promise<Locator> {
    const row = await this.search(message);
    await row.click();
    const dialog = this.page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    return dialog;
  }
}

export class CustomerDirectoryPage {
  constructor(readonly page: Page) {}

  async open(): Promise<void> {
    await this.page.goto('/customers');
    await expect(this.page.getByRole('heading', { name: 'Customers' })).toBeVisible();
  }

  async searchByEmail(email: string): Promise<Locator> {
    await this.page.getByPlaceholder('Enter customer email').fill(email);
    await this.page.getByRole('button', { name: 'Search' }).click();
    const row = this.page.getByRole('row').filter({ hasText: email });
    await expect(row).toBeVisible();
    return row;
  }
}

export class ApartmentManagementPage {
  constructor(readonly page: Page) {}

  async open(path: '/staff-apartments' | '/admin-apartments' | '/homeowner-apartments'): Promise<void> {
    await this.page.goto(path);
    await expect(this.page.getByRole('heading', { name: /^(apartments|my properties)$/i })).toBeVisible();
  }

  async apartmentCard(buildingName: string): Promise<Locator> {
    const card = this.page.locator('article').filter({ hasText: buildingName }).first();
    await expect(card).toBeVisible();
    return card;
  }

  apartmentCards(): Locator {
    return this.page.locator('article');
  }
}

export class ReviewsPage {
  constructor(readonly page: Page) {}

  async open(): Promise<void> {
    await this.page.goto('/reviews');
    await expect(this.page.getByRole('heading', { name: 'Reviews' })).toBeVisible();
  }
}

export class ProfileSettingsPage {
  constructor(readonly page: Page) {}

  async open(): Promise<void> {
    await this.page.goto('/settings');
    await expect(this.page.getByRole('heading', { name: 'Profile & Settings' })).toBeVisible();
  }

  fullNameInput(): Locator {
    return this.page.getByLabel('Full name');
  }

  async saveProfile(): Promise<void> {
    await this.page.getByRole('button', { name: 'Save changes' }).click();
    await expect(this.page.getByRole('status').getByText('Profile updated successfully.')).toBeVisible();
  }
}
