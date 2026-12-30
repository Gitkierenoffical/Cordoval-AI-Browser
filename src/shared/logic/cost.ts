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

export function addCost(total: CostRecord, next: CostRecord): CostRecord {
  if (!total.known && (total.usd === 0 || total.usd === null) && !total.note.includes('incomplete')) {
    return next;
  }
  if (!total.known || !next.known || total.usd === null || next.usd === null) {
    const usd = total.known && total.usd !== null && next.known && next.usd !== null
      ? total.usd + next.usd
      : total.usd ?? next.usd;
    return {
      known: false,
      usd: total.known || next.known ? usd : null,
      note: 'Some costs were not available, so the total may be incomplete.',
    };
  }
  return { known: true, usd: total.usd + next.usd, note: '' };
}

export function formatCost(cost: CostRecord): string {
  if (!cost.known || cost.usd === null) {
    return cost.note || 'Cost was not available.';
  }
  if (cost.usd === 0) return '$0.00';
  if (cost.usd < 0.01) return `$${cost.usd.toFixed(6)}`;
  return `$${cost.usd.toFixed(4)}`;
}

export function wouldExceedLimit(spent: CostRecord, limitUsd: number): boolean {
  if (!spent.known || spent.usd === null) return false;
  return spent.usd >= limitUsd;
}

export function emptyCost(): CostRecord {
  return { known: false, usd: 0, note: 'No cost yet' };
}
