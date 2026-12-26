import type {ExecutiveSales} from '../../lib/executiveDashboard';
import type {ExchangeLoad} from '../../lib/executivePosExchange';
import {candidateSalesCsv} from '../../lib/candidateSalesExport';
export function CandidateSalesCsvLink({sales,exchange,now}:{sales:ExecutiveSales;exchange:ExchangeLoad;now:number}){
 const csv=candidateSalesCsv(sales,exchange,now);
 return csv?<a className="underline" download={'candidate-sales-'+sales.current.startDate+'-'+sales.current.endDate+'.csv'} href={'data:text/csv;charset=utf-8,'+encodeURIComponent(csv)}>Download current period daily CSV</a>:<p role="status">CSV unavailable until this period has reported data.</p>;
}
