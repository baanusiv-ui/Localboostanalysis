import React, { useEffect, useState } from 'react';
import { Wrench, Zap, Cpu, Camera, Flame, ShieldCheck, Plus, RefreshCw } from 'lucide-react';
import { apiRequest } from '../../lib/api';

export type FacilitiesSubTab =
  | 'equipment_register'
  | 'eb_electricity'
  | 'smart_plugs_iot'
  | 'cctv_nvr'
  | 'gas_water_utilities'
  | 'compliance_licences';

interface FacilitiesAndUtilitiesModuleProps {
  activeSubTab?: string;
  onSubTabChange?: (subTab: FacilitiesSubTab) => void;
  outletId?: string;
  standalone?: boolean;
  readOnly?: boolean;
  onCanonicalRegistration?: () => void;
}

export const FacilitiesAndUtilitiesModule: React.FC<FacilitiesAndUtilitiesModuleProps> = ({
  activeSubTab = 'equipment_register',
  onSubTabChange,
  outletId = 'valayapatty-main',
  standalone = false,
  readOnly = false,
  onCanonicalRegistration,
}) => {
  const VALID_TABS: FacilitiesSubTab[] = [
    'equipment_register',
    'eb_electricity',
    'smart_plugs_iot',
    'cctv_nvr',
    'gas_water_utilities',
    'compliance_licences',
  ];
  const normalizeSubTab = (value?: string): FacilitiesSubTab =>
    value && VALID_TABS.includes(value as FacilitiesSubTab)
      ? (value as FacilitiesSubTab)
      : 'equipment_register';

  const [tab, setTab] = useState<FacilitiesSubTab>(normalizeSubTab(activeSubTab));
  useEffect(() => {
    setTab(normalizeSubTab(activeSubTab));
  }, [activeSubTab]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<any>({
    equipment: [],
    ebReadings: [],
    smartPlugs: [],
    cctv: [],
    gasWater: [],
    compliance: [],
  });

  // Form states
  const [eqName, setEqName] = useState('');
  const [eqCategory, setEqCategory] = useState('Coffee Brewer');
  const [eqSerial, setEqSerial] = useState('');
  const [eqQr, setEqQr] = useState('');

  const [ebMeter, setEbMeter] = useState('EB-MAIN-01');
  const [ebPrev, setEbPrev] = useState('');
  const [ebCurr, setEbCurr] = useState('');
  const [ebTariffPaise, setEbTariffPaise] = useState('');

  const [plugName, setPlugName] = useState('');
  const [plugCat, setPlugCat] = useState('Freezer');

  const [camName, setCamName] = useState('');
  const [camLoc, setCamLoc] = useState('Billing Counter');

  const [utilLabel, setUtilLabel] = useState('Commercial LPG 19kg');
  const [utilType, setUtilType] = useState<'lpg_cylinder' | 'water' | 'internet'>('lpg_cylinder');
  const [utilTare, setUtilTare] = useState('');
  const [utilNet, setUtilNet] = useState('');
  const [utilCurr, setUtilCurr] = useState('');
  const [utilPriceRupees, setUtilPriceRupees] = useState('');

  const [licType, setLicType] = useState('FSSAI Registration');
  const [licRegNo, setLicRegNo] = useState('');
  const [licExpiry, setLicExpiry] = useState('');

  const loadWorkspace = async () => {
    setLoading(true);
    setLoaded(false);
    setError(null);
    try {
      const res = (await apiRequest(`/api/v1/pbos/facilities/workspace?outletId=${encodeURIComponent(outletId)}`)) as any;
      if (!res?.ok) throw new Error('Facilities workspace unavailable');
      if (res?.ok) {
        setWorkspace({
          equipment: Array.isArray(res.equipment) ? res.equipment : [],
          ebReadings: Array.isArray(res.ebReadings) ? res.ebReadings : [],
          smartPlugs: Array.isArray(res.smartPlugs) ? res.smartPlugs : [],
          cctv: Array.isArray(res.cctv) ? res.cctv : [],
          gasWater: Array.isArray(res.gasWater) ? res.gasWater : [],
          compliance: Array.isArray(res.compliance) ? res.compliance : [],
        });
        setLoaded(true);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load facilities data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWorkspace();
  }, [outletId]);

  const selectTab = (next: FacilitiesSubTab) => {
    setTab(next);
    onSubTabChange?.(next);
  };

  const handleSaveEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eqName.trim()) return;
    setError(null);
    try {
      await apiRequest('/api/v1/pbos/facilities/equipment', {
        method: 'POST',
        body: JSON.stringify({
          outletId,
          name: eqName.trim(),
          category: eqCategory,
          brand: '',
          model: '',
          serialNumber: eqSerial.trim(),
          qrCodeId: eqQr.trim(),
          maintenanceScheduleDays: 30,
          repairExpensePaise: 0,
          downtimeHours: 0,
          condition: 'good',
        }),
      });
      setEqName('');
      setEqSerial('');
      setEqQr('');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Failed to save equipment');
    }
  };

  const handleSaveEb = async (e: React.FormEvent) => {
    e.preventDefault();
    const prev = Number(ebPrev);
    const curr = Number(ebCurr);
    if (!Number.isFinite(prev) || !Number.isFinite(curr) || curr < prev) {
      setError('Current reading must be >= previous reading');
      return;
    }
    setError(null);
    const today = new Date().toISOString().slice(0, 10);
    try {
      await apiRequest('/api/v1/pbos/facilities/eb-readings', {
        method: 'POST',
        body: JSON.stringify({
          outletId,
          meterNumber: ebMeter,
          readingDate: today,
          previousReadingKwh: prev,
          currentReadingKwh: curr,
          tariffPaisePerKwh: Number(ebTariffPaise),
          fixedChargePaise: 0,
          periodStart: today,
          periodEnd: today,
          paymentStatus: 'pending',
        }),
      });
      setEbPrev('');
      setEbCurr('');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Failed to save EB reading');
    }
  };

  const handleSavePlug = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plugName.trim()) return;
    setError(null);
    try {
      await apiRequest('/api/v1/pbos/facilities/smart-plugs', {
        method: 'POST',
        body: JSON.stringify({
          outletId,
          deviceName: plugName.trim(),
          equipmentCategory: plugCat,
          status: 'unverified',
        }),
      });
      setPlugName('');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Failed to save smart plug');
    }
  };

  const handleSaveCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!camName.trim()) return;
    setError(null);
    try {
      await apiRequest('/api/v1/pbos/facilities/cctv', {
        method: 'POST',
        body: JSON.stringify({
          outletId,
          cameraName: camName.trim(),
          location: camLoc,
          gatewayStatus: 'unverified',
          aggregateFootfallCount: 0,
          bookmarks: [],
        }),
      });
      setCamName('');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Failed to save CCTV camera');
    }
  };

  const handleSaveUtility = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/v1/pbos/facilities/gas-water', {
        method: 'POST',
        body: JSON.stringify({
          outletId,
          utilityType: utilType,
          label: utilLabel.trim(),
          tareWeightKg: utilType === 'lpg_cylinder' ? Number(utilTare) : undefined,
          netWeightKg: utilType === 'lpg_cylinder' ? Number(utilNet) : undefined,
          currentWeightKg: utilType === 'lpg_cylinder' ? Number(utilCurr) : undefined,
          pricePaise: Math.round((Number(utilPriceRupees) || 0) * 100),
          recordedDate: new Date().toISOString().slice(0, 10),
        }),
      });
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Failed to save utility record');
    }
  };

  const handleSaveCompliance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licRegNo.trim()) return;
    setError(null);
    try {
      await apiRequest('/api/v1/pbos/facilities/compliance', {
        method: 'POST',
        body: JSON.stringify({
          outletId,
          licenceType: licType,
          registrationNumber: licRegNo.trim(),
          applicable: true,
          issueDate: new Date().toISOString().slice(0, 10),
          expiryDate: licExpiry || new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10),
          renewalStatus: 'valid',
          responsiblePerson: 'Owner',
        }),
      });
      setLicRegNo('');
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || 'Failed to save compliance record');
    }
  };

  const tabs: Array<{ id: FacilitiesSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'equipment_register', label: 'Equipment Register', icon: Wrench },
    { id: 'eb_electricity', label: 'EB Electricity', icon: Zap },
    { id: 'smart_plugs_iot', label: 'Smart Plugs & IoT', icon: Cpu },
    { id: 'cctv_nvr', label: 'CCTV & NVR', icon: Camera },
    { id: 'gas_water_utilities', label: 'Gas, Water & Utilities', icon: Flame },
    { id: 'compliance_licences', label: 'Compliance & Licences', icon: ShieldCheck },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3E2723]/15 pb-3">
        {!standalone && <div className="flex flex-wrap gap-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => selectTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#D97706] text-white'
                    : 'bg-[#FFF8E7] text-[#3E2723] border border-[#3E2723]/15 hover:bg-[#3E2723]/5'
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>}
        {standalone && <h2 className="font-semibold">{tab === 'compliance_licences' ? 'Previously registered licences' : tabs.find(t => t.id === tab)?.label}</h2>}
        <button
          type="button"
          onClick={() => void loadWorkspace()}
          className="inline-flex items-center gap-1 rounded-lg border border-[#3E2723]/20 px-3 py-1.5 text-xs font-medium text-[#3E2723]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>
      )}

      {loading && <p role="status">Loading facilities records…</p>}
      {!loading && loaded && <div className="rounded-xl border border-[#3E2723]/15 bg-white dark:bg-[#221712] p-5 shadow-sm space-y-4">
        {tab === 'equipment_register' && (
          <>
            <form onSubmit={handleSaveEquipment} className="grid grid-cols-1 md:grid-cols-5 gap-2">
              <input value={eqName} onChange={(e) => setEqName(e.target.value)} placeholder="Equipment name" className="rounded border px-3 py-2 text-sm" required />
              <input value={eqCategory} onChange={(e) => setEqCategory(e.target.value)} placeholder="Category" className="rounded border px-3 py-2 text-sm" />
              <input value={eqSerial} onChange={(e) => setEqSerial(e.target.value)} placeholder="Serial number" className="rounded border px-3 py-2 text-sm" />
              <input value={eqQr} onChange={(e) => setEqQr(e.target.value)} placeholder="QR ID" className="rounded border px-3 py-2 text-sm" />
              <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-[#D97706] px-3 py-2 text-sm font-medium text-white">
                <Plus className="h-4 w-4" /> Add Equipment
              </button>
            </form>
            <div className="text-xs text-[#3E2723]/70">Registered Equipment: {workspace.equipment.length}</div>
            <ul className="divide-y text-sm">
              {workspace.equipment.map((eq: any) => (
                <li key={eq.id} className="py-2 flex justify-between">
                  <span><strong>{eq.name}</strong> ({eq.category}) — SN: {eq.serialNumber} | QR: {eq.qrCodeId}</span>
                  <span className="text-xs uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-900">{eq.condition}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {tab === 'eb_electricity' && (
          <>
            <form onSubmit={handleSaveEb} className="grid grid-cols-1 md:grid-cols-5 gap-2">
              <input value={ebMeter} onChange={(e) => setEbMeter(e.target.value)} placeholder="Meter #" className="rounded border px-3 py-2 text-sm" />
              <input type="number" step="0.01" value={ebPrev} onChange={(e) => setEbPrev(e.target.value)} placeholder="Previous kWh" className="rounded border px-3 py-2 text-sm" required />
              <input type="number" step="0.01" value={ebCurr} onChange={(e) => setEbCurr(e.target.value)} placeholder="Current kWh" className="rounded border px-3 py-2 text-sm" required />
              <input type="number" value={ebTariffPaise} onChange={(e) => setEbTariffPaise(e.target.value)} placeholder="Tariff (paise/kWh)" required min="0" className="rounded border px-3 py-2 text-sm" />
              <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-[#D97706] px-3 py-2 text-sm font-medium text-white">
                <Plus className="h-4 w-4" /> Record Reading
              </button>
            </form>
            <ul className="divide-y text-sm">
              {workspace.ebReadings.map((r: any) => (
                <li key={r.id} className="py-2 flex justify-between">
                  <span>Meter {r.meterNumber} ({r.readingDate}): {r.kwhConsumed} kWh</span>
                  <span>Est. energy charge ₹{(r.estimatedBillPaise / 100).toFixed(2)} (₹{(r.allocatedDailyPaise / 100).toFixed(2)}/day)</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {tab === 'smart_plugs_iot' && (
          <>
            <form onSubmit={handleSavePlug} className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input value={plugName} onChange={(e) => setPlugName(e.target.value)} placeholder="Device name" className="rounded border px-3 py-2 text-sm" required />
              <input value={plugCat} onChange={(e) => setPlugCat(e.target.value)} placeholder="Equipment category" className="rounded border px-3 py-2 text-sm" />
              <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-[#D97706] px-3 py-2 text-sm font-medium text-white">
                <Plus className="h-4 w-4" /> Register Smart Plug
              </button>
            </form>
            <ul className="divide-y text-sm">
              {workspace.smartPlugs.map((p: any) => (
                <li key={p.id} className="py-2 flex justify-between">
                  <span>{p.deviceName} ({p.equipmentCategory}) — {p.criticalCutoffProtected ? 'Cutoff Protected' : 'Standard'}</span>
                  <span className="text-xs px-2 py-0.5 rounded bg-gray-100">{p.status}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {tab === 'cctv_nvr' && (
          <>
            {readOnly ? <div className="space-y-2 text-sm"><p>Camera registration is centralized in CCTV & Vision. Gateway status is a saved record, not a verified live connection.</p>{onCanonicalRegistration && <button type="button" onClick={onCanonicalRegistration} className="rounded border px-3 py-2">Open registration</button>}</div> : <form onSubmit={handleSaveCamera} className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input value={camName} onChange={(e) => setCamName(e.target.value)} placeholder="Camera name" className="rounded border px-3 py-2 text-sm" required />
              <input value={camLoc} onChange={(e) => setCamLoc(e.target.value)} placeholder="Location" className="rounded border px-3 py-2 text-sm" />
              <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-[#D97706] px-3 py-2 text-sm font-medium text-white">
                <Plus className="h-4 w-4" /> Register Camera
              </button>
            </form>}
            <ul className="divide-y text-sm">
              {workspace.cctv.map((c: any) => (
                <li key={c.id} className="py-2 flex justify-between">
                  <span>{c.cameraName} ({c.location}) — Facial Recognition: Disabled</span>
                  <span className="text-xs px-2 py-0.5 rounded bg-gray-100">{c.gatewayStatus}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {tab === 'gas_water_utilities' && (
          <>
            <form onSubmit={handleSaveUtility} className="grid grid-cols-1 md:grid-cols-6 gap-2">
              <select value={utilType} onChange={(e) => setUtilType(e.target.value as any)} className="rounded border px-2 py-2 text-sm">
                <option value="lpg_cylinder">LPG Cylinder</option>
                <option value="water">Water</option>
                <option value="internet">Internet</option>
              </select>
              <input value={utilLabel} onChange={(e) => setUtilLabel(e.target.value)} placeholder="Label" className="rounded border px-3 py-2 text-sm" />
              {utilType === 'lpg_cylinder' && <><input type="number" step="0.1" min="0" required value={utilTare} onChange={(e) => setUtilTare(e.target.value)} placeholder="Tare kg" className="rounded border px-3 py-2 text-sm" />
              <input type="number" step="0.1" min="0.1" required value={utilNet} onChange={(e) => setUtilNet(e.target.value)} placeholder="Net gas kg" className="rounded border px-3 py-2 text-sm" />
              <input type="number" step="0.1" min="0" required value={utilCurr} onChange={(e) => setUtilCurr(e.target.value)} placeholder="Current kg" className="rounded border px-3 py-2 text-sm" /></>}
              <input type="number" value={utilPriceRupees} onChange={(e) => setUtilPriceRupees(e.target.value)} placeholder="Price ₹" required min="0" step="0.01" className="rounded border px-3 py-2 text-sm" />
              <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-[#D97706] px-3 py-2 text-sm font-medium text-white">
                <Plus className="h-4 w-4" /> Save Utility
              </button>
            </form>
            <ul className="divide-y text-sm">
              {workspace.gasWater.map((u: any) => (
                <li key={u.id} className="py-2 flex justify-between">
                  <span>{u.label} ({u.recordedDate}) {u.remainingKg !== undefined ? `— Remaining: ${u.remainingKg} kg` : ''}</span>
                  <span>₹{(u.pricePaise / 100).toFixed(2)} {u.refillAlert ? '⚠️ Refill' : ''}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {tab === 'compliance_licences' && (
          <>
            {readOnly ? <div className="space-y-2 text-sm"><p>Licence registration and renewal are centralized in Statutory Licences. These older records are retained read-only.</p>{onCanonicalRegistration && <button type="button" onClick={onCanonicalRegistration} className="rounded border px-3 py-2">Open registration</button>}</div> : <form onSubmit={handleSaveCompliance} className="grid grid-cols-1 md:grid-cols-4 gap-2">
              <input value={licType} onChange={(e) => setLicType(e.target.value)} placeholder="Licence type" className="rounded border px-3 py-2 text-sm" />
              <input value={licRegNo} onChange={(e) => setLicRegNo(e.target.value)} placeholder="Registration #" className="rounded border px-3 py-2 text-sm" required />
              <input type="date" value={licExpiry} onChange={(e) => setLicExpiry(e.target.value)} className="rounded border px-3 py-2 text-sm" />
              <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-[#D97706] px-3 py-2 text-sm font-medium text-white">
                <Plus className="h-4 w-4" /> Save Licence
              </button>
            </form>}
            <ul className="divide-y text-sm">
              {workspace.compliance.map((l: any) => (
                <li key={l.id} className="py-2 flex justify-between">
                  <span>{l.licenceType} — #{l.registrationNumber} (Exp: {l.expiryDate})</span>
                  <span className="text-xs px-2 py-0.5 rounded bg-green-100 text-green-900">{l.renewalStatus}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>}
    </div>
  );
};

export default FacilitiesAndUtilitiesModule;
