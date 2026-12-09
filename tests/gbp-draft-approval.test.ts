import assert from 'node:assert/strict';
import test from 'node:test';
import type { GrowthContentQueueItem } from '../src/services/digital-growth-engine.ts';
import {
  DRAFT_APPROVAL_TTL_MS,
  DRAFT_CODE_ALPHABET,
  DRAFT_CODE_LENGTH,
  draftBlockReason,
  formatDraftMessage,
  generateApprovalCode,
  handleOwnerDraftReply,
  parseOwnerCommand,
  sendDraftToOwner,
  toTemplateParams,
  type DraftPublisher,
  type DraftStore,
  type WhatsAppSender,
} from '../src/services/gbp-draft-approval.ts';

const OWNER = '+1 555 010 0199'; // fake number for tests
const OWNER_DIGITS = '15550100199';
const BEFORE_REVEAL = new Date('2026-12-09T06:00:00Z');
const AFTER_REVEAL = new Date('2026-12-27T06:00:00Z');

function makeDraft(overrides: Partial<GrowthContentQueueItem> = {}): GrowthContentQueueItem {
  return {
    id: 'draft-1',
    outletId: 'paanagam',
    kind: 'social_post',
    channel: 'google_business',
    language: 'tanglish',
    title: 'Countdown',
    captionOrBody: '18 நாள் மட்டுமே! Filter coffee waiting for you.',
    hashtags: [],
    approvalStatus: 'pending_human_approval',
    requiresHumanApproval: true,
    approvedByUid: null,
    approvedAt: null,
    rejectionReason: null,
    generatedByModel: 'test',
    createdAt: '2026-12-09T00:00:00Z',
    updatedAt: '2026-12-09T00:00:00Z',
    ...overrides,
  } as GrowthContentQueueItem;
}

function makeStore(initial: GrowthContentQueueItem[]) {
  const items = new Map(initial.map((item) => [item.id, item]));
  const store: DraftStore = {
    list: async () => Array.from(items.values()),
    save: async (item) => {
      items.set(item.id, item);
    },
  };
  return { store, items };
}

const fixedRandom = () => {
  let n = 0;
  return (max: number) => n++ % max;
};

function waitingDraft(code = 'AB3D', sentAt = BEFORE_REVEAL.toISOString(), id = 'draft-1') {
  return makeDraft({ id, whatsappApprovalCode: code, whatsappDraftSentAt: sentAt });
}

test('parses approve, reject and edit commands, with and without a code', () => {
  assert.deepEqual(parseOwnerCommand('YES'), { kind: 'approve', code: null });
  assert.deepEqual(parseOwnerCommand(' yes ab3d '), { kind: 'approve', code: 'AB3D' });
  assert.deepEqual(parseOwnerCommand('Ok.'), { kind: 'approve', code: null });
  assert.deepEqual(parseOwnerCommand('no AB3D'), { kind: 'reject', code: 'AB3D' });
  assert.deepEqual(parseOwnerCommand('skip'), { kind: 'reject', code: null });
  assert.deepEqual(parseOwnerCommand('EDIT AB3D New line\nsecond line'), {
    kind: 'edit',
    code: 'AB3D',
    text: 'New line\nsecond line',
  });
  assert.deepEqual(parseOwnerCommand('edit just new words'), { kind: 'edit', code: null, text: 'just new words' });
  assert.deepEqual(parseOwnerCommand('EDIT best coffee in town'), { kind: 'edit', code: null, text: 'best coffee in town' });
});

test('ordinary chat is not treated as a command', () => {
  for (const text of ['', '   ', 'hello', 'no thanks, what are your hours?', 'yes please book a table', 'edit', 'what is the price?']) {
    assert.equal(parseOwnerCommand(text), null, text);
  }
});

test('approval codes are unambiguous and unique', () => {
  assert.ok(/[2-9]/.test(generateApprovalCode([], fixedRandom())));
  const code = generateApprovalCode([], fixedRandom());
  assert.equal(code.length, DRAFT_CODE_LENGTH);
  for (const ch of code) assert.ok(DRAFT_CODE_ALPHABET.includes(ch));
  assert.ok(!/[01OIL]/.test(DRAFT_CODE_ALPHABET));
  const second = generateApprovalCode([code], fixedRandom());
  assert.notEqual(second, code);
  // A stuck random source that only ever produces the taken code must fail loudly, not loop forever.
  assert.throws(() => generateApprovalCode(['AAAA'], () => 0), /unique approval code/);
});

test('formats the draft message and template params without newlines', () => {
  const draft = makeDraft({ captionOrBody: 'Line one\nLine two' });
  const text = formatDraftMessage(draft, 'AB3D');
  assert.match(text, /\[AB3D\]/);
  assert.match(text, /Reply YES AB3D to publish, NO AB3D to skip, or EDIT AB3D/);
  const params = toTemplateParams(draft, 'AB3D');
  assert.equal(params[0], 'AB3D');
  assert.ok(!/[\r\n\t]/.test(params[1]));
});

test('blocks empty, over-long and embargoed post text', () => {
  assert.match(draftBlockReason('', BEFORE_REVEAL) ?? '', /empty/);
  assert.match(draftBlockReason('a'.repeat(1501), BEFORE_REVEAL) ?? '', /at most 1500/);
  assert.match(draftBlockReason('Try our Pani Puri', BEFORE_REVEAL) ?? '', /surprise/);
  assert.equal(draftBlockReason('Try our Pani Puri', AFTER_REVEAL), null);
  assert.equal(draftBlockReason('Filter coffee at 10 rupees', BEFORE_REVEAL), null);
});

test('sendDraftToOwner sends once, stores the code and skips a repeat', async () => {
  const { store, items } = makeStore([makeDraft()]);
  const sent: Array<{ to: string; text: string }> = [];
  const send: WhatsAppSender = async ({ to, text }) => {
    sent.push({ to, text });
    return { sent: true, messageId: 'wamid.1' };
  };

  const first = await sendDraftToOwner({ item: items.get('draft-1')!, ownerPhone: OWNER, store, send, now: BEFORE_REVEAL, randomInt: fixedRandom() });
  assert.equal(first.status, 'sent');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, OWNER_DIGITS);
  const stored = items.get('draft-1')!;
  assert.equal(stored.whatsappApprovalCode, first.status === 'sent' ? first.code : '');
  assert.equal(stored.whatsappDraftMessageId, 'wamid.1');
  assert.equal(stored.approvalStatus, 'pending_human_approval');

  const second = await sendDraftToOwner({ item: stored, ownerPhone: OWNER, store, send, now: BEFORE_REVEAL, randomInt: fixedRandom() });
  assert.equal(second.status, 'skipped');
  assert.equal(sent.length, 1);
});

test('sendDraftToOwner refuses embargoed text, other channels, bad numbers; failed sends are not recorded', async () => {
  const { store, items } = makeStore([makeDraft({ captionOrBody: 'Pani puri is coming' }), makeDraft({ id: 'ig', channel: 'instagram' }), makeDraft({ id: 'ok' })]);
  let sends = 0;
  const send: WhatsAppSender = async () => {
    sends += 1;
    return { sent: false, messageId: null, error: 'Meta said no' };
  };

  const embargoed = await sendDraftToOwner({ item: items.get('draft-1')!, ownerPhone: OWNER, store, send, now: BEFORE_REVEAL, randomInt: fixedRandom() });
  assert.equal(embargoed.status, 'skipped');
  const other = await sendDraftToOwner({ item: items.get('ig')!, ownerPhone: OWNER, store, send, now: BEFORE_REVEAL, randomInt: fixedRandom() });
  assert.equal(other.status, 'skipped');
  const badPhone = await sendDraftToOwner({ item: items.get('ok')!, ownerPhone: '12', store, send, now: BEFORE_REVEAL, randomInt: fixedRandom() });
  assert.equal(badPhone.status, 'failed');
  assert.equal(sends, 0);

  const failed = await sendDraftToOwner({ item: items.get('ok')!, ownerPhone: OWNER, store, send, now: BEFORE_REVEAL, randomInt: fixedRandom() });
  assert.equal(failed.status, 'failed');
  assert.equal(items.get('ok')!.whatsappApprovalCode, undefined);
});

test('messages from any other number are never handled', async () => {
  const { store, items } = makeStore([waitingDraft()]);
  const outcome = await handleOwnerDraftReply({ fromPhone: '919999999999', text: 'YES AB3D', ownerPhone: OWNER, store, publish: async () => ({ ok: true, postId: 'x' }), now: BEFORE_REVEAL });
  assert.equal(outcome.handled, false);
  assert.equal(items.get('draft-1')!.approvalStatus, 'pending_human_approval');
});

test('owner YES publishes and records the post id; a repeated YES does not publish again', async () => {
  const { store, items } = makeStore([waitingDraft()]);
  let publishes = 0;
  const publish: DraftPublisher = async () => {
    publishes += 1;
    return { ok: true, postId: 'accounts/1/locations/2/localPosts/3' };
  };
  const first = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'YES', ownerPhone: OWNER, store, publish, now: BEFORE_REVEAL });
  assert.equal(first.action, 'approved_published');
  const stored = items.get('draft-1')!;
  assert.equal(stored.approvalStatus, 'published');
  assert.equal(stored.approvedByUid, 'whatsapp_owner');
  assert.equal(stored.publishedPostIds?.google_business, 'accounts/1/locations/2/localPosts/3');

  const again = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'YES', ownerPhone: OWNER, store, publish, now: BEFORE_REVEAL });
  assert.equal(again.action, 'no_draft');
  assert.equal(publishes, 1);
});

test('approval without a publisher or with a Google error stays approved_ready and says so', async () => {
  const noPublisher = makeStore([waitingDraft()]);
  const a = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'YES AB3D', ownerPhone: OWNER, store: noPublisher.store, publish: null, now: BEFORE_REVEAL });
  assert.equal(a.action, 'approved_not_published');
  assert.match(a.replyText ?? '', /Open LocalBoost/);
  assert.equal(noPublisher.items.get('draft-1')!.approvalStatus, 'approved_ready');

  const failing = makeStore([waitingDraft()]);
  const b = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'YES', ownerPhone: OWNER, store: failing.store, publish: async () => ({ ok: false, error: 'quota exceeded' }), now: BEFORE_REVEAL });
  assert.equal(b.action, 'approved_not_published');
  assert.equal(failing.items.get('draft-1')!.approvalStatus, 'approved_ready');
  assert.equal(failing.items.get('draft-1')!.lastPublishError, 'quota exceeded');

  const throwing = makeStore([waitingDraft()]);
  const c = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'YES', ownerPhone: OWNER, store: throwing.store, publish: async () => { throw new Error('network down'); }, now: BEFORE_REVEAL });
  assert.equal(c.action, 'approved_not_published');
});

test('owner NO rejects and nothing is published', async () => {
  const { store, items } = makeStore([waitingDraft()]);
  let publishes = 0;
  const outcome = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'NO', ownerPhone: OWNER, store, publish: async () => { publishes += 1; return { ok: true, postId: 'x' }; }, now: BEFORE_REVEAL });
  assert.equal(outcome.action, 'rejected');
  assert.equal(items.get('draft-1')!.approvalStatus, 'rejected');
  assert.equal(publishes, 0);
});

test('EDIT replaces the text, keeps it pending and asks again; embargoed edits are refused', async () => {
  const { store, items } = makeStore([waitingDraft()]);
  const edited = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'EDIT AB3D Filter coffee only ₹10 on 27 Dec', ownerPhone: OWNER, store, publish: null, now: BEFORE_REVEAL });
  assert.equal(edited.action, 'edited');
  assert.equal(items.get('draft-1')!.captionOrBody, 'Filter coffee only ₹10 on 27 Dec');
  assert.equal(items.get('draft-1')!.approvalStatus, 'pending_human_approval');
  assert.match(edited.replyText ?? '', /Reply YES AB3D/);

  const blocked = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'EDIT AB3D Come try pani puri', ownerPhone: OWNER, store, publish: null, now: BEFORE_REVEAL });
  assert.equal(blocked.action, 'blocked');
  assert.equal(items.get('draft-1')!.captionOrBody, 'Filter coffee only ₹10 on 27 Dec');
});

test('an embargoed draft cannot be approved even if it reached the queue', async () => {
  const { store, items } = makeStore([makeDraft({ captionOrBody: 'Pani puri tomorrow', whatsappApprovalCode: 'AB3D', whatsappDraftSentAt: BEFORE_REVEAL.toISOString() })]);
  let publishes = 0;
  const outcome = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'YES', ownerPhone: OWNER, store, publish: async () => { publishes += 1; return { ok: true, postId: 'x' }; }, now: BEFORE_REVEAL });
  assert.equal(outcome.action, 'blocked');
  assert.equal(publishes, 0);
  assert.equal(items.get('draft-1')!.approvalStatus, 'pending_human_approval');
});

test('several waiting drafts need a code; a wrong code is reported; expired drafts are ignored', async () => {
  const { store, items } = makeStore([waitingDraft('AB3D', BEFORE_REVEAL.toISOString(), 'd1'), waitingDraft('WX7Z', BEFORE_REVEAL.toISOString(), 'd2')]);
  const ambiguous = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'YES', ownerPhone: OWNER, store, publish: null, now: BEFORE_REVEAL });
  assert.equal(ambiguous.action, 'ambiguous');
  assert.match(ambiguous.replyText ?? '', /AB3D, WX7Z/);

  const wrong = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'YES ZZ9Z', ownerPhone: OWNER, store, publish: null, now: BEFORE_REVEAL });
  assert.equal(wrong.action, 'no_draft');

  const picked = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'NO WX7Z', ownerPhone: OWNER, store, publish: null, now: BEFORE_REVEAL });
  assert.equal(picked.action, 'rejected');
  assert.equal(items.get('d2')!.approvalStatus, 'rejected');
  assert.equal(items.get('d1')!.approvalStatus, 'pending_human_approval');

  const later = new Date(BEFORE_REVEAL.getTime() + DRAFT_APPROVAL_TTL_MS + 60_000);
  const expired = await handleOwnerDraftReply({ fromPhone: OWNER_DIGITS, text: 'YES', ownerPhone: OWNER, store, publish: null, now: later });
  assert.equal(expired.action, 'no_draft');
});

// ---- Integration with the WhatsApp webhook and the Meta sender (no real network) ----
import {
  clearProcessedWhatsAppCloudMessageIds,
  processWhatsAppCloudWebhookEvent,
} from '../src/services/whatsapp-cloud-webhook.ts';
import { createWhatsAppSender, getDraftApprovalOwnerPhone } from '../src/services/gbp-draft-approval-runtime.ts';

function inboundPayload(from: string, text: string, id: string) {
  return {
    entry: [{ changes: [{ value: { metadata: { phone_number_id: '779454168588200' }, messages: [{ id, from, type: 'text', text: { body: text }, timestamp: '1' }] } }] }],
  };
}

test('webhook: owner command is answered by the approval handler and Gemini is skipped', async () => {
  clearProcessedWhatsAppCloudMessageIds();
  const sentBodies: string[] = [];
  let geminiCalls = 0;
  const result = await processWhatsAppCloudWebhookEvent({
    payload: inboundPayload(OWNER_DIGITS, 'YES', 'wamid.owner.1'),
    env: { WHATSAPP_ACCESS_TOKEN: 'fake-token' },
    generateReply: async () => {
      geminiCalls += 1;
      return 'gemini reply';
    },
    fetchImpl: (async (_url: string, init: RequestInit) => {
      sentBodies.push(JSON.parse(String(init.body)).text.body);
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.out.1' }] }), { status: 200 });
    }) as unknown as typeof fetch,
    ownerCommandHandler: async () => ({ handled: true, replyText: 'Published draft AB3D.' }),
  });
  assert.equal(result.kind, 'text_replied');
  assert.equal(geminiCalls, 0);
  assert.deepEqual(sentBodies, ['Published draft AB3D.']);
});

test('webhook: an unhandled message, or a throwing handler, falls back to the normal reply', async () => {
  for (const handler of [async () => ({ handled: false }), async () => { throw new Error('store down'); }]) {
    clearProcessedWhatsAppCloudMessageIds();
    let geminiCalls = 0;
    const result = await processWhatsAppCloudWebhookEvent({
      payload: inboundPayload('919999999999', 'what are your hours?', `wamid.cust.${geminiCalls}.${Math.random()}`),
      env: { WHATSAPP_ACCESS_TOKEN: 'fake-token' },
      generateReply: async () => {
        geminiCalls += 1;
        return 'We open 5 AM to 8 PM.';
      },
      fetchImpl: (async () => new Response(JSON.stringify({ messages: [{ id: 'wamid.out.2' }] }), { status: 200 })) as unknown as typeof fetch,
      ownerCommandHandler: handler,
    });
    assert.equal(result.kind, 'text_replied');
    assert.equal(geminiCalls, 1);
  }
});

test('sender: uses a template when configured, plain text otherwise, and never leaks the token', async () => {
  const calls: Array<Record<string, any>> = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ messages: [{ id: 'wamid.x' }] }), { status: 200 });
  }) as unknown as typeof fetch;

  const asTemplate = await createWhatsAppSender({ WHATSAPP_ACCESS_TOKEN: 't', GBP_DRAFT_TEMPLATE_NAME: 'daily_post_draft' }, fetchImpl)({ to: OWNER_DIGITS, text: 'full text', templateParams: ['AB3D', 'post body'] });
  assert.equal(asTemplate.sent, true);
  assert.equal(calls[0].type, 'template');
  assert.equal(calls[0].template.name, 'daily_post_draft');
  assert.deepEqual(calls[0].template.components[0].parameters, [{ type: 'text', text: 'AB3D' }, { type: 'text', text: 'post body' }]);

  await createWhatsAppSender({ WHATSAPP_ACCESS_TOKEN: 't' }, fetchImpl)({ to: OWNER_DIGITS, text: 'full text', templateParams: [] });
  assert.equal(calls[1].type, 'text');

  const noToken = await createWhatsAppSender({}, fetchImpl)({ to: OWNER_DIGITS, text: 'x', templateParams: [] });
  assert.equal(noToken.sent, false);

  const denied = await createWhatsAppSender({ WHATSAPP_ACCESS_TOKEN: 'secret-abc' }, (async () =>
    new Response(JSON.stringify({ error: { message: 'bad Bearer secret-abc' } }), { status: 401 })) as unknown as typeof fetch)({ to: OWNER_DIGITS, text: 'x', templateParams: [] });
  assert.equal(denied.sent, false);
  assert.ok(!String(denied.error).includes('secret-abc'));
});

test('feature is off unless a valid owner number is configured', () => {
  assert.equal(getDraftApprovalOwnerPhone({}), null);
  assert.equal(getDraftApprovalOwnerPhone({ GBP_DRAFT_APPROVAL_OWNER_WHATSAPP: '12' }), null);
  assert.equal(getDraftApprovalOwnerPhone({ GBP_DRAFT_APPROVAL_OWNER_WHATSAPP: '+1 555 010 0199' }), OWNER_DIGITS);
});
