import { expect, type Locator, type Page } from '@playwright/test';

/** Page helpers for the real Project and site-survey routes (not the demo workspace). */
export class ProjectPage {
  constructor(readonly page: Page) {}

  async open(path: string): Promise<void> {
    await this.page.goto(path);
  }

  async findCustomer(email: string): Promise<void> {
    await this.page.getByLabel('Customer email').fill(email);
    await this.page.getByRole('button', { name: 'Find homeowner' }).click();
  }

  async fillProject(title: string, min = '100000000', max = '200000000'): Promise<void> {
    await this.page.getByLabel('Project name').fill(title);
    await this.page.getByLabel('Budget from (₫)').fill(min);
    await this.page.getByLabel('Budget to (₫)').fill(max);
  }

  async createProject(): Promise<void> {
    await this.page.getByRole('button', { name: 'Create project' }).click();
  }

  async openProject(title: string): Promise<void> {
    await this.page.getByRole('link', { name: title }).click();
  }

  async surveyCard(): Promise<Locator> {
    const card = this.page.locator('section').filter({ has: this.page.getByRole('heading', { name: 'Site survey' }) }).first();
    await expect(card).toBeVisible();
    return card;
  }
}
