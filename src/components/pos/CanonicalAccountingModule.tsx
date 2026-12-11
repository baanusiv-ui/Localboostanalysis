import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../lib/api';
import type { FinanceLedgerView, DailyExpenseInput } from '../../services/pbos-ledger-service';
import { ledgerCsv } from '../../domain/pos/utils/ledgerExport';
import { OriginalFinanceAccountingModule } from './OriginalFinanceAccounting';
import { OriginalDailyExpenses } from './OriginalDailyExpenses';
import { istBusinessDateKey, formatISTDate, formatISTTime } from '../../domain/pos/utils/formatters';

export function CanonicalAccountingModule({ organisationId, outletId = 'valayapatty-main', userRole, view = 'ledger' }:
  { organisationId?: number; outletId?: string; userRole: string; view?: 'ledger' | 'expenses' }) {
  const [data,setData] = useState<FinanceLedgerView | null>(null);
  const [from,setFrom] = useState(''); const [to,setTo] = useState('');
  const [loading,setLoading] = useState(true); const [stale,setStale] = useState(true); const [busy,setBusy] = useState(false);
  const [error,setError] = useState(''); const [notice,setNotice] = useState('');
  const [funding,setFunding] = useState<'BANK' | 'CASH'>('BANK'); const [bankId,setBankId] = useState(''); const [shiftId,setShiftId] = useState('');
  const [businessDate,setBusinessDate] = useState(istBusinessDateKey(new Date()));
  const submitting = useRef(false); const generation = useRef(0);
  const expenseAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  const headers = { 'X-Outlet-Id': outletId, 'X-Organisation-Id': String(organisationId) };
  const refresh = useCallback(async () => {
    const current = ++generation.current; setLoading(true); setStale(true); setError('');
    try {
      if (!Number.isSafeInteger(organisationId) || organisationId! <= 0) throw new Error('Load the verified organisation before viewing financial records.');
      const query = new URLSearchParams({outletId}); if(from)query.set('from',from);if(to)query.set('to',to);
      const result = await apiRequest<FinanceLedgerView>(`/api/v1/pbos/finance/ledger?${query}`, { headers: { 'X-Outlet-Id': outletId, 'X-Organisation-Id': String(organisationId) } });
      if(!result?.scope)throw new Error('Financial ledger response was incomplete. Retry after refreshing.');
      if(result.scope.orgId !== organisationId || result.scope.outletId !== outletId)throw new Error('Ledger response belongs to a different workspace.');
      if(current === generation.current){setData(result);setStale(false);}
    } catch(e:any){if(current===generation.current)setError(e.message);}
    finally{if(current===generation.current)setLoading(false);}
  },[organisationId,outletId,from,to]);
  useEffect(()=>{setData(null);void refresh();return()=>{generation.current++;};},[refresh]);
  const post = <T,>(path:string,body:unknown) => apiRequest<T>(`/api/v1/pbos/finance/${path}`,{method:'POST',headers,body:JSON.stringify(body)});
  return <section className="space-y-5 text-[#3E2723]">
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <div className="flex flex-wrap items-end gap-3">
      <label>From<input className="block border p-2" type="date" value={from} disabled={busy} onChange={e=>setFrom(e.target.value)} /></label>
      <label>Through<input className="block border p-2" type="date" value={to} disabled={busy} onChange={e=>setTo(e.target.value)} /></label>
      <button className="border rounded p-3" disabled={busy||loading} onClick={()=>void refresh()}>{loading?'Loading posted ledger…':'Refresh posted ledger'}</button>
      <button className="border rounded p-3" disabled={!data||stale||busy} onClick={()=>{
        if(!data)return;const url=URL.createObjectURL(new Blob([ledgerCsv(data.journalEntries)],{type:'text/csv;charset=utf-8'}));
        const link=document.createElement('a');link.href=url;link.download=`PBOS-Ledger-${outletId}.csv`;link.hidden=true;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }}>Export ledger CSV</button>
    </div>
    {!data ? <p>{loading?'Loading authorised financial records…':'Financial records are unavailable. Retry after resolving the reported error.'}</p> : <>
      <p className="text-sm">Outlet: {data.scope.outletId} · Posted period (IST): {data.scope.from || 'earliest scoped record'} through {data.scope.to || 'latest scoped record'} · Loaded {formatISTDate(data.generatedAt)}, {formatISTTime(data.generatedAt)} IST. Historical data still awaiting verified tenant migration is outside this report.</p>
      {stale && <p role="alert">This snapshot is awaiting a successful refresh. Posting and export are disabled.</p>}
      {!data.journalEntries.length && <p>No posted canonical journal entries in this period.</p>}
      {!data.coverage.profitabilityAvailable && <p role="alert">Profitability is unavailable until costing and sales-register reconciliation are complete. Cost records requiring review: {data.coverage.incompleteCosting}; unposted sales/returns: {data.coverage.unpostedSales}/{data.coverage.unpostedRefunds}; sales variance: {data.coverage.salesRegisterVariancePaise} paise; COGS variance: {data.coverage.cogsVariancePaise} paise. Trial balance and ledger remain available.</p>}
      {view === 'ledger' ? <OriginalFinanceAccountingModule bindings={{journalEntries:data.journalEntries,pnl:data.pnl,profitabilityAvailable:data.coverage.profitabilityAvailable}} /> : <>
        <fieldset disabled={busy||stale} className="border rounded p-4 flex flex-wrap gap-3">
          <legend>Approved expense funding</legend>
          <label>Expense business date<input className="block border p-2" type="date" value={businessDate} onChange={e=>setBusinessDate(e.target.value)} /></label>
          <label>Expense funding<select className="block border p-2" value={funding} onChange={e=>setFunding(e.target.value as 'BANK'|'CASH')}><option value="BANK">Registered bank</option><option value="CASH">Open sales drawer</option></select></label>
          {funding==='BANK' ? <label>Registered bank account<select className="block border p-2" value={bankId} onChange={e=>setBankId(e.target.value)}><option value="">Choose account</option>{data.bankAccounts.map(b=><option key={b.id} value={b.id}>{b.bankName || b.id} {b.accountMasked}</option>)}</select></label> :
            <label>Drawer shift<select className="block border p-2" value={shiftId} onChange={e=>setShiftId(e.target.value)}><option value="">Choose open shift</option>{data.openShifts.map(s=><option key={s.id} value={s.id}>{s.cashierName || s.cashierUid} · {s.id}</option>)}</select></label>}
        </fieldset>
        {funding==='BANK'&&!data.bankAccounts.length&&<p>No bank reference is registered at this outlet. An owner or accountant must register one before bank-funded expenses can be recorded.</p>}
        {funding==='CASH'&&!data.openShifts.length&&<p>Open a verified cashier shift before recording a drawer-funded expense.</p>}
        <OriginalDailyExpenses bindings={{dailyExpenses:data.dailyExpenses,disabled:busy||stale,addDailyExpense:async input=>{
          if(submitting.current||stale)return false;submitting.current=true;setBusy(true);setError('');setNotice('');
          const body:Omit<DailyExpenseInput,'idempotencyKey'>={...input,businessDate,funding,...(funding==='BANK'?{bankAccountId:bankId}:{shiftId})};
          const fingerprint=JSON.stringify(body);if(expenseAttempt.current?.fingerprint!==fingerprint)expenseAttempt.current={fingerprint,id:crypto.randomUUID()};
          try{const result=await post<{expense:{id:string;orgId:number;journalId:string}}>('expenses',{...body,idempotencyKey:expenseAttempt.current.id});
            if(!result.expense?.journalId||result.expense.orgId!==organisationId)throw new Error('Durable expense acknowledgment missing; retry the same entry.');
            expenseAttempt.current=null;await refresh();setNotice('Expense and balanced journal committed.');return true;
          }catch(e:any){setError(e.message);return false;}finally{submitting.current=false;setBusy(false);}
        }}} />
        {['owner','accountant'].includes(userRole)&&<form className="border rounded p-4 space-y-3" onSubmit={async e=>{
          e.preventDefault();if(submitting.current||stale)return;const form=e.currentTarget;const fields=new FormData(form);submitting.current=true;setBusy(true);setError('');
          try{await post('bank-accounts',{reference:fields.get('reference'),bankName:fields.get('bankName'),accountMasked:fields.get('accountMasked')});
            form.reset();await refresh();setNotice('Bank reference registered. Statement balances require an actual import.');
          }catch(e:any){setError(e.message);}finally{submitting.current=false;setBusy(false);}
        }}>
          <h3 className="font-semibold">Register bank reference</h3>
          <label>Internal bank reference<input className="block border p-2" name="reference" required disabled={busy||stale} /></label>
          <label>Bank name<input className="block border p-2" name="bankName" required disabled={busy||stale} /></label>
          <label>Masked account suffix<input className="block border p-2" name="accountMasked" placeholder="••••1234" required disabled={busy||stale} /></label>
          <button className="border rounded p-3" disabled={busy||stale}>Register bank reference</button>
        </form>}
      </>}
    </>}
  </section>;
}
