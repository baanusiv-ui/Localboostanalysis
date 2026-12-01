import React, { useState } from 'react';
import { Wrench, Zap, Cpu, Camera, Flame, ShieldCheck, AlertTriangle } from 'lucide-react';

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
}

export const FacilitiesAndUtilitiesModule: React.FC<FacilitiesAndUtilitiesModuleProps> = ({
  activeSubTab = 'equipment_register',
  onSubTabChange,
}) => {
  const [tab, setTab] = useState<FacilitiesSubTab>(
    (['equipment_register', 'eb_electricity', 'smart_plugs_iot', 'cctv_nvr', 'gas_water_utilities', 'compliance_licences'].includes(activeSubTab)
      ? activeSubTab
      : 'equipment_register') as FacilitiesSubTab
  );

  const selectTab = (next: FacilitiesSubTab) => {
    setTab(next);
    onSubTabChange?.(next);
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
      <div className="flex flex-wrap gap-2 border-b border-[#3E2723]/15 pb-3">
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
      </div>

      <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5 shadow-sm">
        {tab === 'equipment_register' && (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-[#3E2723]">Equipment Register (Fixed Asset Linked)</h2>
            <p className="text-sm text-[#3E2723]/75">
              Track coffee brewers, grinders, refrigerators, freezers, fryers, water purifiers, exhaust systems, POS terminals, printers, CCTV, NVR, and UPS equipment linked to the canonical fixed asset register.
            </p>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>No equipment records synced yet. Predictive maintenance requires historical runtime measurements.</span>
            </div>
          </div>
        )}

        {tab === 'eb_electricity' && (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-[#3E2723]">EB Electricity & Tariff Management</h2>
            <p className="text-sm text-[#3E2723]/75">
              Record manual EB meter readings, kWh consumption, tariff rates, and billing-period expense allocation without duplicate expense recognition.
            </p>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Smart meter integration not connected. Manual meter entry is active.</span>
            </div>
          </div>
        )}

        {tab === 'smart_plugs_iot' && (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-[#3E2723]">Smart Plugs & IoT Telemetry (Monitoring-Only)</h2>
            <p className="text-sm text-[#3E2723]/75">
              Critical equipment (freezers, refrigerators, coffee brewers, fryers, POS terminals, NVRs, UPS) is protected from automatic software power cutoff.
            </p>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Hardware unavailable: no authorized smart plug or energy meter gateway paired.</span>
            </div>
          </div>
        )}

        {tab === 'cctv_nvr' && (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-[#3E2723]">CCTV & NVR Transaction Bookmarks</h2>
            <p className="text-sm text-[#3E2723]/75">
              Privacy-safe local NVR/ONVIF/RTSP gateway integration for POS transaction timestamp bookmarks and aggregate entry footfall. Facial recognition and individual employee tracking are disabled.
            </p>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>NVR gateway disconnected / unverified. No local camera stream connected.</span>
            </div>
          </div>
        )}

        {tab === 'gas_water_utilities' && (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-[#3E2723]">Gas (LPG Weight-Based), Water & Utilities</h2>
            <p className="text-sm text-[#3E2723]/75">
              Track cylinder tare/net weight, actual kg consumed, daily cost, water purchases, purifier filter replacements, and internet expenses linked to canonical accounting.
            </p>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>No cylinder weigh-in or utility bill entries recorded yet.</span>
            </div>
          </div>
        )}

        {tab === 'compliance_licences' && (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-[#3E2723]">Compliance & Statutory Licences</h2>
            <p className="text-sm text-[#3E2723]/75">
              Configurable tracking for FSSAI, GST, Trade Licence, Shops & Establishments, Fire/Electrical safety, Insurance, and FoSTaC training with expiry reminders and verification evidence.
            </p>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>No verified licence documents uploaded yet.</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default FacilitiesAndUtilitiesModule;
