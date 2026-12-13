import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';

const fields = [
  ['publicWebsiteUrl', 'Public audit URL / பொதுத் தள ஆய்வு முகவரி'],
  ['searchConsoleSiteUrl', 'Search Console property / தேடல் கன்சோல் தளம்'],
  ['bingSiteUrl', 'Bing Webmaster property / பிங் வெப்மாஸ்டர் தளம்'],
] as const;

type Properties = Record<(typeof fields)[number][0], string>;
const endpoint = '/api/v1/pbos/growth/config';

export function GrowthPropertySettings({ canManage }: { canManage: boolean }) {
  const [config, setConfig] = useState<Properties | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; message: string } | null>(null);

  useEffect(() => {
    const request = new AbortController();
    apiRequest<{ config: Properties }>(endpoint, { signal: request.signal }).then(({ config }) => {
      if (!request.signal.aborted) setConfig(config);
    }).catch(() => {
      if (!request.signal.aborted) setLoadFailed(true);
    });
    return () => request.abort();
  }, [attempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config || !canManage || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const { config: stored } = await apiRequest<{ config: Properties }>(endpoint, {
        method: 'PATCH',
        body: JSON.stringify(Object.fromEntries(fields.map(([key]) => [key, config[key].trim()]))),
      });
      setConfig(stored);
      setNotice({ error: false, message: 'Saved. / சேமிக்கப்பட்டது.' });
    } catch {
      setNotice({ error: true, message: 'Unable to save. Check the property addresses and retry. / சேமிக்க முடியவில்லை. தள முகவரிகளைச் சரிபார்த்து மீண்டும் முயலவும்.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border p-4" aria-labelledby="growth-properties-title">
      <h3 id="growth-properties-title" className="font-semibold">Growth properties / வளர்ச்சித் தளங்கள்</h3>
      {loadFailed ? (
        <>
          <p role="alert">Growth settings are unavailable. / வளர்ச்சி அமைப்புகள் கிடைக்கவில்லை.</p>
          <button type="button" onClick={() => { setLoadFailed(false); setAttempt(attempt + 1); }}>Retry / மீண்டும் முயலவும்</button>
        </>
      ) : config ? (
        <form onSubmit={save} className="space-y-3">
          {fields.map(([key, label]) => (
            <label key={key} className="block text-sm">
              {label}
              <input className="mt-1 block w-full rounded border bg-transparent p-2" type={key === 'searchConsoleSiteUrl' ? 'text' : 'url'} value={config[key]}
                required={key === 'publicWebsiteUrl'} maxLength={300} readOnly={!canManage} disabled={saving}
                onChange={(event) => setConfig({ ...config, [key]: event.target.value })} />
            </label>
          ))}
          {canManage && <button type="submit" className="rounded border px-3 py-2" disabled={saving}>{saving ? 'Saving… / சேமிக்கப்படுகிறது…' : 'Save / சேமி'}</button>}
          {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.message}</p>}
        </form>
      ) : <p role="status">Loading growth settings… / வளர்ச்சி அமைப்புகள் ஏற்றப்படுகின்றன…</p>}
    </section>
  );
}
