import {useCallback,useEffect,useState} from 'react';
import {exchangeDaysForPeriod,loadExchangeSales,type ExchangeLoad} from '../../lib/executivePosExchange';
import {istDateKey,type ExecutivePeriod} from '../../lib/executiveDashboard';

type Loaded={key:string;now:number;exchange:ExchangeLoad|null;token:()=>Promise<string|null>};
export type CandidateSalesRange={
 period:ExecutivePeriod;setPeriod:(period:ExecutivePeriod)=>void;
 current:Loaded|null;revision:number;refresh:()=>void;
};

/** One scoped, cancellable range for the Business workspace. Standalone views may use the same hook. */
export function useCandidateSalesRange({token,scopeKey,active,period,setPeriod,fetchImpl}:{
 token:()=>Promise<string|null>;scopeKey:string;active:boolean;period:ExecutivePeriod;
 setPeriod:(period:ExecutivePeriod)=>void;fetchImpl?:typeof fetch;
}):CandidateSalesRange{
 const [revision,reload]=useState(0);
 const [loaded,setLoaded]=useState<Loaded|null>(null);
 const key=JSON.stringify([scopeKey,period,istDateKey(),revision]);
 useEffect(()=>{
  setLoaded(null);
  if(!active)return;
  const abort=new AbortController(),now=Date.now();
  void loadExchangeSales({getToken:token,days:exchangeDaysForPeriod(period,now),signal:abort.signal,fetchImpl})
   .then(exchange=>{if(!abort.signal.aborted)setLoaded({key,now,exchange,token});})
   .catch(()=>{if(!abort.signal.aborted)setLoaded({key,now,exchange:null,token});});
  return()=>abort.abort();
 },[active,key,period,token,fetchImpl]);
 const refresh=useCallback(()=>reload(n=>n+1),[]);
 return {period,setPeriod,revision,current:active&&loaded?.key===key&&loaded.token===token?loaded:null,refresh};
}
