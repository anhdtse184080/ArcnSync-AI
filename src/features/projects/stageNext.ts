// No '@/' imports here: unit-tested with node --test (stageNext.test.ts).
import type { UserRole } from '../../types/role';
import type { ProjectStatus } from './projectApi';
import type { ContractResponse, PaymentMilestoneResponse } from './services/contractsApi';
import type { QuotationSummary } from '../quotations/quotationApi';
import type { HandoverStatus } from '../quotations/handoverApi';

type Milestone = Pick<PaymentMilestoneResponse, 'id' | 'seqNo' | 'name' | 'stageType' | 'amount' | 'status' | 'dueDate'>;

/** What the project page knows beyond the project status. undefined = not loaded (or failed), null = there is none. */
export interface StageFacts {
  status: ProjectStatus;
  contract?: (Pick<ContractResponse, 'status' | 'esignStatus' | 'unsignedFile'> & { milestones: Milestone[] }) | null;
  quotation?: Pick<QuotationSummary, 'status' | 'validUntil'> | null;
  handover?: HandoverStatus | null;
  /** A design version really is waiting for the homeowner's review. */
  reviewing?: boolean;
  lead?: boolean;
  /** YYYY-MM-DD in Vietnam */
  today: string;
}

/** key: under `stageNext` in i18n; to: where the action happens; act: this viewer has to do something. */
export interface StageNext { key: string; to: 'contract' | 'payments' | 'quotation' | 'handover' | null; act: boolean; milestone?: Milestone }

/** The installment the homeowner can pay now: the earliest one that is invoiced or overdue. */
export const payableMilestone = (contract?: { milestones: Milestone[] } | null): Milestone | null =>
  [...(contract?.milestones ?? [])].sort((a, b) => a.seqNo - b.seqNo).find((m) => m.status === 'INVOICED' || m.status === 'OVERDUE') ?? null;

/**
 * Next step that depends on the contract, its installments, the quotation or the handover. null = none of them decides
 * it: the caller falls back to the sentence for the project status and design version (projectView.nextFor).
 */
export function stageNext(role: UserRole, f: StageFacts): StageNext | null {
  const due = payableMilestone(f.contract);
  const wait = (key: string, to: StageNext['to'] = null, milestone?: Milestone): StageNext => ({ key, to, act: false, milestone });
  const act = (key: string, to: StageNext['to'], milestone?: Milestone): StageNext => ({ key, to, act: true, milestone });
  const expired = f.quotation?.status === 'SENT' && !!f.quotation.validUntil && f.quotation.validUntil < f.today;

  if (role === 'homeowner') {
    if (f.status === 'CONTRACT_PENDING') {
      if (f.contract === undefined) return null;
      if (f.contract?.status === 'DRAFT' && f.contract.esignStatus === 'AWAITING_CUSTOMER') return act('sign', 'contract');
      return due ? act('pay', 'payments', due) : wait('contractPreparing');
    }
    if (f.status === 'IN_DESIGN' || f.status === 'PRODUCT_SELECTION') return due && !f.reviewing ? act('pay', 'payments', due) : null;
    if (f.status !== 'QUOTING' || f.quotation === undefined) return null;
    if (f.quotation?.status === 'SENT') return expired ? wait('quoteExpired', 'quotation') : act('reviewQuote', 'quotation');
    if (f.handover === 'SUBMITTED') return act('reviewHandover', 'handover');
    if (due) return act('pay', 'payments', due);
    if (f.quotation?.status !== 'ACCEPTED') return wait('quotePreparing');
    return wait(f.handover === 'CHANGES_REQUESTED' ? 'handoverRevising' : 'handoverPreparing');
  }

  const staff = role === 'staff' || role === 'admin';
  if (!staff && role !== 'designer') return null;
  if (f.status === 'CONTRACT_PENDING') {
    if (!staff) return wait('waitContract');
    if (!f.contract) return null;
    if (f.contract.status === 'ACTIVE') return wait('waitDeposit', 'contract');
    if (f.contract.esignStatus === 'AWAITING_CUSTOMER') return wait('waitSignature', 'contract');
    return act(f.contract.unsignedFile ? 'sendContract' : 'uploadContract', 'contract');
  }
  // only the layout installment stops the Lead from choosing products
  if (f.status === 'PRODUCT_SELECTION' && due?.stageType === 'LAYOUT_2D') return wait('waitPayment', null, due);
  if (f.status !== 'QUOTING' || !f.quotation) return null;
  if (f.quotation.status === 'SENT') {
    if (expired && staff) return act('extendQuote', 'quotation');
    return wait(expired ? 'quoteExpiredTeam' : 'waitQuote', 'quotation');
  }
  if (f.quotation.status !== 'ACCEPTED') return null;
  if (f.handover === 'SUBMITTED') return wait('waitHandoverReview', 'handover');
  if (due) return wait('waitPayment', null, due);
  const revising = f.handover === 'CHANGES_REQUESTED';
  if (f.lead) return act(revising ? 'reviseHandover' : 'prepareHandover', 'handover');
  return wait(revising ? 'handoverRevisingTeam' : 'handoverPreparingTeam');
}
