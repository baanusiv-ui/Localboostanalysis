import { useState } from 'react';
import type { WorkspaceRole } from '../lib/api';

// Web V2 selects Campaign by parameter presence. An empty value skips message lookup.
const campaignUrl = 'https://96degree.co.in/admin?conversation=';

export function LaunchCampaign({ role }: { role: WorkspaceRole }) {
  const [open, setOpen] = useState(false);
  if (role !== 'owner') return null;

  return (
    <section className="mb-5 rounded-xl border border-[#26966C]/30 bg-[#26966C]/5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold">WhatsApp launch campaign</h2>
          <p className="text-sm">Manage QR posters, registrations and the Paanagam website inbox.</p>
        </div>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
          className="rounded-lg bg-[#145C45] px-4 py-2 text-sm font-semibold text-white">
          {open ? 'Close campaign' : 'Open QR & campaign'}
        </button>
      </div>
      {open && (
        <>
          <p className="my-3 text-sm">
            Use your Web V2 admin account. If the panel or sign-in is blocked,{' '}
            <a className="font-semibold underline" href={campaignUrl} target="_blank" rel="noopener noreferrer">
              open the campaign in a new tab
            </a>.
          </p>
          <iframe title="Paanagam Web V2 QR campaign and WhatsApp inbox"
            className="h-[78vh] w-full rounded-lg border-0 bg-white"
            referrerPolicy="no-referrer" src={campaignUrl} />
        </>
      )}
    </section>
  );
}
