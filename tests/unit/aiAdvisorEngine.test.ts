import { describe, expect, it } from 'vitest';
import {
  APPROVED_AI_CAPABILITIES,
  aiRecommendationSchema,
  canExecuteOwnerAction,
} from '../../shared/ai/aiAdvisorEngine.js';

describe('AI Business Advisor Engine (20 Capabilities)', () => {
  it('defines all 20 approved AI capabilities', () => {
    expect(APPROVED_AI_CAPABILITIES).toHaveLength(20);
  });

  it('validates structured AI recommendations and owner approval gate', () => {
    const valid = aiRecommendationSchema.safeParse({
      id: 'rec-1',
      capabilityId: 'AI01',
      evidence: 'Observed 15% drop in morning filter coffee sales.',
      source: 'baanusiv-ui/paanagam-ai-pos',
      timestamp: '2026-12-27T10:00:00.000Z',
      priority: 'high',
      confidence: 0.85,
      businessImpact: 'Potential ₹1,200/day recovery',
      recommendedAction: 'Review morning shift staffing.',
      dataLimitations: 'None',
      approvalRequired: true,
    });
    expect(valid.success).toBe(true);

    expect(canExecuteOwnerAction('pending_review', true)).toBe(false);
    expect(canExecuteOwnerAction('rejected', true)).toBe(false);
    expect(canExecuteOwnerAction('approved', true)).toBe(true);
  });
});
