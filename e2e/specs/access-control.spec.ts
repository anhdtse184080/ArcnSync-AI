import { test, expect } from '@playwright/test';
import { loginApi, injectSession } from '../support/api.js';
import { env, type TestRole } from '../support/env.js';

const routes = [
  { path: '/staff/projects', allowed: ['staff', 'admin'] },
  { path: '/staff/projects/new', allowed: ['staff', 'admin'] },
  { path: '/staff-apartments', allowed: ['staff'] },
  { path: '/admin-users', allowed: ['admin'] },
  { path: '/admin/categories', allowed: ['admin'] },
  { path: '/supplier-dashboard', allowed: ['supplier'] },
  { path: '/designer-catalog', allowed: ['designer'] },
  { path: '/homeowner/projects', allowed: ['homeowner'] },
  { path: '/homeowner/payments', allowed: ['homeowner'] },
  { path: '/payments/history', allowed: ['homeowner', 'staff', 'admin'] },
  { path: '/reviews', allowed: ['staff', 'designer', 'admin'] },
  { path: '/messages', allowed: ['homeowner', 'staff', 'designer', 'supplier'] },
  { path: '/projects/00000000-0000-4000-8000-000000000001/workspace', allowed: ['homeowner', 'staff', 'designer', 'admin'] },
  { path: '/settings', allowed: ['homeowner', 'staff', 'designer', 'supplier', 'admin'] },
] as const;
const roles: TestRole[] = ['homeowner', 'staff', 'designer', 'supplier', 'admin'];
const defaultPath: Record<TestRole, string> = { homeowner: '/homeowner/projects', staff: '/staff/projects', designer: '/designer/projects', supplier: '/supplier-dashboard', admin: '/admin-dashboard' };

test('unauthenticated visitors are redirected from every protected route', async ({ page }) => {
  page.setDefaultNavigationTimeout(30_000);
  for (const route of routes) {
    await page.goto(route.path);
    await page.waitForURL((url) => url.pathname === '/login', { timeout: 30_000 });
  }
});

test('role × route guard matrix redirects every disallowed role to its default page', async ({ browser }) => {
  test.setTimeout(240_000);
  for (const role of roles) {
    const session = await loginApi(role);
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(30_000);
    try {
      await page.goto('/login');
      await injectSession(context, session);
      const seededRole = await page.evaluate(() => {
        try { return JSON.parse(localStorage.getItem('archsync-auth-session') ?? 'null')?.role ?? null; }
        catch { return null; }
      });
      expect(seededRole).toBe(role);
      for (const route of routes) {
        if ((route.allowed as readonly string[]).includes(role)) continue;
        await page.goto(route.path);
        const expected = defaultPath[role];
        await page.waitForURL((url) => url.pathname === expected, { timeout: 30_000 });
        console.log(`[route-guard] role=${role} route=${route.path} actual=${new URL(page.url()).pathname} expected=${expected}`);
      }
    } finally {
      await context.close();
    }
  }
});

test('BE rejects unauthenticated and forbidden role requests @api-only', async ({ request }) => {
  const reportStatus = (role: string, endpoint: string, actual: number, expected: number) => {
    console.log(`[BE authorization] role=${role} GET ${endpoint} actual=${actual} expected=${expected}`);
    expect(actual, `${role} GET ${endpoint} should return ${expected}`).toBe(expected);
  };
  const unauthenticated = await request.get(`${env.apiURL}/projects`);
  reportStatus('unauthenticated', '/projects', unauthenticated.status(), 401);

  const supplier = await loginApi('supplier');
  const supplierProjects = await request.get(`${env.apiURL}/projects`, { headers: { Authorization: `Bearer ${supplier.accessToken}` } });
  reportStatus('SUPPLIER', '/projects', supplierProjects.status(), 403);

  const designer = await loginApi('designer');
  const designerPayments = await request.get(`${env.apiURL}/payment-transactions`, { headers: { Authorization: `Bearer ${designer.accessToken}` } });
  reportStatus('DESIGNER', '/payment-transactions', designerPayments.status(), 403);

  const admin = await loginApi('admin');
  const adminChat = await request.get(`${env.apiURL}/chat-contacts`, { headers: { Authorization: `Bearer ${admin.accessToken}` } });
  reportStatus('ADMIN', '/chat-contacts', adminChat.status(), 403);
});
