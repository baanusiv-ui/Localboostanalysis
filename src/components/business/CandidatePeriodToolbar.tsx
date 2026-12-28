import {CANDIDATE_PERIODS} from '../../lib/executivePosExchange';
import type {ExecutivePeriod} from '../../lib/executiveDashboard';
import {DateRangeControl,buttonSecondaryClass} from '../ui/primitives';

type Props = {
  label: string;
  period: ExecutivePeriod;
  setPeriod: (value: ExecutivePeriod) => void;
  refresh: () => void;
  busy: boolean;
  refreshLabel?: string;
  busyLabel?: string;
};

export function CandidatePeriodToolbar({label,period,setPeriod,refresh,busy,busyLabel,refreshLabel='Refresh'}:Props){
  return <div className="flex flex-wrap items-center gap-2">
    <DateRangeControl value={period} options={CANDIDATE_PERIODS} onChange={setPeriod} ariaLabel={label}/>
    <button type="button" disabled={busy} className={buttonSecondaryClass} onClick={refresh}>
      {busy&&busyLabel?busyLabel:refreshLabel}
    </button>
  </div>;
}
