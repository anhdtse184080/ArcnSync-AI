import { expect, type Page } from '@playwright/test';
import { paceAuthLogin } from '../support/auth-pacing.js';

export class AuthPage {
  constructor(readonly page: Page) {}

  async openLogin(): Promise<void> { await this.page.goto('/login'); }
  async openSignup(): Promise<void> { await this.page.goto('/signup'); }

  async login(email: string, password: string, remember = false): Promise<void> {
    await this.openLogin();
    await this.page.locator('#login-email').fill(email);
    await this.page.locator('#login-password').fill(password);
    if (remember) await this.page.locator('#login-remember-me').check();
    await paceAuthLogin();
    await this.page.getByRole('button', { name: 'Login', exact: true }).click();
  }

  async signup(input: { fullName: string; email: string; phone: string; password: string }): Promise<void> {
    await this.openSignup();
    await this.page.locator('#signup-full-name').fill(input.fullName);
    await this.page.locator('#signup-email').fill(input.email);
    await this.page.locator('#signup-phone').fill(input.phone);
    await this.page.locator('#signup-password').fill(input.password);
    await this.page.locator('#signup-confirm-password').fill(input.password);
    await this.page.locator('#signup-terms').check();
    await this.page.getByRole('button', { name: 'Create Account' }).click();
  }

  async logout(): Promise<void> {
    const accountMenu = this.page.getByRole('button', { name: 'Open account menu' });
    await expect(accountMenu).toBeVisible();
    await accountMenu.click();
    await expect(this.page.getByTestId('logout-button')).toBeVisible();
    await this.page.getByTestId('logout-button').click();
    await this.page.waitForURL((url) => url.pathname === '/login', { timeout: 30_000 });
  }
}
