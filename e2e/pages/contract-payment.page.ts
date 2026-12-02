import { expect, type Page } from '@playwright/test';

export class ContractPaymentPage {
  constructor(private readonly page: Page) {}

  async openPaymentHistory(): Promise<void> {
    await this.page.goto('/payments/history');
    await expect(this.page.getByRole('heading', { name: /transaction history/i })).toBeVisible();
  }

  async openHomeownerPayments(projectId: string): Promise<void> {
    await this.page.goto(`/homeowner/payments?projectId=${encodeURIComponent(projectId)}`);
    await expect(this.page.getByRole('heading', { name: /project payments/i })).toBeVisible();
  }

  async openProjectContract(projectId: string): Promise<void> {
    await this.page.goto(`/project-contract?projectId=${encodeURIComponent(projectId)}`);
  }

  paymentHistoryEmptyState() {
    return this.page.getByText('No transactions yet.', { exact: true });
  }

  homeownerNoContractState() {
    return this.page.getByRole('heading', { name: /no contract available for this project/i });
  }

  projectContractEmptyState() {
    return this.page.getByText(/contract is not available yet/i);
  }

  projectContractHeading() {
    return this.page.getByRole('heading', { name: /^contract\s+\S+/i });
  }

  homeownerPaymentMilestonesHeading() {
    return this.page.getByRole('heading', { name: /payment milestones/i });
  }
}
