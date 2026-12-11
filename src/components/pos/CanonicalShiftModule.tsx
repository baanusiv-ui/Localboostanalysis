import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import { canViewRestrictedFinancials } from '../../lib/pbos-rbac';

export function CanonicalShiftModule({ userRole, outletId = 'valayapatty-main' }: { userRole: string; outletId?: string }) {
  const financial = canViewRestrictedFinancials(userRole);
  const [data, setData] = useState<{ shifts: any[]; expenses: any[] }>({ shifts: [], expenses: [] });
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false);
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ shifts?: any[]; expenses?: any[] }>(`/api/v1/pbos/pos/shifts?outletId=${encodeURIComponent(outletId)}`);
      if (!res || !Array.isArray(res.shifts) || !Array.isArray(res.expenses)) {
        setData({ shifts: Array.isArray(res?.shifts) ? res.shifts : [], expenses: Array.isArray(res?.expenses) ? res.expenses : [] });
        setError('Shift data is currently unavailable. Please retry.');
      } else {
        setData({ shifts: res.shifts, expenses: res.expenses });
        setError('');
      }
    }
    catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }, [outletId]);
  useEffect(() => { void refresh(); }, [refresh]);
  const post = async (path: string, body: unknown, message: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await apiRequest(`/api/v1/pbos/pos/${path}`, { method: 'POST', headers: { 'X-Outlet-Id': outletId }, body: JSON.stringify(body) });
      await refresh(); setNotice(message); return true; }
    catch (e: any) { setError(e.message); return false; } finally { setBusy(false); }
  };
  const field = (name: string, label: string, type = 'text') => <label>{label}<input className="block border rounded p-2" name={name} type={type} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 1 : undefined} required /></label>;
  const shifts = Array.isArray(data?.shifts) ? data.shifts : [];
  const expenses = Array.isArray(data?.expenses) ? data.expenses : [];
  return <section className="space-y-4 text-[#3E2723]">
    <h2 className="text-xl font-semibold">Shifts & petty cash</h2>
    <p>Submit actual cash counts. Opening floats and expected balances are restricted to authorized financial staff.</p>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <button disabled={busy} onClick={() => void refresh()}>{loading ? 'Loading shifts…' : 'Refresh shifts'}</button>
    {financial && <form className="border p-4 flex flex-wrap gap-3" onSubmit={e => {
      e.preventDefault(); const f = new FormData(e.currentTarget);
      void post('shifts', { cashierUid: f.get('cashier'), cashierName: f.get('name'), deviceId: f.get('device'),
        openingCashPaise: Number(f.get('cash')), openingPettyCashPaise: Number(f.get('petty')), configuredPettyFloatPaise: Number(f.get('float')) }, 'Shift opened.');
    }}>
      {field('cashier', 'Assigned cashier UID')}{field('name', 'Cashier name')}{field('device', 'Terminal reference')}
      {field('cash', 'Opening sales cash (paise)', 'number')}{field('petty', 'Opening petty cash (paise)', 'number')}{field('float', 'Fixed petty float (paise)', 'number')}
      <button disabled={busy}>Open shift</button>
    </form>}
    {!loading && !shifts.length && <p>No shifts recorded at this outlet.</p>}
    {shifts.map(s => <article key={s.id} className="border rounded p-4 space-y-3">
      <p>{s.id} · {s.status} · Cashier {s.cashierUid}</p>
      {s.status === 'CLOSED' ? <p>Sales cash variance: {s.cashVariancePaise} paise · Petty cash variance: {s.pettyCashVariancePaise} paise</p> : <>
        <form className="flex flex-wrap gap-3" onSubmit={e => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const denominations = Object.fromEntries(['500','200','100','50','20','10','coinsPaise'].map(k => [k, Number(f.get(k))]));
          void post('shifts/close', { shiftId: s.id, denominations, countedPettyCashPaise: Number(f.get('pettyCount')) }, 'Blind count committed and shift closed.');
        }}>
          {['500','200','100','50','20','10'].map(k => <span key={k}>{field(k, `₹${k} note count`, 'number')}</span>)}
          {field('coinsPaise', 'Coins total (paise)', 'number')}{field('pettyCount', 'Counted petty cash (paise)', 'number')}
          <button disabled={busy}>Submit my blind count</button>
        </form>
        <form className="flex flex-wrap gap-3" onSubmit={e => {
          e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
          // ID remains on the form across retries, so a lost response cannot duplicate the voucher.
          const id = form.dataset.voucherId || crypto.randomUUID(); form.dataset.voucherId = id;
          void post('petty-expenses', { id, shiftId: s.id, category: 'ADMIN', payee: f.get('payee'), description: f.get('description'), amountPaise: Number(f.get('amount')) }, 'Voucher submitted for approval.')
            .then(success => { if (success) { delete form.dataset.voucherId; form.reset(); } });
        }}>
          {field('payee', 'Payee')}{field('description', 'Petty expense description')}{field('amount', 'Expense (paise)', 'number')}
          <button disabled={busy}>Submit my voucher</button>
        </form>
      </>}
    </article>)}
    <h3 className="font-semibold">Petty cash vouchers</h3>
    {!loading && !expenses.length && <p>No petty cash vouchers recorded.</p>}
    {expenses.map(e => <article key={e.id} className="border rounded p-3">
      <p>{e.voucherNumber} · {e.description} · {e.amountPaise} paise · {e.approvalStatus}</p>
      {financial && e.approvalStatus === 'PENDING' && [true, false].map(approve => <button key={String(approve)} disabled={busy} className="border p-2 mr-2"
        onClick={() => void post(`petty-expenses/${encodeURIComponent(e.id)}/decision`, { approve }, approve ? 'Voucher approved and expense posted.' : 'Voucher rejected.')}>
        {approve ? 'Approve' : 'Reject'}</button>)}
    </article>)}
  </section>;
}
