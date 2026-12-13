/** Pure classification for the operator-run retirement utility. No network or database access. */
const legacyFields = ['makeJobId', 'lastDryRunJobId', 'lastDryRunAt', 'dailyBatchIstDate'];
const nativeKinds = ['social_post', 'voice_qa', 'geo_faq', 'reply_draft', 'retention_offer_draft'];
const nativeChannels = ['instagram', 'facebook', 'google_business', 'whatsapp', 'website_faq'];

export function classifyRetiredGrowthRecord(data) {
  if (data.channel === 'make_router' || data.kind === 'make_scheduled_post') return { action: 'delete', fields: [] };
  const fields = legacyFields.filter(key => Object.prototype.hasOwnProperty.call(data, key));
  if (fields.length === 0) return null;
  if (!nativeKinds.includes(data.kind) || !nativeChannels.includes(data.channel)) return { action: 'review', fields: [] };
  return { action: 'strip_fields', fields };
}
