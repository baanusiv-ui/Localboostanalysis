import { useState } from 'react';
type Access = { ok: boolean; role?: string; aal?: string };
// Web V2 selects Campaign by parameter presence. An empty value skips message lookup.
const campaignUrl = 'https://96degree.co.in/admin?conversation=';
export function LaunchCampaign({ access }: { access: Access | null }) {
  const [open, setOpen] = useState(false);
  if (!access?.ok || access.role !== 'OWNER' || access.aal !== 'aal2') return null;
  return (
    <section className="launch-campaign">
      <div>
        <div>
          <h2>WhatsApp launch campaign</h2>
          <p>Manage QR posters, registrations and the Paanagam website inbox.</p>
        </div>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close campaign' : 'Open QR & campaign'}
        </button>
      </div>
      {open && (
        <>
          <p>
            Use your Web V2 admin account. If the panel or sign-in is blocked,{' '}
            <a href={campaignUrl} target="_blank" rel="noopener noreferrer">
              open the campaign in a new tab
            </a>.
          </p>
          <iframe title="Paanagam Web V2 QR campaign and WhatsApp inbox"
            referrerPolicy="no-referrer" src={campaignUrl} />
        </>
      )}
    </section>
  );
}
