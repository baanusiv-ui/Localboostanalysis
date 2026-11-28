import { useCanonicalPos } from './useCanonicalPos';
import { OriginalPosBilling } from './OriginalPosBilling';
import type { WorkspaceRole } from '../../lib/api';

export function CanonicalPosBillingModule({ userRole, outletId = 'valayapatty-main' }: { userRole: WorkspaceRole; outletId?: string }) {
  const model = useCanonicalPos(outletId, userRole);
  return <section className="space-y-4">
    {model.error && <p role="alert" className="rounded-lg border border-red-400 p-3">{model.error}</p>}
    {model.notice && <p role="status" className="rounded-lg border p-3">{model.notice}</p>}
    <div className="flex gap-3 items-center">
      <button onClick={() => model.setLanguage(model.language === 'en' ? 'ta' : 'en')} className="rounded-lg border p-3">{model.language === 'en' ? 'தமிழ்' : 'English'}</button>
      <button onClick={() => void model.refresh()} disabled={model.loading} className="rounded-lg border p-3">{model.loading ? 'Loading POS…' : 'Refresh POS'}</button>
      {model.pendingCount > 0 && <button onClick={() => void model.sync()} className="rounded-lg border p-3">Recover {model.pendingCount} encrypted bill(s)</button>}
    </div>
    {!model.snapshot ? <p>{model.loading ? 'Loading outlet catalog and held bills…' : 'POS data is unavailable. Retry after checking your connection and outlet permissions.'}</p> :
      <><p className="text-sm">{model.snapshot.products.length ? `${model.snapshot.products.length} outlet menu items` : 'No menu items configured for this outlet. Import or publish approved products before billing.'}</p>
        <OriginalPosBilling key={model.actorKey} bindings={{ ...model, ...model.snapshot }} /></>}
  </section>;
}
