import express from 'express';
import {fetchSmartConnectMetrics,isSyncStale, normalizeSyncTime} from '../../server/services/smartConnectAdapter.ts';

function check(ok) { if (!ok) throw Error('Invalid aggregate'); }
function fields(obj, allowed) {
  check(obj && typeof obj==='object' && !Array.isArray(obj));
  check(Object.keys(obj).every(k=>allowed.includes(k)));
}
function count(value) {
  check(Number.isSafeInteger(value) && value>=0);
  return value;
}
const hourPattern=/^(?:[01]\d|2[0-3]):00$/;
export function aggregate(body, outletId) {
  fields(body,['idempotencyKey','outletId','generatedAt','lastSyncedAt','entriesToday','exitsToday',
    'estimatedLiveOccupancy','wifiRegistrations','hourlyFootfall','cameraHealth','peakHour','status']);
  check(body.outletId===undefined || body.outletId===outletId);
  const time=body.generatedAt??body.lastSyncedAt;
  const lastSyncedAt=normalizeSyncTime(time);
  check(lastSyncedAt && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(time));
  const hourlyFootfall=Array.isArray(body.hourlyFootfall)?body.hourlyFootfall.map(row=>({...row})):body.hourlyFootfall??[];
  check(Array.isArray(hourlyFootfall) && hourlyFootfall.length<=24);
  const hours=new Set();
  for(const row of hourlyFootfall){
    fields(row,['hour','entries','exits']);
    check(typeof row.hour==='string' && hourPattern.test(row.hour) && !hours.has(row.hour));
    hours.add(row.hour);
    count(row.entries);
    count(row.exits);
  }
  hourlyFootfall.sort((a,b)=>a.hour.localeCompare(b.hour));
  const peak=hourlyFootfall.reduce((best,row)=>row.entries>(best?.entries??0)?row:best,null);
  check(body.peakHour==null || typeof body.peakHour==='string' && hourPattern.test(body.peakHour));
  const cameraHealth=body.cameraHealth==null?null:{...body.cameraHealth};
  if(cameraHealth!==null){
    fields(cameraHealth,['decodedFps','inferenceFps','activeTracks','processingError']);
    for(const fps of [cameraHealth.decodedFps,cameraHealth.inferenceFps]) check(Number.isFinite(fps)&&fps>=0);
    count(cameraHealth.activeTracks);
    check(cameraHealth.processingError==null || typeof cameraHealth.processingError==='string');
    cameraHealth.processingError=cameraHealth.processingError?'Processing error':null;
  }
  const snapshot={outletId,lastSyncedAt,hourlyFootfall,cameraHealth,peakHour:body.peakHour??peak?.hour??null};
  for(const key of ['entriesToday','exitsToday','estimatedLiveOccupancy','wifiRegistrations'])
    snapshot[key]=body[key]==null?null:count(body[key]);
  check(cameraHealth || hours.size || Object.values(snapshot).some(Number.isSafeInteger));
  check(body.status==null || ['connected','stale','disconnected','unavailable'].includes(body.status));
  return {...snapshot,status:body.status??'connected'};
}

export function createSmartConnectRouter({scope,authorize,query}){
  const router=express.Router();
  const tenant=[scope.organizationId,scope.outletId];
  router.use(async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    try {
      const a=await authorize({authorization:req.get('authorization'),...scope});
      if(!a?.ok || a.role!=='OWNER'||a.aal!=='aal2'||!a.userId||
         a.organizationId!==tenant[0]||a.outletId!==tenant[1]) return res.sendStatus(403);
      res.locals.actor=a.userId;
      next();
    } catch {res.sendStatus(503);}
  });
  router.post('/sync',express.json({limit:'16kb'}),async(req,res)=>{
    const key=req.get('x-idempotency-key')??req.body?.idempotencyKey;
    if(typeof key!=='string'||key.startsWith('device:')||!/^[-a-zA-Z0-9_.:]{1,128}$/.test(key)||
      (req.body?.idempotencyKey!==undefined && req.body.idempotencyKey!==key)) return res.sendStatus(400);
    let snapshot;
    try {snapshot=aggregate(req.body,tenant[1]);} catch {return res.sendStatus(400);}
    try {
      const result=await persist(query,tenant,key,res.locals.actor,null,snapshot);
      if(result==='conflict')return res.sendStatus(409);
      res.json({accepted:true,duplicate:result==='duplicate'});
    }catch{res.sendStatus(503);}
  });
  router.get('/summary',async(_req,res)=>{
    try {
      const {rows}=await query(`select body from pbos.smartconnect_snapshots
        where organization_id=$1 and outlet_id=$2 order by observed_at desc, received_at desc limit 1`,tenant);
      const data=rows.length?aggregate(rows[0].body,tenant[1]):{status:'unavailable'};
      if(data.status==='connected' && isSyncStale(data.lastSyncedAt))data.status='stale';
      res.json({ok:true,smartConnect:data});
    } catch {res.sendStatus(503);}
  });
  return router;
}

async function persist(query,tenant,key,actor,device,snapshot){
  const args=[...tenant,key,actor,JSON.stringify(snapshot),device];
  const saved=await query(`insert into pbos.smartconnect_snapshots
    (organization_id,outlet_id,sync_key,actor,body,observed_at,device_id)
    values ($1,$2,$3,$4,$5::jsonb,($5::jsonb->>'lastSyncedAt')::timestamptz,$6)
    on conflict do nothing returning sync_key`,args);
  if(saved.rows.length)return 'saved';
  const prior=await query(`select sync_key from pbos.smartconnect_snapshots
    where organization_id=$1 and outlet_id=$2 and sync_key=$3 and actor is not distinct from $4
    and body=$5::jsonb and device_id is not distinct from $6`,args);
  return prior.rows.length?'duplicate':'conflict';
}

// PBOS is the client of the existing device API. Never accept device secrets as dashboard sessions.
export async function pullSmartConnect({scope,query},env=process.env,request=fetch){
  if(env.PBOS_SMARTCONNECT_PULL!=='1')return 'disabled';
  const deviceId=env.PBOS_SMARTCONNECT_DEVICE_ID;
  const deviceSecret=env.PBOS_SMARTCONNECT_DEVICE_SECRET;
  if(scope.organizationId!=='paanagam'||scope.outletId!=='branch_valayapatty'||
     env.PBOS_SMARTCONNECT_TENANT!==scope.organizationId||env.PBOS_SMARTCONNECT_OUTLET!==scope.outletId||
     !deviceId||!/^[-A-Za-z0-9_.]{1,64}$/.test(deviceId)||!deviceSecret||
     deviceSecret.length<24||/\s/.test(deviceSecret)||deviceSecret.split('.').length===3)return 'unconfigured';
  let origin;
  try{origin=new URL(env.PBOS_SMARTCONNECT_ORIGIN);}catch{return 'unconfigured';}
  if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)return 'unconfigured';
  const data=await fetchSmartConnectMetrics({tenantId:scope.organizationId,outletId:scope.outletId,
    deviceId,deviceSecret,baseUrl:origin.origin},request);
  if(!data.lastSyncedAt||!['connected','stale'].includes(data.status))return 'unavailable';
  // Freshness is computed on read. A replay after five minutes must remain identical.
  const snapshot=aggregate({...data,status:'connected'},scope.outletId);
  return persist(query,[scope.organizationId,scope.outletId],
    'device:'+deviceId+':'+snapshot.lastSyncedAt,null,deviceId,snapshot);
}

export function startSmartConnect(runtime){
  if(process.env.PBOS_SMARTCONNECT_PULL!=='1')return;
  const tick=async()=>{
    try{
      const outcome=await pullSmartConnect(runtime);
      if(!['saved','duplicate'].includes(outcome))console.warn('SmartConnect pull:',outcome);
    }catch{console.warn('SmartConnect pull failed');}
    setTimeout(tick,60000).unref();
  };
  void tick();
}
