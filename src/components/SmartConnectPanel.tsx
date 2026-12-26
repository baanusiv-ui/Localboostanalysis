import {ResponsiveTableContainer} from './ResponsiveTableContainer';
import React, { useEffect, useState } from 'react';
import { Activity, Camera, Users, Wifi, RefreshCw } from 'lucide-react';


export interface SmartConnectSummary {
  status: 'connected' | 'stale' | 'disconnected' | 'unavailable';
  outletId: string;
  entriesToday: number | null;
  exitsToday: number | null;
  estimatedLiveOccupancy: number | null;
  peakHour: string | null;
  hourlyFootfall: Array<{ hour: string; entries: number; exits: number }>;
  wifiRegistrations: number | null;
  cameraHealth: {
    decodedFps: number;
    inferenceFps: number;
    activeTracks: number;
    processingError: string | null;
  } | null;
  lastSyncedAt: string | null;
}

export function CandidateSmartConnect({token}:{token:()=>Promise<string|null>}) {
  const read=React.useCallback(async()=>{
    const bearer=await token();
    if(!bearer) throw Error('Session required');
    const response=await fetch('/api/candidate/smartconnect/summary',{headers:{Authorization:'Bearer '+bearer},cache:'no-store'});
    if(!response.ok) throw Error('Unavailable');
    const payload=await response.json();
    if(!payload.ok) throw Error('Unavailable');
    return payload.smartConnect;
  },[token]);
  return <SmartConnectPanel read={read}/>;
}

export function SmartConnectPanel({read}:{read:()=>Promise<SmartConnectSummary>}) {
  const [data,setData]=useState<SmartConnectSummary|null>(null);
  const [loading,setLoading]=useState(true);
  const [revision,refresh]=React.useReducer(n=>n+1,0);
  useEffect(()=>{
    let active=true;
    setLoading(true);
    read().then(value=>{if(active)setData(value);}).catch(()=>{if(active)setData(null);})
      .finally(()=>{if(active)setLoading(false);});
    const timer=setTimeout(refresh,30000);
    return ()=>{active=false;clearTimeout(timer);};
  },[read,revision]);

  return (
    <section className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[#D49B27]" />
          <h3 className="text-sm font-semibold">CCTV &amp; SmartConnect Footfall &amp; Wi-Fi</h3>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`px-2 py-0.5 rounded-full font-medium ${
              data?.status === 'connected'
                ? 'bg-emerald-100 text-emerald-800'
                : data?.status === 'stale'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-stone-100 text-stone-700'
            }`}
          >
            {loading ? 'Loading...' : data?.status || 'unavailable'}
          </span>
          <button
            type="button"
            onClick={refresh}
            className="p-1 rounded-lg border border-[#E8DEC8] hover:bg-[#FAF6EE]"
            title="Refresh SmartConnect"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!data || data.status === 'unavailable' ? (
        <p className="text-xs text-stone-500">
          {loading?'Loading aggregates…':data?'No aggregates received for this outlet.':'SmartConnect data unavailable.'} Connections.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded-lg bg-[#FAF6EE] dark:bg-[#2B1D16]">
              <span className="text-stone-500 block">Reported entries (IN)</span>
              <strong className="text-base">{data.entriesToday ?? '—'}</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-[#FAF6EE] dark:bg-[#2B1D16]">
              <span className="text-stone-500 block">Exits (OUT)</span>
              <strong className="text-base">{data.exitsToday ?? '—'}</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-[#FAF6EE] dark:bg-[#2B1D16]">
              <span className="text-stone-500 block">Reported occupancy</span>
              <strong className="text-base">{data.estimatedLiveOccupancy ?? '—'}</strong>
            </div>
            <div className="p-2.5 rounded-lg bg-[#FAF6EE] dark:bg-[#2B1D16]">
              <span className="text-stone-500 block flex items-center gap-1">
                <Wifi className="w-3 h-3" /> Wi-Fi Contacts
              </span>
              <strong className="text-base">{data.wifiRegistrations ?? '—'}</strong>
            </div>
          </div>

          {data.cameraHealth?.processingError && <p role="alert">Camera processing error</p>}
          {data.hourlyFootfall.length>0 &&
          <ResponsiveTableContainer ariaLabel="Hourly footfall">
          <table className="w-full text-sm">
            <caption>Hourly footfall</caption>
            <thead><tr><th>Hour</th><th>Entries</th><th>Exits</th></tr></thead>
            <tbody>{data.hourlyFootfall.map(row=><tr key={row.hour}><th>{row.hour}</th><td>{row.entries}</td><td>{row.exits}</td></tr>)}</tbody>
          </table></ResponsiveTableContainer>}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
            <span className="flex items-center gap-1">
              <Camera className="w-3.5 h-3.5" />
              Camera AI:{' '}
              {data.cameraHealth
                ? `${data.cameraHealth.decodedFps} fps / ${data.cameraHealth.inferenceFps} AI fps (${data.cameraHealth.activeTracks} active tracks)`
                : 'No telemetry'}
            </span>
            <span className="flex items-center gap-1">
              <Activity className="w-3.5 h-3.5" />
              Peak: {data.peakHour || '—'} • Last sync:{' '}
              {data.lastSyncedAt ? new Date(data.lastSyncedAt).toLocaleString() : 'Never'}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
