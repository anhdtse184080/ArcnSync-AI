import { useCallback, useEffect, useRef, useState } from 'react';
import { formatMoney, t } from '@/i18n';
import { handoverApi } from '@/features/quotations/handoverApi';
import { quotationApi, todayVn } from '@/features/quotations/quotationApi';
import type { Project } from './projectApi';
import { inReview, isClosed, queued, versionUnknown } from './projectView';
import type { LatestState } from './projectView';
import { getProjectContract } from './services/contractsApi';
import { stageNext } from './stageNext';
import type { StageFacts, StageNext } from './stageNext';

type Facts = Pick<StageFacts, 'contract' | 'quotation' | 'handover'>;

/** The sentence for a stage, shared by the project page and the cards. */
export const stageText = (s: StageNext) =>
  t(`stageNext.${s.key}`, { name: s.milestone?.name ?? '', amount: s.milestone ? formatMoney(s.milestone.amount) : '' });

async function loadFacts(p: Project): Promise<Facts> {
  const contract = await queued(() => getProjectContract(p.id), 'high');
  if (p.status !== 'QUOTING') return { contract };
  const quotation = (await queued(() => quotationApi.list(p.id), 'high'))[0] ?? null;
  if (quotation?.status !== 'ACCEPTED') return { contract, quotation, handover: null };
  return { contract, quotation, handover: (await queued(() => handoverApi.get(quotation.designVersionId), 'high')).status };
}

/**
 * Next step per project for the homeowner's cards when the contract, an installment, the quotation or the handover
 * decides it (same rules as the project page). undefined = still loading; null = nothing to add, or the request failed.
 * `projects` is null for the other roles.
 */
export function useHomeownerStages(projects: Project[] | null, latest: (id: string) => LatestState | undefined) {
  const [facts, setFacts] = useState<Record<string, Facts | null>>({});
  const requested = useRef(new Set<string>());
  useEffect(() => {
    for (const p of projects ?? []) {
      if (isClosed(p.status) || p.status === 'DRAFT' || requested.current.has(p.id)) continue;
      requested.current.add(p.id);
      loadFacts(p).then(
        (f) => setFacts((x) => ({ ...x, [p.id]: f })),
        () => setFacts((x) => ({ ...x, [p.id]: null })),
      );
    }
  }, [projects]);
  return useCallback((p: Project): StageNext | null | undefined => {
    if (!projects || isClosed(p.status) || p.status === 'DRAFT') return null;
    const f = facts[p.id];
    if (!f) return f;
    const version = latest(p.id);
    return stageNext('homeowner', { status: p.status, ...f, reviewing: inReview(version) || versionUnknown(version), today: todayVn() });
  }, [projects, facts, latest]);
}

/** Where the card's button leads for a stage the homeowner has to act on. */
export const stagePath = (projectId: string, s: StageNext): string => {
  const id = encodeURIComponent(projectId);
  if (s.to === 'contract') return `/project-contract?projectId=${id}`;
  if (s.to === 'payments') return `/homeowner/payments?projectId=${id}${s.milestone ? `&milestoneId=${encodeURIComponent(s.milestone.id)}` : ''}`;
  return s.to === 'quotation' ? `/projects/${id}/quotation` : `/homeowner/projects/${id}`;
};
