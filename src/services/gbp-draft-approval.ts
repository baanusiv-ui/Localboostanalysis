/**
 * WhatsApp approval for Google Business Profile post drafts.
 *
 * LocalBoost already queues drafts as `pending_human_approval` and can publish a Google post, but
 * nothing asked the owner on WhatsApp. This module:
 *   1. sends a draft to the owner's WhatsApp with a short reply code,
 *   2. understands the owner's "YES / NO / EDIT" reply (from the owner's number only),
 *   3. approves and publishes, or rejects, or edits and asks again.
 *
 * Everything with side effects (sending, storage, publishing, clock, randomness) is injected so the
 * flow is unit-testable without network, secrets or real messages. The owner's phone number is
 * never stored in the repository: callers pass it from server configuration.
 */
import type { GrowthContentQueueItem } from './digital-growth-engine.ts';
import { DEFAULT_EMBARGOED_TERMS, OPENING_REVEAL_DATE_IST, findEmbargoedTerms, istDateString } from './gbp-profile-updater.ts';

export const DRAFT_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L lookalikes
export const DRAFT_CODE_LENGTH = 4;
export const DRAFT_APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;
export const GBP_POST_MAX_LENGTH = 1500;
export const WHATSAPP_APPROVAL_ACTOR = 'whatsapp_owner';

export type ApprovalDraft = GrowthContentQueueItem;

export type OwnerCommand =
  | { kind: 'approve'; code: string | null }
  | { kind: 'reject'; code: string | null }
  | { kind: 'edit'; code: string | null; text: string };

export interface DraftStore {
  /** All queue items for the outlet. The service filters. */
  list(): Promise<ApprovalDraft[]>;
  save(item: ApprovalDraft): Promise<void>;
}

export interface WhatsAppSendResult {
  sent: boolean;
  messageId: string | null;
  error?: string;
}

/** Sends `text` (and, when needed, a template built from `templateParams`) to `to`. */
export type WhatsAppSender = (params: {
  to: string;
  text: string;
  templateParams: string[];
}) => Promise<WhatsAppSendResult>;

export type DraftPublisher = (item: ApprovalDraft) => Promise<{ ok: true; postId: string } | { ok: false; error: string }>;

const APPROVE_WORDS = new Set(['yes', 'y', 'ok', 'okay', 'approve', 'publish']);
const REJECT_WORDS = new Set(['no', 'n', 'skip', 'reject', 'stop']);
// Codes always contain a digit and a letter, so ordinary four-letter words ("best", "just") are never mistaken for one.
const CODE_RE = new RegExp(`^(?=.*[2-9])(?=.*[A-Z])[${DRAFT_CODE_ALPHABET}]{${DRAFT_CODE_LENGTH}}$`, 'i');

export function normalizePhoneDigits(raw: string | null | undefined): string {
  return String(raw ?? '').replace(/\D/g, '');
}

/** Parses an owner reply. Returns null for anything that is not an approval command. */
export function parseOwnerCommand(raw: string): OwnerCommand | null {
  const text = String(raw ?? '').trim();
  if (!text || text.length > 4000) return null;
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(text);
  if (!match) return null;
  const verb = match[1].toLowerCase().replace(/[.!,]+$/, '');
  const rest = (match[2] ?? '').trim();

  if (APPROVE_WORDS.has(verb) || REJECT_WORDS.has(verb)) {
    if (rest && !CODE_RE.test(rest)) return null; // "no thanks, I was asking about hours" is not a command
    const code = rest ? rest.toUpperCase() : null;
    return APPROVE_WORDS.has(verb) ? { kind: 'approve', code } : { kind: 'reject', code };
  }

  if (verb === 'edit') {
    const parts = /^(\S+)(?:\s+([\s\S]*))?$/.exec(rest);
    if (!parts) return null;
    if (CODE_RE.test(parts[1]) && (parts[2] ?? '').trim()) {
      return { kind: 'edit', code: parts[1].toUpperCase(), text: parts[2]!.trim() };
    }
    return { kind: 'edit', code: null, text: rest };
  }
  return null;
}

export function generateApprovalCode(
  existingCodes: Iterable<string>,
  randomInt: (maxExclusive: number) => number
): string {
  const taken = new Set(Array.from(existingCodes, (c) => c.toUpperCase()));
  for (let attempt = 0; attempt < 200; attempt += 1) {
    let code = '';
    for (let i = 0; i < DRAFT_CODE_LENGTH; i += 1) code += DRAFT_CODE_ALPHABET[randomInt(DRAFT_CODE_ALPHABET.length)];
    if (CODE_RE.test(code) && !taken.has(code)) return code;
  }
  throw new Error('Could not generate a unique approval code.');
}

export function formatDraftMessage(item: ApprovalDraft, code: string): string {
  return [
    `Paanagam post draft [${code}]`,
    '',
    item.captionOrBody.trim(),
    '',
    `Reply YES ${code} to publish, NO ${code} to skip, or EDIT ${code} followed by your new text.`,
  ].join('\n');
}

/** Template variables cannot contain newlines or long space runs. */
export function toTemplateParams(item: ApprovalDraft, code: string): string[] {
  const clean = (value: string) => value.replace(/[\r\n\t]+/g, ' | ').replace(/ {2,}/g, ' ').trim().slice(0, 1000);
  return [clean(code), clean(item.captionOrBody)];
}

/** Why a draft must not go out right now, or null when it is fine. */
export function draftBlockReason(text: string, now: Date, embargoedTerms: readonly string[] = DEFAULT_EMBARGOED_TERMS): string | null {
  const body = String(text ?? '').trim();
  if (!body) return 'The post text is empty.';
  if (body.length > GBP_POST_MAX_LENGTH) {
    return `The post is ${body.length} characters; Google allows at most ${GBP_POST_MAX_LENGTH}.`;
  }
  if (istDateString(now) < OPENING_REVEAL_DATE_IST) {
    const hits = findEmbargoedTerms(body, embargoedTerms);
    if (hits.length > 0) {
      return `The post mentions "${hits.join('", "')}", which is a surprise held back until ${OPENING_REVEAL_DATE_IST}.`;
    }
  }
  return null;
}

function isAwaitingOwner(item: ApprovalDraft, now: Date): boolean {
  if (item.channel !== 'google_business') return false;
  if (item.approvalStatus !== 'pending_human_approval') return false;
  if (!item.whatsappApprovalCode || !item.whatsappDraftSentAt) return false;
  const sentAt = Date.parse(item.whatsappDraftSentAt);
  return Number.isFinite(sentAt) && now.getTime() - sentAt <= DRAFT_APPROVAL_TTL_MS;
}

export type SendDraftResult =
  | { status: 'sent'; code: string; messageId: string | null }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; error: string };

/** Sends one pending Google post draft to the owner. Idempotent: a draft already sent is skipped. */
export async function sendDraftToOwner(params: {
  item: ApprovalDraft;
  ownerPhone: string;
  store: DraftStore;
  send: WhatsAppSender;
  now?: Date;
  randomInt: (maxExclusive: number) => number;
}): Promise<SendDraftResult> {
  const now = params.now ?? new Date();
  const { item } = params;
  if (item.channel !== 'google_business') return { status: 'skipped', reason: 'Only Google Business Profile drafts use WhatsApp approval.' };
  if (item.approvalStatus !== 'pending_human_approval') return { status: 'skipped', reason: `Draft is already ${item.approvalStatus}.` };
  if (item.whatsappApprovalCode && item.whatsappDraftSentAt) {
    return { status: 'skipped', reason: 'This draft was already sent to WhatsApp.' };
  }
  const owner = normalizePhoneDigits(params.ownerPhone);
  if (owner.length < 8 || owner.length > 16) return { status: 'failed', error: 'Owner WhatsApp number is not configured.' };

  const blocked = draftBlockReason(item.captionOrBody, now);
  if (blocked) return { status: 'skipped', reason: blocked };

  const all = await params.store.list();
  const code = generateApprovalCode(
    all.map((entry) => entry.whatsappApprovalCode).filter((c): c is string => Boolean(c)),
    params.randomInt
  );

  const result = await params.send({
    to: owner,
    text: formatDraftMessage(item, code),
    templateParams: toTemplateParams(item, code),
  });
  if (!result.sent) return { status: 'failed', error: result.error || 'WhatsApp send failed.' };

  await params.store.save({
    ...item,
    whatsappApprovalCode: code,
    whatsappDraftSentAt: now.toISOString(),
    whatsappDraftMessageId: result.messageId,
    updatedAt: now.toISOString(),
  });
  return { status: 'sent', code, messageId: result.messageId };
}

export interface OwnerReplyOutcome {
  /** False means this was not an owner approval message and normal chat handling should continue. */
  handled: boolean;
  replyText?: string;
  draftId?: string;
  action?: 'approved_published' | 'approved_not_published' | 'rejected' | 'edited' | 'no_draft' | 'ambiguous' | 'blocked';
}

/** Handles one inbound WhatsApp text. Only the configured owner number can approve anything. */
export async function handleOwnerDraftReply(params: {
  fromPhone: string;
  text: string;
  ownerPhone: string;
  store: DraftStore;
  /** Absent when no fresh Google login is available; approval then stops at `approved_ready`. */
  publish: DraftPublisher | null;
  now?: Date;
}): Promise<OwnerReplyOutcome> {
  const now = params.now ?? new Date();
  const owner = normalizePhoneDigits(params.ownerPhone);
  const from = normalizePhoneDigits(params.fromPhone);
  if (!owner || from !== owner) return { handled: false };

  const command = parseOwnerCommand(params.text);
  if (!command) return { handled: false };

  const awaiting = (await params.store.list()).filter((item) => isAwaitingOwner(item, now));
  if (awaiting.length === 0) {
    return { handled: true, action: 'no_draft', replyText: 'No post draft is waiting for approval right now.' };
  }

  let target: ApprovalDraft | undefined;
  if (command.code) {
    target = awaiting.find((item) => item.whatsappApprovalCode?.toUpperCase() === command.code);
    if (!target) {
      return {
        handled: true,
        action: 'no_draft',
        replyText: `I could not find a waiting draft with code ${command.code}. Waiting: ${awaiting
          .map((item) => item.whatsappApprovalCode)
          .join(', ')}.`,
      };
    }
  } else if (awaiting.length === 1) {
    target = awaiting[0];
  } else {
    return {
      handled: true,
      action: 'ambiguous',
      replyText: `More than one draft is waiting (${awaiting
        .map((item) => item.whatsappApprovalCode)
        .join(', ')}). Reply with the code, for example "YES ${awaiting[0].whatsappApprovalCode}".`,
    };
  }

  const nowIso = now.toISOString();
  const code = target.whatsappApprovalCode as string;

  if (command.kind === 'reject') {
    await params.store.save({
      ...target,
      approvalStatus: 'rejected',
      rejectionReason: 'Rejected by owner on WhatsApp',
      updatedAt: nowIso,
    });
    return { handled: true, draftId: target.id, action: 'rejected', replyText: `Skipped draft ${code}. Nothing was posted.` };
  }

  if (command.kind === 'edit') {
    const blocked = draftBlockReason(command.text, now);
    if (blocked) {
      return { handled: true, draftId: target.id, action: 'blocked', replyText: `Draft ${code} was not changed. ${blocked}` };
    }
    const edited: ApprovalDraft = { ...target, captionOrBody: command.text.trim(), updatedAt: nowIso };
    await params.store.save(edited);
    return {
      handled: true,
      draftId: target.id,
      action: 'edited',
      replyText: `Updated draft ${code}. Please check it:\n\n${formatDraftMessage(edited, code)}`,
    };
  }

  // approve
  const blocked = draftBlockReason(target.captionOrBody, now);
  if (blocked) {
    return { handled: true, draftId: target.id, action: 'blocked', replyText: `Draft ${code} was not published. ${blocked}` };
  }

  // Record the approval before publishing so a crash cannot publish twice on retry.
  const approved: ApprovalDraft = {
    ...target,
    approvalStatus: 'approved_ready',
    approvedByUid: WHATSAPP_APPROVAL_ACTOR,
    approvedAt: nowIso,
    rejectionReason: null,
    lastPublishError: null,
    updatedAt: nowIso,
  };
  await params.store.save(approved);

  if (!params.publish) {
    return {
      handled: true,
      draftId: target.id,
      action: 'approved_not_published',
      replyText: `Approved draft ${code}, but I could not publish it from WhatsApp right now. Open LocalBoost and press Publish.`,
    };
  }

  let publishResult: Awaited<ReturnType<DraftPublisher>>;
  try {
    publishResult = await params.publish(approved);
  } catch (error: any) {
    publishResult = { ok: false, error: String(error?.message || 'Publishing failed.') };
  }

  if (!publishResult.ok) {
    await params.store.save({ ...approved, lastPublishError: publishResult.error.slice(0, 300), updatedAt: nowIso });
    return {
      handled: true,
      draftId: target.id,
      action: 'approved_not_published',
      replyText: `Approved draft ${code}, but Google did not accept it: ${publishResult.error.slice(0, 160)}. Open LocalBoost to retry.`,
    };
  }

  await params.store.save({
    ...approved,
    approvalStatus: 'published',
    publishedAt: nowIso,
    publishedPostIds: { ...(approved.publishedPostIds ?? {}), google_business: publishResult.postId },
    updatedAt: nowIso,
  });
  return { handled: true, draftId: target.id, action: 'approved_published', replyText: `Published draft ${code} to your Google Business Profile.` };
}
