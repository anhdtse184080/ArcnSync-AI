// No '@/' imports here: unit-tested with node --test (changeRequests.test.ts).

/**
 * Change requests the homeowner may still send on this project's quotations: `changeRequestLimit` (the contract's
 * max_revisions_per_stage) minus `changeRequestsUsed` (quotations that reached CHANGES_REQUESTED), never below 0.
 * null when the backend sent no counts (older API): then nothing is shown and nothing is blocked.
 */
export function changeRequestsLeft(q: { changeRequestsUsed?: number | null; changeRequestLimit?: number | null }): number | null {
  const used = q.changeRequestsUsed, limit = q.changeRequestLimit;
  if (typeof used !== 'number' || typeof limit !== 'number') return null;
  return Math.max(0, limit - used);
}
