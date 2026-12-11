import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, type WorkspaceRole } from '../../lib/api';
import { auth } from '../../lib/firebase';
import { EncryptedOfflineBillQueue, isRetryableBillingError } from '../../lib/pbos-offline-queue';
import { hasPbosPermission } from '../../lib/pbos-rbac';
import type { CartLineInput } from '../../domain/pos/engines/posEngine';
import type { HeldBill, OrderType, PaymentSplit, ReceiptPrinterConfig, Sale, ReturnRefundRecord } from '../../domain/pos/types/domain';
import type { posWorkspace } from '../../services/pbos-pos-service';

export type PosWorkspaceView = Awaited<ReturnType<typeof posWorkspace>> & { orgId: number };
export function useCanonicalPos(outletId: string, role: WorkspaceRole) {
  const [snapshot, setSnapshot] = useState<PosWorkspaceView | null>(null);
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true); const [pendingCount, setPendingCount] = useState(0);
  const [language, setLanguage] = useState<'en' | 'ta'>('en');
  const uid = auth.currentUser?.uid;
  const loadGeneration = useRef(0);
  const captureInFlight = useRef(false);
  const cancellationInFlight=useRef(false);
  const [cancelling,setCancelling]=useState(false);
  const holdAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const vault = useMemo(() => uid ? new EncryptedOfflineBillQueue(uid, outletId) : null, [uid, outletId]);
  const refresh = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setLoading(true);
    try {
      const next = await apiRequest<PosWorkspaceView>(`/api/v1/pbos/pos/workspace?outletId=${encodeURIComponent(outletId)}`);
      if (generation === loadGeneration.current) {
        if (!next || !Array.isArray(next.products)) {
          setSnapshot(null);
          setError('POS workspace payload was incomplete. Please retry.');
        } else {
          setSnapshot({
            ...next,
            products: next.products,
            sales: Array.isArray(next.sales) ? next.sales : [],
            heldBills: Array.isArray(next.heldBills) ? next.heldBills : [],
            returnRefunds: Array.isArray(next.returnRefunds) ? next.returnRefunds : [],
            recipes: Array.isArray(next.recipes) ? next.recipes : [],
            ingredients: Array.isArray(next.ingredients) ? next.ingredients : [],
            batches: Array.isArray(next.batches) ? next.batches : [],
            pendingCounterBills: Array.isArray(next.pendingCounterBills) ? next.pendingCounterBills : [],
          });
          setError('');
        }
      }
    }
    catch (err: any) { if (generation === loadGeneration.current) setError(err.message); }
    finally { if (generation === loadGeneration.current) setLoading(false); }
  }, [outletId, uid]);
  useEffect(() => { setSnapshot(null); void refresh(); return () => { loadGeneration.current++; }; }, [refresh]);
  useEffect(() => { void vault?.list().then((records) => setPendingCount(records.length)).catch((err) => setError(err.message)); }, [vault]);
  const scope = { 'X-Outlet-Id': outletId };
  const run = async <T,>(path: string, body: unknown, method = 'POST') => apiRequest<T>(`/api/v1/pbos${path}`, { method, headers: scope, body: JSON.stringify(body) });
  const fail = (err: any) => { setError(err.message); return { ok: false as const, error: err.message }; };
  const sync = async () => {
    if (!vault) return;
    try {
      const batch = (await vault.list()).filter((item) => !item.syncBlocked).slice(0,100);
      const result = await run<any>('/bills/offline-sync', { outletId, offlineBills: batch });
      if (!Array.isArray(result.acknowledgments)) throw new Error('No individual durable acknowledgments; bills retained.');
      await vault.acknowledge(result.acknowledgments, batch.map((bill) => bill.idempotencyKey));
      setPendingCount((await vault.list()).length); setNotice('Recovery processed; rejected and unacknowledged bills are retained.'); await refresh();
    } catch (err) { fail(err); }
  };
  const completePosSale = async (input: { lines: CartLineInput[]; orderType: OrderType; tableNumber?: string; discountPercent: number; splits: PaymentSplit[]; cashReceivedPaise?:number; txId: string; heldBillId?: string }) => {
    if (!vault) return { ok: false, error: 'Sign in before capturing a bill.' };
    if (!Number.isSafeInteger(snapshot?.orgId) || snapshot!.orgId <= 0) return { ok: false, error: 'Load the verified organisation workspace before capturing a bill.' };
    if (captureInFlight.current) return { ok: false, error: 'This checkout is already being captured.' };
    captureInFlight.current = true;
    const lines = input.lines.map((line) => ({ sku: line.product.sku, qty: line.qty, sizeVariant: line.sizeVariant,
      modifierIds: line.selectedModifiers.map((m) => m.id), substitutionOverrides: line.substitutionOverrides }));
    const payload = { orgId: snapshot!.orgId, outletId, actorUid: uid, idempotencyKey: input.txId, sourceChannel: navigator.onLine ? 'pos_counter' : 'pos_offline',
      paymentMode: input.splits.length > 1 ? 'split' as const : input.splits[0]?.method === 'CASH' ? 'cash' as const : input.splits[0]?.method === 'CARD' ? 'card' as const : 'upi' as const,
      paymentStatus: 'confirmed' as const, offlineCreatedAt: new Date().toISOString(), items: lines.map(({ sku, qty }) => ({ sku, qty })),
      whatsappOptIn: false, commercial: { lines, orderType: input.orderType, tableNumber: input.tableNumber,
        discountPercent: input.discountPercent, tenders: input.splits.filter((split) => split.amountPaise > 0), cashReceivedPaise:input.cashReceivedPaise, heldBillId: input.heldBillId } };
    let captured = false;
    try {
      await vault.enqueue(payload); captured = true; setPendingCount((await vault.list()).length);
      if (!navigator.onLine) return { ok: false, queued: true, error: 'Payment capture encrypted on this device; synchronize before issuing a receipt.' };
      const result = await run<any>('/bills', payload);
      if (!result.bill?.billId || result.bill.idempotencyKey !== payload.idempotencyKey || result.bill.outletId !== outletId || result.bill.orgId !== payload.orgId || result.bill.paymentStatus !== 'confirmed' || result.bill.commercialSale?.paymentStatus !== 'PAID' || result.bill.commercialSale?.cashierUid !== uid) throw new Error('Durable acknowledgment missing; encrypted record retained.');
      await vault.acknowledge([{ idempotencyKey: payload.idempotencyKey, status: 'committed', billId: result.bill.billId }], [payload.idempotencyKey]);
      setPendingCount((await vault.list()).length); await refresh();
      return { ok: true, sale: result.bill.commercialSale as Sale };
    } catch (err: any) {
      try {
        if (captured && !isRetryableBillingError(err) && err.status >= 400 && err.status < 500) {
          await vault.acknowledge([{ idempotencyKey: payload.idempotencyKey, status: 'rejected' }], [payload.idempotencyKey]);
        }
      } catch (storageError: any) { setError(`Recovery storage error: ${storageError.message}. Do not clear device data.`); }
      return { ...fail(err), queued: captured };
    } finally { captureInFlight.current = false; }
  };
  const canCancelPending=hasPbosPermission(role,'billing:create')&&['owner','manager','cashier'].includes(role);
  const cancelPending=async(id:string)=>{
    if(!canCancelPending||cancellationInFlight.current)return false;
    cancellationInFlight.current=true;setCancelling(true);setError('');
    try{await run('/bills/'+encodeURIComponent(id)+'/cancel-pending',{});setNotice('Unpaid bill cancelled. Reserved stock and held cart released.');await refresh();return true;}
    catch(err){fail(err);return false;}
    finally{cancellationInFlight.current=false;setCancelling(false);}
  };
  return { canCancelPending,cancelPending,cancelling,snapshot, loading, error, notice, pendingCount, refresh, sync, completePosSale, actorKey: `${uid}:${snapshot?.orgId}:${outletId}`,
    canRefund: hasPbosPermission(role, 'billing:refund'), selectedBranchId: outletId, language, setLanguage,
    ...(snapshot || {}), customers: [] as Array<{ id: string; phone: string; name: string; whatsappConsent: boolean }>,
    whatsappConfig: { enabled: snapshot?.receiptConfigured === true },
    resolveRecipeImage: ({ productId }: { productId: string; [key: string]: unknown }) => ({
      url: snapshot?.products.find((p) => p.id === productId)?.imageUrl || '/favicon.svg', tierLabel: 'Catalog image',
    }),
    holdPosCart: async (input: { label: string; orderType: OrderType; tableNumber?: string; discountPercent: number; lines: CartLineInput[] }) => {
      const fingerprint = JSON.stringify(input);
      if (holdAttempt.current?.fingerprint !== fingerprint) holdAttempt.current = { fingerprint, id: crypto.randomUUID() };
      const held = await run<{ held: HeldBill }>('/pos/held', { ...input, id: holdAttempt.current.id, lines: input.lines.map((line) => ({
        productId: line.product.id, qty: line.qty, sizeVariant: line.sizeVariant, modifierIds: line.selectedModifiers.map((m) => m.id), substitutionOverrides: line.substitutionOverrides })) });
      holdAttempt.current = null; await refresh(); return held.held;
    },
    resumeHeldBill: async (id: string) => {
      const current = await apiRequest<PosWorkspaceView>(`/api/v1/pbos/pos/workspace?outletId=${encodeURIComponent(outletId)}`);
      const held = current.heldBills.find((bill) => bill.id === id);
      if (!held) throw new Error('Held bill has already been removed or billed.'); return held;
    },
    deleteHeldBill: async (id: string) => { try { await apiRequest(`/api/v1/pbos/pos/held/${encodeURIComponent(id)}`, { method: 'DELETE', headers: scope }); await refresh(); } catch (err) { fail(err); } },
    processReturnRefund: async (input: { saleId: string; reason: string; refundMethod: ReturnRefundRecord['refundMethod'] }): Promise<{ ok: boolean; record?: ReturnRefundRecord; error?: string }> => {
      try { const result = await run<{ record: ReturnRefundRecord }>('/pos/refunds', { ...input, billId: input.saleId }); await refresh(); return { ok: true, ...result }; }
      catch (err) { return fail(err); }
    },
    updateReceiptPrinterConfig: async (config: ReceiptPrinterConfig) => { await run('/pos/printer', config, 'PUT'); await refresh(); },
    sendWhatsAppReceipt: async (input: { sale: Sale; phoneInput: string; consentGiven: boolean; format: string; language: string }): Promise<{ ok: boolean; error?: string; item?: any }> => {
      try {
        if (!['TEXT','LINK'].includes(input.format)) throw new Error('Use Text or Link for WhatsApp; download the PDF receipt separately.');
        const result = await run<any>('/pos/receipt-request', { billId: input.sale.id, customerPhone: input.phoneInput, consent: input.consentGiven });
        return { ok: true, item: { status: result.delivery.acceptanceStatus, idempotencyKey: result.delivery.idempotencyKey } };
      } catch (err) { return fail(err); }
    },
  };
}
