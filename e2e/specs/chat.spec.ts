import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { apiGet, apiPost, injectSession, loginApi, type LoginResult } from '../support/api.js';
import { env } from '../support/env.js';
import { ChatPage } from '../pages/chat-ai.page.js';

import { DEMO_PROJECT_ID } from '../support/seed-ids.js';

const PROJECT_ID = DEMO_PROJECT_ID;
const API_MESSAGE = `E2E-${Date.now()}-api`;
const CUSTOMER_UI_MESSAGE = `E2E-${Date.now()}-customer-ui`;
const STAFF_UI_MESSAGE = `E2E-${Date.now()}-staff-ui`;

async function loginSeedCustomer(): Promise<LoginResult> {
  const email = process.env.DESIGN_CUSTOMER_EMAIL?.trim();
  const password = process.env.DESIGN_CUSTOMER_PASSWORD;
  if (!email || !password) throw new Error('Missing DESIGN_CUSTOMER_EMAIL/PASSWORD in e2e/.env.e2e');
  const response = await apiPost('/auth/login', { email, password });
  if (!response.ok) throw new Error(`Customer login failed: HTTP ${response.status}`);
  const session = await response.json() as LoginResult;
  if (session.user.email.toLowerCase() !== email.toLowerCase() || session.user.role !== 'CUSTOMER') {
    throw new Error('Seed customer login returned an unexpected account or role');
  }
  return session;
}

async function chatRequest(path: string, method: 'POST' | 'GET', token: string, body?: unknown) {
  const response = await fetch(new URL(path, env.apiURL), {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  });
  const raw = await response.text();
  let payload: unknown;
  try { payload = raw ? JSON.parse(raw) as unknown : undefined; } catch { payload = raw; }
  return { status: response.status, payload, raw };
}

function messageItems(payload: unknown): Array<{ content: string }> {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { items?: unknown }).items)) return [];
  return (payload as { items: Array<{ content: string }> }).items;
}

test.describe('Chat messaging and video call smoke', () => {
  test.describe.configure({ retries: 0 });

  let staffContext: BrowserContext;
  let customerContext: BrowserContext;
  let staffPage: Page;
  let customerPage: Page;
  let staff: LoginResult;
  let customer: LoginResult;
  let conversationId = '';

  test.beforeAll(async ({ browser }) => {
    staff = await loginApi('staff');
    customer = await loginSeedCustomer();
    staffContext = await browser.newContext();
    customerContext = await browser.newContext();
    await injectSession(staffContext, staff);
    await injectSession(customerContext, customer);
    staffPage = await staffContext.newPage();
    customerPage = await customerContext.newPage();
  });

  test.afterAll(async () => {
    await staffContext?.close();
    await customerContext?.close();
  });

  test('Customer has chat contacts; staff opens conversation, sends API message, and customer reads it @api-only', async () => {
    const contacts = await apiGet('/chat-contacts?page=1&limit=100', customer.accessToken);
    expect(contacts.status).toBe(200);
    const contactsBody = await contacts.json() as { items?: unknown[] };
    expect(contactsBody.items?.length ?? 0, 'Customer seed should have at least one chat contact').toBeGreaterThan(0);

    const opened = await chatRequest('/conversations', 'POST', staff.accessToken, { participantId: customer.user.id });
    expect([200, 201], `POST /conversations body: ${opened.raw}`).toContain(opened.status);
    const openedBody = opened.payload as { id?: string };
    expect(openedBody.id).toBeTruthy();
    conversationId = openedBody.id!;

    const sent = await chatRequest(`/conversations/${conversationId}/messages`, 'POST', staff.accessToken, { content: API_MESSAGE, projectId: PROJECT_ID });
    expect(sent.status, `POST message body: ${sent.raw}`).toBe(201);

    const read = await chatRequest(`/conversations/${conversationId}/messages`, 'GET', customer.accessToken);
    expect(read.status, `GET customer messages body: ${read.raw}`).toBe(200);
    expect(messageItems(read.payload).some((message) => message.content === API_MESSAGE)).toBe(true);
  });

  test('Customer sees the API conversation/message in UI and sends a message read by staff API', async () => {
    expect(conversationId, 'API conversation test must establish the shared conversation first').toBeTruthy();
    const page = new ChatPage(customerPage);
    await page.openMessages(conversationId);
    await expect(page.messageThread().getByText(API_MESSAGE, { exact: true })).toBeVisible();

    await page.messageInput().fill(CUSTOMER_UI_MESSAGE);
    await page.sendMessageButton().click();
    await expect(page.messageThread().getByText(CUSTOMER_UI_MESSAGE, { exact: true })).toBeVisible();

    const readByStaff = await chatRequest(`/conversations/${conversationId}/messages`, 'GET', staff.accessToken);
    expect(readByStaff.status).toBe(200);
    expect(messageItems(readByStaff.payload).some((message) => message.content === CUSTOMER_UI_MESSAGE)).toBe(true);
  });

  test('Staff UI message appears on the customer page through realtime without reload', async () => {
    test.setTimeout(60_000);
    expect(conversationId, 'API conversation test must establish the shared conversation first').toBeTruthy();
    const staffChat = new ChatPage(staffPage);
    const customerChat = new ChatPage(customerPage);
    await Promise.all([staffChat.openMessages(conversationId), customerChat.openMessages(conversationId)]);
    await expect(staffChat.messageThread().getByText(API_MESSAGE, { exact: true })).toBeVisible();
    await expect(customerChat.messageThread().getByText(API_MESSAGE, { exact: true })).toBeVisible();

    await staffChat.messageInput().fill(STAFF_UI_MESSAGE);
    await staffChat.sendMessageButton().click();
    await expect(staffChat.messageThread().getByText(STAFF_UI_MESSAGE, { exact: true })).toBeVisible();
    await expect(customerChat.messageThread().getByText(STAFF_UI_MESSAGE, { exact: true })).toBeVisible({ timeout: 15_000 });
  });

  test('Video call opens call UI with Chromium fake media devices', async () => {
    test.setTimeout(60_000);
    expect(conversationId, 'API conversation test must establish the shared conversation first').toBeTruthy();
    const fakeBrowser = await chromium.launch({
      headless: true,
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    });
    const fakeContext = await fakeBrowser.newContext({ permissions: ['camera', 'microphone'] });
    try {
      await injectSession(fakeContext, customer);
      const fakePage = await fakeContext.newPage();
      const chat = new ChatPage(fakePage);
      await chat.openMessages(conversationId);
      await expect(chat.messageThread().getByText(API_MESSAGE, { exact: true })).toBeVisible();

      const callButton = chat.videoCallButton();
      await expect(callButton).toBeVisible();
      await expect(callButton).toBeEnabled();
      await callButton.click();
      const dialog = chat.videoCallDialog();
      try {
        await expect(dialog).toBeVisible({ timeout: 15_000 });
      } finally {
        if (await dialog.isVisible().catch(() => false)) {
          await dialog.getByRole('button', { name: /cancel call|end call/i }).click();
          await expect(dialog).toBeHidden({ timeout: 10_000 });
        }
      }
    } finally {
      await fakeContext.close();
      await fakeBrowser.close();
    }
  });
});
