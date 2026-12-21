/**
 * The allocation decision as a pure function: no database, no clock, no random
 * numbers. The transaction in lead-distribution.ts supplies locked rows.
 */
export const PROVIDERS_PER_LEAD = 3;

export interface Candidate {
  providerId: number;
  name: string;
  isMandatory: boolean;
  isActive: boolean;
  remainingQuota: number;
}

export type Decision =
  | { allocated: true; providerIds: number[]; nextIndex: number }
  | { allocated: false; reason: string };

const eligible = (c: Candidate) => c.isActive && c.remainingQuota > 0;

/** `candidates` must be in rotation order. `nextIndex` is the saved cursor. */
export function decideAllocation(
  serviceName: string,
  candidates: Candidate[],
  nextIndex: number,
): Decision {
  const mandatory = candidates.filter((c) => c.isMandatory);
  const optional = candidates.filter((c) => !c.isMandatory);

  // A mandatory provider is never substituted: the lead waits instead.
  const blockers = mandatory
    .filter((c) => !eligible(c))
    .map((c) =>
      c.isActive ? `${c.name} has exhausted its monthly quota.` : `${c.name} is inactive.`,
    );
  if (blockers.length > 0) return { allocated: false, reason: blockers.join(" ") };

  const needed = PROVIDERS_PER_LEAD - mandatory.length;
  const chosen: number[] = [];
  let cursor = nextIndex;

  // Walk the ring once from the cursor, skipping providers that cannot take a lead.
  for (let step = 0; step < optional.length && chosen.length < needed; step++) {
    const index = (nextIndex + step) % optional.length;
    if (!eligible(optional[index])) continue;
    chosen.push(optional[index].providerId);
    cursor = (index + 1) % optional.length;
  }

  if (mandatory.length === 0 || chosen.length !== needed) {
    return { allocated: false, reason: `Insufficient eligible providers for ${serviceName}.` };
  }
  return {
    allocated: true,
    providerIds: [...mandatory.map((c) => c.providerId), ...chosen],
    nextIndex: cursor,
  };
}
