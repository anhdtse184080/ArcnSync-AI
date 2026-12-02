import { test as base, expect } from '@playwright/test';
import { authenticatedPage, type LoginResult } from './api.js';
import type { TestRole } from './env.js';

type Fixtures = {
  rolePage: (role: TestRole) => Promise<{ page: import('@playwright/test').Page; session: LoginResult; close: () => Promise<void> }>;
};

export const test = base.extend<Fixtures>({
  rolePage: async ({ browser }, use) => {
    const opened: Array<{ context: import('@playwright/test').BrowserContext }> = [];
    await use(async (role) => {
      const session = await authenticatedPage(browser, role);
      opened.push({ context: session.context });
      return {
        page: session.page,
        session: session.session,
        close: () => session.context.close(),
      };
    });
    await Promise.all(opened.map(({ context }) => context.close()));
  },
});

export { expect };
