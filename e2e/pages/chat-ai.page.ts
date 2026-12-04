import { expect, type Page } from '@playwright/test';

export class ChatAiPage {
  constructor(private readonly page: Page) {}

  async open(projectId: string): Promise<void> {
    await this.page.goto(`/projects/${encodeURIComponent(projectId)}/ai`);
    await expect(this.page.getByRole('heading', { name: /ai project assistant/i })).toBeVisible();
  }

  async startConversation(): Promise<void> {
    const input = this.page.getByLabel(/ask the project ai/i);
    if (!(await input.isVisible().catch(() => false))) {
      // The page shows both a header "New chat" button and an empty-state "Start a conversation" button.
      await this.page.getByRole('button', { name: /new chat|start a conversation/i }).first().click();
    }
    await expect(input).toBeVisible();
  }

  questionInput() {
    return this.page.getByLabel(/ask the project ai/i);
  }

  sendButton() {
    return this.page.getByRole('button', { name: /send question/i });
  }

  assistantReplies() {
    // Messages are rendered as articles; customer messages use the reverse-row class.
    return this.page.locator('article:not(.flex-row-reverse)');
  }

  errorAlert() {
    return this.page.getByRole('alert');
  }
}

export class ChatPage {
  constructor(private readonly page: Page) {}

  async openMessages(conversationId?: string): Promise<void> {
    const query = conversationId ? `?c=${encodeURIComponent(conversationId)}` : '';
    await this.page.goto(`/messages${query}`);
    await expect(this.page.getByRole('heading', { name: /messages/i }).first()).toBeVisible();
  }

  async openContacts(): Promise<void> {
    await this.page.getByRole('button', { name: /new message/i }).click();
    await expect(this.page.getByRole('heading', { name: /contacts/i })).toBeVisible();
  }

  async openContact(fullName: string): Promise<void> {
    await this.page.getByRole('button', { name: new RegExp(fullName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).click();
  }

  messageThread() {
    return this.page.getByRole('log', { name: /^messages$/i });
  }

  messageInput() {
    return this.page.getByRole('textbox', { name: /^message$/i });
  }

  sendMessageButton() {
    return this.page.getByRole('button', { name: /^send$/i });
  }

  videoCallButton() {
    return this.page.getByRole('button', { name: /start a video call/i });
  }

  videoCallDialog() {
    return this.page.getByRole('dialog', { name: /video call/i });
  }
}
