export function calculateEngagementRatePercent(
  engagements: number,
  reach: number,
): number | null {
  if (!Number.isFinite(engagements) || !Number.isFinite(reach) || reach <= 0) {
    return null;
  }
  return Math.round((engagements / reach) * 10000) / 100;
}

export function calculateCpaPaise(spendPaise: number, acquisitions: number): number | null {
  if (!Number.isSafeInteger(spendPaise) || spendPaise < 0) {
    throw new Error('spendPaise must be a non-negative safe integer.');
  }
  if (!Number.isFinite(acquisitions) || acquisitions <= 0) {
    return null;
  }
  return Math.round(spendPaise / acquisitions);
}

export function calculateRoasAndRoi(
  spendPaise: number,
  attributedRevenuePaise: number,
): { roas: number | null; roiPercent: number | null } {
  if (!Number.isSafeInteger(spendPaise) || !Number.isSafeInteger(attributedRevenuePaise)) {
    throw new Error('Monetary values must be safe integers in paise.');
  }
  if (spendPaise <= 0) {
    return { roas: null, roiPercent: null };
  }
  const roas = Math.round((attributedRevenuePaise / spendPaise) * 100) / 100;
  const roiPercent = Math.round(((attributedRevenuePaise - spendPaise) / spendPaise) * 10000) / 100;
  return { roas, roiPercent };
}

export function daysUntilOpeningIst(now: Date = new Date()): number {
  const istNowStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const current = new Date(`${istNowStr}T00:00:00+05:30`).getTime();
  const opening = new Date('2026-12-27T00:00:00+05:30').getTime();
  return Math.round((opening - current) / 86400000);
}

export function canPublishContent(humanApproved: boolean): boolean {
  return humanApproved === true;
}
