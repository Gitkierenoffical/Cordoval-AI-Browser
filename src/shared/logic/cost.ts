import type { CostRecord } from '../types';

export interface UsageLike {
  cost?: unknown;
  total_tokens?: unknown;
  prompt_tokens?: unknown;
  completion_tokens?: unknown;
  seconds?: unknown;
}

export function readCost(usage: UsageLike | null | undefined): CostRecord {
  if (!usage || typeof usage !== 'object') {
    return { known: false, usd: null, note: 'Cost was not available for this step.' };
  }
  const raw = usage.cost;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { known: true, usd: raw, note: '' };
  }
  if (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))) {
    return { known: true, usd: Number(raw), note: '' };
  }
  return { known: false, usd: null, note: 'Cost was not available for this step.' };
}

function knownAmount(cost: CostRecord): number {
  return cost.usd !== null && Number.isFinite(cost.usd) ? cost.usd : 0;
}

export function addCost(total: CostRecord, next: CostRecord): CostRecord {
  const started = !total.known && total.note === 'No cost yet';
  if (started) return { ...next, usd: next.usd };
  const usd = knownAmount(total) + knownAmount(next);
  if (total.known && next.known && total.usd !== null && next.usd !== null) {
    return { known: true, usd: total.usd + next.usd, note: '' };
  }
  return {
    known: false,
    usd,
    note: 'Some costs were not available, so the total may be incomplete.',
  };
}

export function formatCost(cost: CostRecord): string {
  if (!cost.known || cost.usd === null) {
    if (cost.usd !== null && cost.note) return `${cost.note} Known so far: $${cost.usd.toFixed(4)}.`;
    return cost.note || 'Cost was not available.';
  }
  if (cost.usd === 0) return '$0.00';
  if (cost.usd < 0.01) return `$${cost.usd.toFixed(6)}`;
  return `$${cost.usd.toFixed(4)}`;
}

export function wouldExceedLimit(spent: CostRecord, limitUsd: number): boolean {
  if (spent.usd === null) return false;
  return spent.usd >= limitUsd;
}

export function emptyCost(): CostRecord {
  return { known: false, usd: 0, note: 'No cost yet' };
}
