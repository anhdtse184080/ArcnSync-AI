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

  /**
   * Comments live in a drawer opened from the top bar's Comments button (open by default for the homeowner).
   * The button toggles, so it is only clicked while the drawer is closed.
   */
  async openComments(): Promise<Locator> {
    const button = this.page.getByRole('button', { name: /^comments$|^bình luận$/i }).first();
    await expect(button).toBeVisible();
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const drawer = this.page.getByRole('region', { name: /^comments$|^bình luận$/i }).first();
    await expect(drawer).toBeVisible();
    return drawer;
  }

  /** Open Comments and locate a thread by its visible text in the drawer. */
  async commentList(commentText: string): Promise<Locator> {
    const drawer = await this.openComments();
    return drawer.getByText(commentText, { exact: true });
  }

  async addComment(text: string): Promise<void> {
    const drawer = await this.openComments();
    const input = drawer.getByPlaceholder(/write your comment|viết bình luận|bình luận/i).first();
    await expect(input).toBeVisible();
    await input.fill(text);
    const send = drawer.getByRole('button', { name: /^(send|gửi)$/i }).last();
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
