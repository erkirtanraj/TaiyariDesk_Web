export interface InstructorRevenueSplit {
  grossPaise: number;
  platformFeePaise: number;
  instructorNetPaise: number;
  revenueShareBps: number;
}

/** Calculate a deterministic revenue split using integer paise and a bounded basis-point share. */
export function calculateInstructorRevenueSplit(grossPaise: number, revenueShareBps: number): InstructorRevenueSplit {
  if (!Number.isSafeInteger(grossPaise) || grossPaise < 0) throw new Error('Gross amount must be a non-negative safe integer in paise.');
  if (!Number.isSafeInteger(revenueShareBps) || revenueShareBps < 0 || revenueShareBps > 10000) {
    throw new Error('Revenue share must be between 0 and 10000 basis points.');
  }
  const instructorNetPaise = Math.floor((grossPaise * revenueShareBps) / 10000);
  return {
    grossPaise,
    platformFeePaise: grossPaise - instructorNetPaise,
    instructorNetPaise,
    revenueShareBps,
  };
}

export function isPayoutEligible(availablePaise: number, minimumPaise: number): boolean {
  return Number.isSafeInteger(availablePaise) && Number.isSafeInteger(minimumPaise)
    && availablePaise > 0 && minimumPaise > 0 && availablePaise >= minimumPaise;
}

export function validatePayoutSettlement(params: {
  payoutAmountPaise: number;
  ledgerAmountPaise: number;
  status: string;
  reference: string;
}): { valid: boolean; reason?: string } {
  if (!['pending', 'approved', 'requested'].includes(params.status)) return { valid: false, reason: 'Only pending or approved payouts can be settled.' };
  if (!Number.isSafeInteger(params.payoutAmountPaise) || params.payoutAmountPaise <= 0
    || params.ledgerAmountPaise !== params.payoutAmountPaise) {
    return { valid: false, reason: 'Payout ledger total does not match the payout amount.' };
  }
  if (!params.reference.trim() || params.reference.length > 120) {
    return { valid: false, reason: 'A valid transfer reference is required.' };
  }
  return { valid: true };
}
