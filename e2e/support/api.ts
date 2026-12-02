import type { APIRequestContext, Browser, BrowserContext } from '@playwright/test';
import { env, type TestRole, credentials } from './env.js';
import { paceAuthLogin } from './auth-pacing.js';

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string; fullName: string; role: string; status?: string };
}

export async function apiPost(path: string, body?: unknown, token?: string): Promise<Response> {
  if (path === '/auth/login') await paceAuthLogin();
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetchResponse(path, { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers });
}

export async function apiGet(path: string, token?: string): Promise<Response> {
  return fetchResponse(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
}

export async function apiPatch(path: string, body: unknown, token: string): Promise<Response> {
  return fetchResponse(path, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function fetchResponse(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(new URL(path, env.apiURL), init);
}

export async function loginApi(role: TestRole, account: { email: string; password: string } = credentials(role)): Promise<LoginResult> {
  await paceAuthLogin();
  const response = await fetch(new URL('/auth/login', env.apiURL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(account),
  });
  if (!response.ok) throw new Error(`API login failed for role ${role}: HTTP ${response.status}`);
  return response.json() as Promise<LoginResult>;
}

export async function loginWithRequest(request: APIRequestContext, role: TestRole): Promise<LoginResult> {
  await paceAuthLogin();
  const response = await request.post('/auth/login', { data: credentials(role) });
  if (!response.ok()) throw new Error(`API login failed for role ${role}: HTTP ${response.status()}`);
  return response.json() as Promise<LoginResult>;
}

const roleMap: Record<string, TestRole> = {
  CUSTOMER: 'homeowner', HOMEOWNER: 'homeowner', ADMIN: 'admin', STAFF: 'staff', DESIGNER: 'designer', SUPPLIER: 'supplier',
};

export async function injectSession(context: BrowserContext, session: LoginResult, remember = true): Promise<void> {
  const role = roleMap[session.user.role.toUpperCase()];
  if (!role) throw new Error(`Unsupported role returned by login API: ${session.user.role}`);
  const data = {
    id: session.user.id,
    name: session.user.fullName,
    email: session.user.email,
    role,
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
  };
  await context.addInitScript(({ data, persistent }) => {
    const target = persistent ? localStorage : sessionStorage;
    const other = persistent ? sessionStorage : localStorage;
    for (const storage of [target, other]) {
      storage.removeItem('archsync-auth-session');
      storage.removeItem('archsync-access-token');
      storage.removeItem('archsync-refresh-token');
    }
    target.setItem('archsync-access-token', data.accessToken);
    target.setItem('archsync-refresh-token', data.refreshToken);
    target.setItem('archsync-auth-session', JSON.stringify({
      id: data.id,
      name: data.name,
      email: data.email,
      role: data.role,
    }));
  }, { data, persistent: remember });
  for (const page of context.pages()) {
    if (new URL(page.url()).origin === new URL(env.baseURL).origin) {
      await page.evaluate(({ sessionData, persistent }) => {
        const target = persistent ? localStorage : sessionStorage;
        const other = persistent ? sessionStorage : localStorage;
        for (const storage of [target, other]) {
          storage.removeItem('archsync-auth-session');
          storage.removeItem('archsync-access-token');
          storage.removeItem('archsync-refresh-token');
        }
        target.setItem('archsync-access-token', sessionData.accessToken);
        target.setItem('archsync-refresh-token', sessionData.refreshToken);
        target.setItem('archsync-auth-session', JSON.stringify({
          id: sessionData.id,
          name: sessionData.name,
          email: sessionData.email,
          role: sessionData.role,
        }));
      }, { sessionData: data, persistent: remember });
    }
  }
}

export async function authenticatedPage(browser: Browser, role: TestRole, remember = true) {
  const context = await browser.newContext();
  const session = await loginApi(role);
  await injectSession(context, session, remember);
  return { context, page: await context.newPage(), session };
}
