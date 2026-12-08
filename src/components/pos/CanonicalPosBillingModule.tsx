import { useState } from 'react';
import { useCanonicalPos } from './useCanonicalPos';
import { OriginalPosBilling } from './OriginalPosBilling';
import type { WorkspaceRole } from '../../lib/api';

export function CanonicalPosBillingModule({ userRole, outletId = 'valayapatty-main' }: { userRole: WorkspaceRole; outletId?: string }) {
  const model = useCanonicalPos(outletId, userRole);
  const [selected,setSelected]=useState<{id:string;actor:string}|null>(null);
  const snapshot = model.snapshot && Array.isArray(model.snapshot.products) ? model.snapshot : null;
  const products = Array.isArray(snapshot?.products) ? snapshot.products : [];
  const pending = Array.isArray(snapshot?.pendingCounterBills) ? snapshot.pendingCounterBills : [];
  const chosen=selected?.actor===model.actorKey?pending.find(b=>b.billId===selected.id):undefined;
  return <section className="space-y-4">
    {model.error && <p role="alert" className="rounded-lg border border-red-400 p-3">{model.error}</p>}
    {model.notice && <p role="status" className="rounded-lg border p-3">{model.notice}</p>}
    <div className="flex gap-3 items-center">
      <button onClick={() => model.setLanguage(model.language === 'en' ? 'ta' : 'en')} className="rounded-lg border p-3">{model.language === 'en' ? 'தமிழ்' : 'English'}</button>
      <button onClick={() => void model.refresh()} disabled={model.loading} className="rounded-lg border p-3">{model.loading ? 'Loading POS…' : 'Refresh POS'}</button>
      {model.pendingCount > 0 && <button onClick={() => void model.sync()} className="rounded-lg border p-3">Recover {model.pendingCount} encrypted bill(s)</button>}
    </div>
    {model.canCancelPending&&pending.length>0&&<section className="rounded-lg border p-3 space-y-2" aria-label="Unpaid counter bills">
      <h3>Unpaid counter bills</h3>
      {pending.map(b=><div key={b.billId} className="flex gap-3 items-center"><span>{b.billNumber} · ₹{b.totalInr.toFixed(2)}</span><button disabled={model.cancelling} onClick={()=>setSelected({id:b.billId,actor:model.actorKey})}>Cancel unpaid bill</button></div>)}
    </section>}
    {chosen&&model.canCancelPending&&<div role="dialog" aria-modal="true" aria-label="Confirm unpaid cancellation" className="rounded-lg border p-4 space-y-2">
      <p>Cancel {chosen.billNumber} only if no payment was received. Reserved stock will be released.</p>
      <button disabled={model.cancelling} onClick={()=>setSelected(null)}>Keep bill</button>
      <button disabled={model.cancelling} onClick={async()=>{if(await model.cancelPending(chosen.billId))setSelected(null);}}>Confirm cancellation</button>
    </div>}
    {!snapshot ? <p>{model.loading ? 'Loading outlet catalog and held bills…' : 'POS data is unavailable. Retry after checking your connection and outlet permissions.'}</p> :
      <><p className="text-sm">{products.length ? `${products.length} outlet menu items` : 'No menu items configured for this outlet. Import or publish approved products before billing.'}</p>
        <OriginalPosBilling key={model.actorKey} bindings={{ ...model, ...snapshot, products }} /></>}
  </section>;
}
