import type { QuotationSummary } from './quotationApi';

type Q = Pick<QuotationSummary, 'status'> & Pick<Partial<QuotationSummary>, 'cancelReason'>;

/** The homeowner went back to the layout, which cancelled this quotation. A missing field (older backend) means no. */
export const cancelledByReopen = (q: Pick<Partial<QuotationSummary>, 'cancelReason'>) => q.cancelReason === 'LAYOUT_REOPENED';

/** Status chip value: "Cancelled" after a reopen, "Expired" past its date, otherwise the status itself. */
export const quotationChipValue = (q: Q, expired = false): string => (cancelledByReopen(q) ? 'CANCELLED' : expired ? 'EXPIRED' : q.status);

/** i18n key of the line explaining why the quotation stopped (same text for every role after a reopen); null when nothing to say. */
export function changeNoteKey(q: Q, homeowner: boolean): string | null {
  if (cancelledByReopen(q)) return 'quotation.cancelledByReopen';
  if (q.status === 'CHANGES_REQUESTED') return homeowner ? 'quotation.changesRequestedHomeowner' : 'quotation.changesRequestedTeam';
  return null;
}
