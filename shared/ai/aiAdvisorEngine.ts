import { z } from 'zod';

export const APPROVED_AI_CAPABILITIES = [
  { id: 'AI01', name: 'Daily Executive Analysis' },
  { id: 'AI02', name: 'Revenue Forecasting' },
  { id: 'AI03', name: 'Profitability Analysis' },
  { id: 'AI04', name: 'Expense Optimization' },
  { id: 'AI05', name: 'Break-Even Intelligence' },
  { id: 'AI06', name: 'Demand Forecasting' },
  { id: 'AI07', name: 'Inventory Reorder Recommendations' },
  { id: 'AI08', name: 'Wastage Reduction' },
  { id: 'AI09', name: 'Recipe Costing Optimization' },
  { id: 'AI10', name: 'Staff Productivity Analysis' },
  { id: 'AI11', name: 'Customer Segmentation' },
  { id: 'AI12', name: 'Customer Retention' },
  { id: 'AI13', name: 'Marketing Performance' },
  { id: 'AI14', name: 'Content Generation' },
  { id: 'AI15', name: 'Competitor Intelligence' },
  { id: 'AI16', name: '19 Digital Growth Disciplines' },
  { id: 'AI17', name: 'WhatsApp Reply Intelligence' },
  { id: 'AI18', name: 'Business Anomaly Detection' },
  { id: 'AI19', name: 'Automated Reports & Alerts' },
  { id: 'AI20', name: 'Prioritized Owner Action Plans' },
] as const;

export const aiRecommendationSchema = z.object({
  id: z.string().min(1),
  capabilityId: z.string().min(1),
  evidence: z.string().min(1),
  source: z.string().min(1),
  timestamp: z.string().datetime(),
  priority: z.enum(['low', 'medium', 'high', 'critical']),
  confidence: z.number().min(0).max(1),
  businessImpact: z.string().min(1),
  recommendedAction: z.string().min(1),
  dataLimitations: z.string(),
  approvalRequired: z.boolean(),
});

export type ActionStatus =
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'scheduled'
  | 'executed'
  | 'failed';

export function canExecuteOwnerAction(status: ActionStatus, approvalRequired: boolean): boolean {
  if (!approvalRequired) return status === 'scheduled' || status === 'approved';
  return status === 'approved' || status === 'scheduled';
}
