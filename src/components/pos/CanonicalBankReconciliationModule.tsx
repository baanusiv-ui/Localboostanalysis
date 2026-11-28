import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import { OriginalBankReconciliation, type BankBindings } from './OriginalBankReconciliation';

export function CanonicalBankReconciliationModule({ outletId = 'valayapatty-main' }: { outletId?: string }) {
  const [data, setData] = useState<Pick<BankBindings, 'bankAccounts' | 'bankTransactions'>>({ bankAccounts: [], bankTransactions: [] });
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const refresh = useCallback(async () => {
    setLoading(true);
    try { const result = await apiRequest<any>(`/api/v1/pbos/pos/bank-reconciliation?outletId=${encodeURIComponent(outletId)}`);
      setData({ bankAccounts: result.accounts, bankTransactions: result.transactions }); }
    catch (err: any) { setError(err.message); } finally { setLoading(false); }
  }, [outletId]);
  useEffect(() => { void refresh(); }, [refresh]);
  const post = (path: string, body: unknown) => apiRequest(`/api/v1/pbos/pos/${path}`, { method: 'POST', headers: { 'X-Outlet-Id': outletId }, body: JSON.stringify(body) });
  return <section className="space-y-4">
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <button className="border rounded p-3" onClick={() => void refresh()}>{loading ? 'Loading bank records…' : 'Refresh bank records'}</button>
    <form className="flex flex-wrap gap-3 border rounded p-4" onSubmit={async (event) => {
      event.preventDefault(); const form = new FormData(event.currentTarget); setError('');
      try { await post('bank-statement', { rows: [{ bankAccountId: form.get('account'), date: form.get('date'), utr: form.get('utr'),
        description: form.get('description'), amountPaise: Number(form.get('paise')), direction: 'CREDIT' }] });
        setNotice('Statement credit recorded. Match it against the electronic payments on the relevant invoices.'); await refresh(); }
      catch (err: any) { setError(err.message); }
    }}>
      <label>Account reference<input className="block border p-2" name="account" required /></label>
      <label>Statement date<input className="block border p-2" type="date" name="date" required /></label>
      <label>UTR<input className="block border p-2" name="utr" required /></label>
      <label>Description<input className="block border p-2" name="description" /></label>
      <label>Credit amount (integer paise)<input className="block border p-2" type="number" min="1" step="1" name="paise" required /></label>
      <button className="border rounded p-3">Record statement credit</button>
    </form>
    {!data.bankTransactions.length && !loading && <p>No statement rows have been imported for this outlet.</p>}
    <p className="text-sm">Ledger Match accepts comma-separated invoice numbers. Amount mismatches, fees and partial settlements require review. Bank balances are shown only when imported.</p>
    <OriginalBankReconciliation bindings={{ ...data, matchBankTransaction: async (id, references) => {
      try { setError(''); await post('bank-match', { statementId: id, billIds: references.split(',').map((ref) => ref.trim()).filter(Boolean) });
        setNotice('Bank settlement matched and balanced clearing journal committed.'); await refresh(); }
      catch (err: any) { setError(err.message); }
    } }} />
  </section>;
}
