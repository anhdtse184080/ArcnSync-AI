// No '@/' imports here: unit-tested with node --test (movedDrafts.test.ts).
import { t } from '../../i18n/index.ts';

/**
 * One room's drafts the backend moved with a room assignment (PUT /projects/:id/room-assignments `movedDrafts`):
 * Member → Member they go to the new Member; unassign or take over, to the Lead.
 */
export interface MovedDrafts {
  roomId: string;
  fromDesignerId: string;
  toDesignerId: string;
  count: number;
}

/** Total drafts moved to each designer, in the order they first appear; designers with 0 are left out. */
export function movedDraftsByTarget(moved: readonly MovedDrafts[] | null | undefined): { toDesignerId: string; count: number }[] {
  const totals = new Map<string, number>();
  for (const m of moved ?? []) if (m.count > 0) totals.set(m.toDesignerId, (totals.get(m.toDesignerId) ?? 0) + m.count);
  return [...totals].map(([toDesignerId, count]) => ({ toDesignerId, count }));
}

/**
 * "Moved 2 drafts to An" per designer who received drafts; [] when nothing moved. The Lead (`leadId`) reads
 * "the Lead"; an id `nameOf` doesn't know is shown as is.
 */
export function movedDraftsMessages(
  moved: readonly MovedDrafts[] | null | undefined,
  nameOf: (id: string) => string | undefined,
  leadId: string | null | undefined,
): string[] {
  return movedDraftsByTarget(moved).map(({ toDesignerId, count }) =>
    t('team.movedDrafts', { n: count, name: toDesignerId === leadId ? t('team.theLead') : nameOf(toDesignerId) ?? toDesignerId }));
}
