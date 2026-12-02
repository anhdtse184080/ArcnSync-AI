import { expect, type Locator, type Page } from '@playwright/test';

/** Page helpers for the real design workspace and quotation routes. */
export class DesignPage {
  constructor(readonly page: Page) {}

  async openWorkspace(projectId: string): Promise<void> {
    await this.page.goto(`/projects/${projectId}/workspace`);
  }

  /** Version list rendered by WorkspacePage; wait for its visible heading before returning. */
  async versionList(): Promise<Locator> {
    const heading = this.page.getByRole('heading', { name: /versions|phiên bản/i }).first();
    await expect(heading).toBeVisible();
    return this.page.locator('section').filter({ has: heading }).first();
  }

  /** Open Comments and locate a thread by its visible text in the Details panel. */
  async commentList(commentText: string): Promise<Locator> {
    const commentsTab = this.page.getByRole('tab', { name: /comments|bình luận/i }).first();
    try {
      await commentsTab.waitFor({ state: 'visible', timeout: 10_000 });
    } catch {
      const commentsButton = this.page.getByRole('button', { name: /comments|bình luận/i }).first();
      await expect(commentsButton).toBeVisible();
      await commentsButton.click();
      await expect(commentsTab).toBeVisible();
    }
    if (!(await commentsTab.getAttribute('aria-selected').catch(() => null)) ||
        (await commentsTab.getAttribute('aria-selected')) !== 'true') {
      await commentsTab.click();
    }
    return this.page.getByText(commentText, { exact: true });
  }

  async addComment(text: string): Promise<void> {
    const panelButton = this.page.getByRole('button', { name: /^comments$|^bình luận$/i }).first();
    if (await panelButton.isVisible().catch(() => false)) await panelButton.click();
    const commentsTab = this.page.getByRole('tab', { name: /^comments$|^bình luận$/i }).first();
    if (await commentsTab.isVisible().catch(() => false)) await commentsTab.click();
    const input = this.page.getByPlaceholder(/write your comment|viết bình luận|bình luận/i).first();
    await expect(input).toBeVisible();
    await input.fill(text);
    const send = this.page.getByRole('button', { name: /^(send|gửi)$/i }).last();
    await expect(send).toBeEnabled();
    await send.click();
    await expect(await this.commentList(text)).toBeVisible();
  }

  async openQuotation(projectId: string): Promise<void> {
    await this.page.goto(`/projects/${projectId}/quotation`);
  }

  /** The quotation page exposes the quotation status chip or an empty-state message. */
  async quotationStatus(): Promise<Locator> {
    const status = this.page.getByText(/draft|sent|accepted|changes requested|chưa có báo giá|chưa đến giai đoạn báo giá|quotation/i).first();
    await expect(status).toBeVisible();
    return status;
  }
}
