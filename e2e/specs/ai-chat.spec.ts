import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { apiPost, injectSession, loginApi, type LoginResult } from '../support/api.js';
import { env } from '../support/env.js';
import { ChatAiPage } from '../pages/chat-ai.page.js';

import { DEMO_PROJECT_ID } from '../support/seed-ids.js';

const PROJECT_ID = DEMO_PROJECT_ID;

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

test.describe('Project AI chat', () => {
  test.describe.configure({ retries: 0 });

  let customerContext: BrowserContext;
  let supplier: LoginResult;
  let page: Page;
  let customer: LoginResult;

  test.beforeAll(async ({ browser }) => {
    customer = await loginSeedCustomer();
    supplier = await loginApi('supplier');
    customerContext = await browser.newContext();
    await injectSession(customerContext, customer);
    page = await customerContext.newPage();
  });

  test.afterAll(async () => {
    await customerContext?.close();
  });

  test('Customer asks the project AI one question and receives a non-empty answer', async () => {
    test.setTimeout(90_000);
    const chat = new ChatAiPage(page);
    await chat.open(PROJECT_ID);
    await chat.startConversation();

    const question = `E2E-${Date.now()} xin chào, gợi ý màu sơn phòng khách`;
    const messageResponse = page.waitForResponse((response) =>
      response.url().includes('/ai-conversations/') && response.url().endsWith('/messages') && response.request().method() === 'POST',
      { timeout: 60_000 },
    );
    await chat.questionInput().fill(question);
    await chat.sendButton().click();
    const response = await messageResponse;

    if (response.status() !== 200) {
      test.fail(true, `AI message endpoint returned HTTP ${response.status()}; AI service is unavailable or rejected the request`);
      await expect(chat.assistantReplies().nth(0)).toBeVisible({ timeout: 60_000 });
    }

    const outcome = await Promise.race([
      chat.assistantReplies().nth(0).waitFor({ state: 'visible', timeout: 60_000 }).then(() => 'answer' as const),
      chat.errorAlert().waitFor({ state: 'visible', timeout: 60_000 }).then(() => 'error' as const),
    ]);
    if (outcome === 'error') {
      const message = (await chat.errorAlert().innerText()).trim();
      test.fail(true, `AI backend/UI returned an error after the message request: ${message}`);
      await expect(chat.assistantReplies().nth(0)).toBeVisible({ timeout: 60_000 });
    }

    await expect(chat.assistantReplies().nth(0)).toContainText(/\S/);
    await expect(chat.errorAlert()).toHaveCount(0);
  });

  test('Supplier cannot create an AI conversation for the project @api-only', async ({ request }) => {
    const response = await request.post(new URL(`/projects/${PROJECT_ID}/ai-conversations`, env.apiURL).toString(), {
      headers: { Authorization: `Bearer ${supplier.accessToken}` },
    });
    expect([401, 403]).toContain(response.status());
  });
});
