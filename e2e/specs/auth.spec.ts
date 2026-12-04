import { test, expect } from '@playwright/test';
import { AuthPage } from '../pages/auth.page.js';
import { env, credentials, nextAlias, timestampName, type TestRole } from '../support/env.js';
import { apiPost } from '../support/api.js';
import { MAIL_ACTION_TIMEOUT, waitForOtp } from '../support/mail.js';

const destinations: Record<TestRole, string> = {
  homeowner: '/', staff: '/', designer: '/', supplier: '/', admin: '/admin-dashboard',
};
const seedRoles: TestRole[] = ['homeowner', 'staff', 'designer', 'supplier', 'admin'];

for (const role of seedRoles) {
  test(`login succeeds for ${role}`, async ({ page }) => {
    const auth = new AuthPage(page);
    const account = credentials(role);
    await auth.login(account.email, account.password);
    await page.waitForURL((url) => url.pathname === destinations[role], { timeout: 30_000 });
  });
}

test('login validates empty and malformed fields without sending a request', async ({ page }) => {
  const auth = new AuthPage(page);
  await auth.openLogin();
  const responsePromise = page.waitForResponse((response) => response.url().endsWith('/auth/login'));
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page.getByText('Please enter your email address.')).toBeVisible();
  await expect(page.getByText('Please enter your password.')).toBeVisible();
  expect(await Promise.race([responsePromise.then(() => true), page.waitForTimeout(250).then(() => false)])).toBe(false);
  await page.locator('#login-email').fill('not-an-email');
  await page.locator('#login-password').fill('anything');
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page.getByText(/Enter a valid email address/)).toBeVisible();
});

test('wrong password shows the login error', async ({ page }) => {
  const account = credentials('staff');
  const auth = new AuthPage(page);
  await auth.login(account.email, `${account.password}-wrong`);
  await expect(page.getByTestId('login-form').locator('p[role="alert"]')).toContainText("We couldn't log you in");
  await expect(page).toHaveURL(/\/login$/);
});

test('remember me stores tokens persistently and logout clears the session', async ({ page }) => {
  const account = credentials('staff');
  const auth = new AuthPage(page);
  await auth.login(account.email, account.password, true);
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 });
  const state = await page.evaluate(() => ({
    local: ['archsync-auth-session', 'archsync-access-token', 'archsync-refresh-token'].every((key) => !!localStorage.getItem(key)),
    session: ['archsync-auth-session', 'archsync-access-token', 'archsync-refresh-token'].some((key) => !!sessionStorage.getItem(key)),
  }));
  expect(state).toEqual({ local: true, session: false });
  await auth.logout();
  const cleared = await page.evaluate(() => ['archsync-auth-session', 'archsync-access-token', 'archsync-refresh-token'].every((key) => !localStorage.getItem(key) && !sessionStorage.getItem(key)));
  expect(cleared).toBe(true);

  await auth.login(account.email, account.password, false);
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 });
  const temporary = await page.evaluate(() => ({
    session: ['archsync-auth-session', 'archsync-access-token', 'archsync-refresh-token'].every((key) => !!sessionStorage.getItem(key)),
    local: ['archsync-auth-session', 'archsync-access-token', 'archsync-refresh-token'].some((key) => !!localStorage.getItem(key)),
  }));
  expect(temporary).toEqual({ session: true, local: false });
  await auth.logout();
});

test('BE password validation is displayed when FE accepts a 6-character password @known-bug', async ({ page }) => {
  const auth = new AuthPage(page);
  await auth.openSignup();
  await page.locator('#signup-full-name').fill(timestampName());
  await page.locator('#signup-email').fill(nextAlias());
  await page.locator('#signup-phone').fill(`090${String(Date.now() % 10_000_000).padStart(7, '0')}`);
  await page.locator('#signup-password').fill('short1');
  await page.locator('#signup-confirm-password').fill('short1');
  await page.locator('#signup-terms').check();
  const response = page.waitForResponse((item) => item.url().endsWith('/auth/register'));
  await page.getByRole('button', { name: 'Create Account' }).click();
  expect((await response).status()).toBe(400);
  await expect(page.locator('form p[role="alert"]').first()).toBeVisible();
});

test('FE phone validation rejects an international number accepted by BE @known-bug', async ({ page }) => {
  const auth = new AuthPage(page);
  await auth.openSignup();
  await page.locator('#signup-full-name').fill(timestampName());
  await page.locator('#signup-email').fill(nextAlias());
  await page.locator('#signup-phone').fill('+84901234567');
  await page.locator('#signup-password').fill('E2e@Test12345');
  await page.locator('#signup-confirm-password').fill('E2e@Test12345');
  await page.locator('#signup-terms').check();
  const requestSent = page.waitForRequest((request) => request.url().endsWith('/auth/register'));
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page.getByText('Enter a 10-digit phone number starting with 0.')).toBeVisible();
  expect(await Promise.race([requestSent.then(() => true), page.waitForTimeout(250).then(() => false)])).toBe(false);
});

test('signup, wrong OTP and email OTP activation', async ({ page }) => {
  test.setTimeout(180_000);
  const alias = nextAlias();
  const sentAt = new Date();
  const auth = new AuthPage(page);
  await auth.signup({ fullName: timestampName(), email: alias, phone: `090${String(Date.now() % 10_000_000).padStart(7, '0')}`, password: 'E2e@Test12345' });
  await expect(page).toHaveURL(/\/verify-otp$/, { timeout: MAIL_ACTION_TIMEOUT });
  await expect(page.getByTestId('verify-otp-form')).toBeVisible();

  const resendButton = page.getByTestId('resend-otp');
  await expect(resendButton).toBeEnabled({ timeout: 25_000 });
  await resendButton.click();
  // FE enables resend after 20s; current BE OTP cooldown is 60s and rejects this attempt.
  await expect(page.getByRole('status').or(page.getByRole('alert')).first()).toBeVisible();

  const otp = await waitForOtp(alias, sentAt);
  await page.locator('#verify-otp').fill('000000');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByTestId('verify-otp-form').locator('p[role="alert"]')).toBeVisible();
  await page.locator('#verify-otp').fill(otp);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: 10_000 });
  await auth.login(alias, 'E2e@Test12345');
  await expect(page).toHaveURL(/\/$/);
});

test('forgot and reset password only for a fresh Gmail alias', async ({ page }) => {
  test.setTimeout(180_000);
  const alias = nextAlias();
  const pass = 'E2e@Test12345';
  const auth = new AuthPage(page);
  const registeredAt = new Date();
  await auth.signup({ fullName: timestampName(), email: alias, phone: `090${String(Date.now() % 10_000_000).padStart(7, '0')}`, password: pass });
  await expect(page).toHaveURL(/\/verify-otp$/, { timeout: MAIL_ACTION_TIMEOUT });
  const activationOtp = await waitForOtp(alias, registeredAt);
  await page.locator('#verify-otp').fill(activationOtp);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page).toHaveURL(/\/login$/);

  const requestAt = new Date();
  await page.goto('/forgot-password');
  await page.locator('#forgot-email').fill(alias);
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await expect(page.getByRole('status')).toContainText('If an account exists', { timeout: MAIL_ACTION_TIMEOUT });
  await expect(page).toHaveURL(/\/reset-password$/, { timeout: MAIL_ACTION_TIMEOUT });
  const resetOtp = await waitForOtp(alias, requestAt);
  await page.locator('#reset-otp').fill(resetOtp);
  await page.locator('#reset-new-password').fill('E2e@Changed123');
  await page.locator('#reset-confirm-password').fill('E2e@Changed123');
  await page.getByRole('button', { name: 'Reset Password' }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: MAIL_ACTION_TIMEOUT });
  await auth.login(alias, 'E2e@Changed123');
  await expect(page).toHaveURL(/\/$/);
});

test('broken access token is refreshed; invalid refresh token ends its own session', async ({ page }) => {
  test.setTimeout(180_000);
  const account = credentials('staff');
  const auth = new AuthPage(page);
  await auth.login(account.email, account.password, true);
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 });
  await page.evaluate(() => localStorage.setItem('archsync-access-token', 'invalid-access-token'));
  const firstProfileResponse = page.waitForResponse((response) => response.url().endsWith('/users/me'), { timeout: 30_000 });
  const refreshResponse = page.waitForResponse((response) => response.url().endsWith('/auth/refresh'), { timeout: 30_000 });
  const refreshedProfileResponse = page.waitForResponse((response) => response.url().endsWith('/users/me') && response.status() === 200, { timeout: 30_000 });
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: /Profile|Settings/i }).first()).toBeVisible();
  const firstProfile = await firstProfileResponse;
  const refresh = await refreshResponse;
  const refreshedProfile = await refreshedProfileResponse;
  console.log(`[token-refresh] GET /users/me initial=${firstProfile.status()}, POST /auth/refresh=${refresh.status()}, retry GET /users/me=${refreshedProfile.status()}`);
  expect(firstProfile.status()).toBe(401);
  expect(refresh.status()).toBe(200);
  const refreshed = await page.evaluate(() => localStorage.getItem('archsync-access-token'));
  expect(refreshed).not.toBe('invalid-access-token');

  const invalid = await apiPost('/auth/login', account);
  expect(invalid.ok).toBeTruthy();
  const tokens = await invalid.json() as { accessToken: string };
  await page.evaluate((accessToken) => {
    localStorage.setItem('archsync-access-token', 'invalid-access-token');
    localStorage.setItem('archsync-refresh-token', 'invalid-refresh-token');
  }, tokens.accessToken);
  await page.goto('/settings');
  await page.waitForURL((url) => url.pathname === '/login', { timeout: 30_000 });
});
