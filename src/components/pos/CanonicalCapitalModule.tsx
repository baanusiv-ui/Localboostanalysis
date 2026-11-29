import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { apiRequest } from '../../lib/api';
import type { CapitalPostingInput, CapitalRegister, CapitalActionInput } from '../../services/pbos-capital-service';
import { rupeesToPaise } from '../../services/pbos-exact-money';
import { istBusinessDateKey } from '../../domain/pos/utils/formatters';
import { OriginalInvestmentAssets } from './OriginalInvestmentAssets';

export function CanonicalCapitalModule({organisationId,outletId='valayapatty-main',userRole}:{organisationId?:number;outletId?:string;userRole:string}) {
  const [data,setData]=useState<CapitalRegister|null>(null);const [error,setError]=useState('');const [notice,setNotice]=useState('');
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [qr,setQr]=useState<Record<string,string>>({});
  const [actionKind,setActionKind]=useState<CapitalActionInput['kind']>('LOAN_REPAYMENT');
  const attempt=useRef<{fingerprint:string;key:string}|null>(null);const lock=useRef(false);const generation=useRef(0);
  const headers={'X-Organisation-Id':String(organisationId),'X-Outlet-Id':outletId};
  const refresh=useCallback(async()=>{
    const seq=++generation.current;setLoading(true);setError('');
    try{if(!Number.isSafeInteger(organisationId)||organisationId!<=0)throw new Error('Verified organisation required.');
      const result=await apiRequest<CapitalRegister>('/api/v1/pbos/finance/capital',{headers:{'X-Organisation-Id':String(organisationId),'X-Outlet-Id':outletId}});
      if(result.scope.orgId!==organisationId||result.scope.outletId!==outletId)throw new Error('Capital register scope mismatch.');
      const images=Object.fromEntries(await Promise.all(result.assets.map(async a=>[a.id,`data:image/svg+xml;charset=utf-8,${encodeURIComponent(await QRCode.toString(a.qrPayload,{type:'svg',width:180}))}`])));
      if(seq===generation.current){setData(result);setQr(images);}
    }catch(e:any){if(seq===generation.current){setData(null);setError(e.message);}}finally{if(seq===generation.current)setLoading(false);}
  },[organisationId,outletId]);
  useEffect(()=>{setData(null);void refresh();return()=>{generation.current++;};},[refresh]);
  return <section className="space-y-4 text-[#3E2723]">
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <button disabled={loading||busy} onClick={()=>void refresh()}>Refresh capital register</button>
    {loading?<p role="status">Loading capital register…</p>:data&&<>
      <OriginalInvestmentAssets investments={data.investments} assets={data.assets}/>
      {!data.assets.length&&!data.investments.length&&<p>No capital or fixed assets recorded for this outlet.</p>}
      <p>Bank-funded receipts and principal payments only. Register a bank reference under Daily Operating Expenses. Depreciation requires an explicit approved amount and reason; no schedule is estimated. Retirement is a zero-proceeds write-off. Taxable asset sales and interest payments require separate workflows.</p>
      {['owner','accountant'].includes(userRole.toLowerCase())&&<form className="grid gap-3" onSubmit={async e=>{
        e.preventDefault();if(lock.current)return;const form=e.currentTarget;const f=new FormData(form);setError('');setNotice('');
        try{const body={kind:f.get('kind'),name:f.get('name'),amountPaise:rupeesToPaise(String(f.get('amount'))),businessDate:f.get('date'),bankAccountId:f.get('bank'),category:f.get('category'),usefulLifeYears:Number(f.get('life')),depreciationMethod:f.get('method'),warrantyUntil:f.get('warranty')} as Omit<CapitalPostingInput,'idempotencyKey'>;
          const fingerprint=JSON.stringify(body);if(attempt.current?.fingerprint!==fingerprint)attempt.current={fingerprint,key:crypto.randomUUID()};
          lock.current=true;setBusy(true);await apiRequest('/api/v1/pbos/finance/capital',{method:'POST',headers,body:JSON.stringify({...body,idempotencyKey:attempt.current.key})});
          attempt.current=null;form.reset();setNotice('Register and balanced journal posted.');await refresh();
        }catch(ex:any){setError(ex.message);}finally{lock.current=false;setBusy(false);}
      }}>
        <fieldset disabled={busy||loading} className="grid gap-3">
          <label>Posting type<select name="kind"><option value="OWNER_CAPITAL">Owner capital received</option><option value="PARTNER_CAPITAL">Partner capital received</option><option value="BUSINESS_LOAN">Business loan received</option><option value="ASSET_PURCHASE">Fixed asset acquired</option></select></label>
          <label>Name<input name="name" required maxLength={200}/></label>
          <label>Amount in rupees<input name="amount" type="number" min="0.01" step="0.01" required/></label>
          <label>Business date<input name="date" type="date" defaultValue={istBusinessDateKey(new Date())} required/></label>
          <label>Bank account<select name="bank" required><option value="">Choose registered account</option>{data.banks.map(b=><option key={b.id} value={b.id}>{b.bankName} {b.accountMasked}</option>)}</select></label>
          <label>Asset category<input name="category" maxLength={120}/></label>
          <label>Asset useful life in years<input name="life" type="number" min="1" max="100" defaultValue="5"/></label>
          <label>Asset depreciation method<select name="method"><option>SLM</option><option>WDV</option></select></label>
          <label>Asset warranty until<input name="warranty" type="date"/></label>
          <button type="submit" disabled={!data.banks.length}>{busy?'Posting…':'Post capital or asset entry'}</button>
        </fieldset>
      </form>}
      {['owner','accountant'].includes(userRole.toLowerCase())&&<form className="grid gap-3" onSubmit={async e=>{
        e.preventDefault();if(lock.current)return;const form=e.currentTarget;const f=new FormData(form);setError('');setNotice('');
        try{
          const businessDate=String(f.get('actionDate'));const assetAction=['DEPRECIATION','ASSET_RETIREMENT'].includes(actionKind);
          const body:Omit<CapitalActionInput,'idempotencyKey'>={kind:actionKind,recordId:String(f.get('record')),businessDate,reason:String(f.get('reason')),
            amountPaise:actionKind==='ASSET_RETIREMENT'?0:rupeesToPaise(String(f.get('actionAmount'))),
            ...(!assetAction?{bankAccountId:String(f.get('actionBank'))}:{}),...(actionKind==='DEPRECIATION'?{period:businessDate.slice(0,7)}:{})};
          const fingerprint=`action:${JSON.stringify(body)}`;if(attempt.current?.fingerprint!==fingerprint)attempt.current={fingerprint,key:crypto.randomUUID()};
          lock.current=true;setBusy(true);await apiRequest('/api/v1/pbos/finance/capital/actions',{method:'POST',headers,body:JSON.stringify({...body,idempotencyKey:attempt.current.key})});
          attempt.current=null;form.reset();setNotice('Approved action and balanced journal posted.');await refresh();
        }catch(ex:any){setError(ex.message);}finally{lock.current=false;setBusy(false);}
      }}>
        <h2>Approve a capital or asset posting</h2>
        <fieldset disabled={busy||loading} className="grid gap-3">
          <label>Action type<select value={actionKind} onChange={e=>setActionKind(e.target.value as CapitalActionInput['kind'])}><option value="LOAN_REPAYMENT">Repay loan principal</option><option value="CAPITAL_DRAWING">Return owner or partner capital</option><option value="DEPRECIATION">Approve monthly depreciation</option><option value="ASSET_RETIREMENT">Retire asset with zero proceeds</option></select></label>
          <label>Action record<select name="record" key={actionKind} required defaultValue=""><option value="">Choose recorded capital or asset</option>{['DEPRECIATION','ASSET_RETIREMENT'].includes(actionKind)?data.assets.filter(a=>!a.retiredAt).map(a=><option key={a.id} value={a.id}>{a.name}</option>):data.investments.filter(i=>(actionKind==='LOAN_REPAYMENT'?i.type==='BUSINESS_LOAN':i.type!=='BUSINESS_LOAN')&&i.recoveredPaise<i.principalPaise).map(i=><option key={i.id} value={i.id}>{i.investorName}</option>)}</select></label>
          <label>Posting date<input name="actionDate" type="date" defaultValue={istBusinessDateKey(new Date())} required/></label>
          <label>Approval reason<input name="reason" required maxLength={1000}/></label>
          {actionKind!=='ASSET_RETIREMENT'&&<label>Approved amount in rupees<input name="actionAmount" type="number" min="0.01" step="0.01" required/></label>}
          {['LOAN_REPAYMENT','CAPITAL_DRAWING'].includes(actionKind)&&<label>Payment bank account<select name="actionBank" required defaultValue=""><option value="">Choose registered account</option>{data.banks.map(b=><option key={b.id} value={b.id}>{b.bankName} {b.accountMasked}</option>)}</select></label>}
          <button type="submit">{busy?'Posting…':'Approve and post action'}</button>
        </fieldset>
      </form>}
      <section aria-label="Capital and asset posting history"><h2>Approved posting history</h2>{!data.actions.length&&<p>No recovery, depreciation or retirement postings.</p>}{data.actions.map(a=><p key={a.id}>{a.businessDate} · {a.kind} · {a.reason} · Approved by {a.approvedBy}</p>)}</section>
      <div className="flex flex-wrap gap-4">{data.assets.map(a=><figure key={a.id}><img src={qr[a.id]} alt={`Asset QR for ${a.name}`} width="180" height="180"/><figcaption>{a.name} · {a.qrLabel}</figcaption></figure>)}</div>
    </>}
  </section>;
}
